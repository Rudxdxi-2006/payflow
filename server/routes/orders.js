const express = require('express');
const { getDb, logAudit, createNotification } = require('../database');
const { requireAuth } = require('../middleware/auth');
const { generateCode, todayISO, toCsv } = require('../services/helpers');

const router = express.Router();

const ORDER_STATUSES = ['New', 'Confirmed', 'Processing', 'Packed', 'Shipped', 'Delivered', 'Cancelled', 'Returned'];

router.get('/', requireAuth, async (req, res) => {
  try {
    const db = getDb();
    const businessId = req.business.id;
    const search = (req.query.search || '').trim();
    const status = (req.query.status || '').trim();

    let sql = `
      SELECT o.*, c.name AS customer_name, c.email AS customer_email, c.phone AS customer_phone
      FROM orders o
      JOIN customers c ON o.customer_id = c.id
      WHERE o.business_id = ?
    `;
    const params = [businessId];
    if (status) {
      sql += ' AND o.order_status = ?';
      params.push(status);
    }
    if (search) {
      sql += ' AND (o.order_number LIKE ? OR c.name LIKE ?)';
      const pat = `%${search}%`;
      params.push(pat, pat);
    }
    sql += ' ORDER BY o.id DESC';

    const orders = await db.prepare(sql).all(...params);
    const itemsStmt = db.prepare('SELECT * FROM order_items WHERE order_id = ?');
    const enriched = [];
    for (const o of orders) {
      enriched.push({
        ...o,
        items: await itemsStmt.all(o.id)
      });
    }

    res.json({ orders: enriched });
  } catch (err) {
    console.error('List orders error:', err);
    res.status(500).json({ error: 'Failed to load orders.' });
  }
});

router.get('/export/csv', requireAuth, async (req, res) => {
  try {
    const db = getDb();
    const rows = await db.prepare(`
      SELECT o.order_number, c.name AS customer_name, o.order_date, o.subtotal, o.tax_amount, o.discount_amount, o.total, o.payment_status, o.order_status, o.notes
      FROM orders o
      JOIN customers c ON o.customer_id = c.id
      WHERE o.business_id = ?
      ORDER BY o.id DESC
    `).all(req.business.id);

    const csv = toCsv(
      ['Order ID', 'Customer', 'Order Date', 'Subtotal', 'Tax', 'Discount', 'Total', 'Payment Status', 'Order Status', 'Notes'],
      rows.map(r => [r.order_number, r.customer_name, r.order_date, r.subtotal, r.tax_amount, r.discount_amount, r.total, r.payment_status, r.order_status, r.notes || ''])
    );

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="payflow-orders.csv"');
    res.send(csv);
  } catch (err) {
    res.status(500).json({ error: 'Failed to export orders CSV.' });
  }
});

router.post('/', requireAuth, async (req, res) => {
  try {
    const {
      customer_id,
      items = [],
      tax_amount = 0,
      discount_amount = 0,
      payment_status = 'Pending',
      order_status = 'New',
      order_date,
      notes = ''
    } = req.body;

    if (!customer_id || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Customer and at least one order item are required.' });
    }
    if (!ORDER_STATUSES.includes(order_status)) {
      return res.status(400).json({ error: 'Invalid order status.' });
    }

    const db = getDb();
    const customer = await db.prepare('SELECT id, name FROM customers WHERE id = ? AND business_id = ?').get(customer_id, req.business.id);
    if (!customer) return res.status(404).json({ error: 'Customer not found.' });

    const subtotal = items.reduce((sum, it) => sum + (Number(it.quantity) || 1) * (Number(it.unit_price) || 0), 0);
    const tax = Number(tax_amount) || 0;
    const discount = Number(discount_amount) || 0;
    const total = Math.max(0, Number((subtotal + tax - discount).toFixed(2)));
    const orderNumber = generateCode('ORD');
    const dateStr = order_date || todayISO();

    const tx = db.transaction(async () => {
      const ordRes = await db.prepare(`
        INSERT INTO orders (business_id, customer_id, order_number, order_date, subtotal, tax_amount, discount_amount, total, payment_status, order_status, notes, is_demo)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
      `).run(req.business.id, customer.id, orderNumber, dateStr, subtotal, tax, discount, total, payment_status, order_status, notes);

      const orderId = ordRes.lastInsertRowid;
      const insertItem = db.prepare(`
        INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price, line_total)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      for (const it of items) {
        const qty = Math.max(1, Number(it.quantity) || 1);
        const price = Math.max(0, Number(it.unit_price) || 0);
        await insertItem.run(orderId, it.product_id || null, it.product_name || 'Item', qty, price, Number((qty * price).toFixed(2)));
      }
      return orderId;
    });

    const orderId = await tx();
    const created = await db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    const createdItems = await db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(orderId);

    await logAudit(req.business.id, req.user.id, req.user.name, 'CREATE', 'order', orderId, `Created order ${orderNumber} ($${total})`);
    await createNotification(req.business.id, 'New Order Placed', `Order ${orderNumber} for ${customer.name} ($${total.toFixed(2)}) created.`, 'success', '/orders.html');

    res.status(201).json({ order: { ...created, items: createdItems } });
  } catch (err) {
    console.error('Create order error:', err);
    res.status(500).json({ error: 'Failed to create order.' });
  }
});

router.patch('/:id/status', requireAuth, async (req, res) => {
  try {
    const { order_status, payment_status } = req.body;
    const db = getDb();
    const existing = await db.prepare('SELECT * FROM orders WHERE id = ? AND business_id = ?').get(req.params.id, req.business.id);
    if (!existing) return res.status(404).json({ error: 'Order not found.' });

    if (order_status && !ORDER_STATUSES.includes(order_status)) {
      return res.status(400).json({ error: 'Invalid order status.' });
    }

    const nextOrd = order_status || existing.order_status;
    const nextPay = payment_status || existing.payment_status;

    await db.prepare('UPDATE orders SET order_status = ?, payment_status = ? WHERE id = ? AND business_id = ?')
      .run(nextOrd, nextPay, existing.id, req.business.id);

    const updated = await db.prepare('SELECT * FROM orders WHERE id = ?').get(existing.id);
    await logAudit(req.business.id, req.user.id, req.user.name, 'UPDATE_STATUS', 'order', existing.id, `Order ${existing.order_number} -> ${nextOrd}`);
    await createNotification(req.business.id, 'Order Status Updated', `Order ${existing.order_number} is now ${nextOrd}.`, 'info', '/orders.html');

    res.json({ order: updated });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update order status.' });
  }
});

router.delete('/:id', requireAuth, async (req, res) => {
  try {
    const db = getDb();
    const existing = await db.prepare('SELECT * FROM orders WHERE id = ? AND business_id = ?').get(req.params.id, req.business.id);
    if (!existing) return res.status(404).json({ error: 'Order not found.' });
    await db.prepare('DELETE FROM orders WHERE id = ? AND business_id = ?').run(existing.id, req.business.id);
    await logAudit(req.business.id, req.user.id, req.user.name, 'DELETE', 'order', existing.id, `Deleted order ${existing.order_number}`);
    res.json({ message: 'Order deleted.' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete order.' });
  }
});

module.exports = router;
