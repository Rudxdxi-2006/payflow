const express = require('express');
const { getDb, logAudit, createNotification } = require('../database');
const { requireAuth } = require('../middleware/auth');
const { generateCode, todayISO, toCsv } = require('../services/helpers');

const router = express.Router();

const ORDER_STATUSES = ['New', 'Confirmed', 'Processing', 'Packed', 'Shipped', 'Delivered', 'Cancelled', 'Returned'];

// GET /api/orders
router.get('/', requireAuth, (req, res) => {
  try {
    const db = getDb();
    const businessId = req.business.id;
    const { search = '', status = '' } = req.query;

    const orders = db.prepare(`
      SELECT o.*, c.name AS customer_name, c.email AS customer_email, c.phone AS customer_phone
      FROM orders o
      JOIN customers c ON o.customer_id = c.id
      WHERE o.business_id = ?
        AND (? = '' OR o.order_status = ?)
        AND (? = '' OR o.order_number LIKE ? OR c.name LIKE ?)
      ORDER BY o.id DESC
    `).all(businessId, status, status, search, `%${search}%`, `%${search}%`);

    const itemsStmt = db.prepare('SELECT * FROM order_items WHERE order_id = ?');
    const enriched = orders.map(o => ({
      ...o,
      items: itemsStmt.all(o.id)
    }));

    res.json({ orders: enriched });
  } catch (err) {
    console.error('List orders error:', err);
    res.status(500).json({ error: 'Failed to load orders.' });
  }
});

// GET /api/orders/export/csv
router.get('/export/csv', requireAuth, (req, res) => {
  try {
    const db = getDb();
    const rows = db.prepare(`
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

// POST /api/orders
router.post('/', requireAuth, (req, res) => {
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
    const customer = db.prepare('SELECT id, name FROM customers WHERE id = ? AND business_id = ?').get(customer_id, req.business.id);
    if (!customer) return res.status(404).json({ error: 'Customer not found.' });

    const subtotal = items.reduce((sum, it) => sum + (Number(it.quantity) || 1) * (Number(it.unit_price) || 0), 0);
    const tax = Number(tax_amount) || 0;
    const discount = Number(discount_amount) || 0;
    const total = Math.max(0, Number((subtotal + tax - discount).toFixed(2)));
    const orderNumber = generateCode('ORD');
    const dateStr = order_date || todayISO();

    const tx = db.transaction(() => {
      const ordRes = db.prepare(`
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
        insertItem.run(orderId, it.product_id || null, it.product_name || 'Item', qty, price, Number((qty * price).toFixed(2)));
      }
      return orderId;
    });

    const orderId = tx();
    const created = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    const createdItems = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(orderId);

    logAudit(req.business.id, req.user.id, req.user.name, 'CREATE', 'order', orderId, `Created order ${orderNumber} ($${total})`);
    createNotification(req.business.id, 'New Order Placed', `Order ${orderNumber} for ${customer.name} ($${total.toFixed(2)}) created.`, 'success', '/orders.html');

    res.status(201).json({ order: { ...created, items: createdItems } });
  } catch (err) {
    console.error('Create order error:', err);
    res.status(500).json({ error: 'Failed to create order.' });
  }
});

// PATCH /api/orders/:id/status
router.patch('/:id/status', requireAuth, (req, res) => {
  try {
    const { order_status, payment_status } = req.body;
    const db = getDb();
    const existing = db.prepare('SELECT * FROM orders WHERE id = ? AND business_id = ?').get(req.params.id, req.business.id);
    if (!existing) return res.status(404).json({ error: 'Order not found.' });

    if (order_status && !ORDER_STATUSES.includes(order_status)) {
      return res.status(400).json({ error: 'Invalid order status.' });
    }

    const nextOrd = order_status || existing.order_status;
    const nextPay = payment_status || existing.payment_status;

    db.prepare('UPDATE orders SET order_status = ?, payment_status = ? WHERE id = ? AND business_id = ?')
      .run(nextOrd, nextPay, existing.id, req.business.id);

    const updated = db.prepare('SELECT * FROM orders WHERE id = ?').get(existing.id);
    logAudit(req.business.id, req.user.id, req.user.name, 'UPDATE_STATUS', 'order', existing.id, `Order ${existing.order_number} -> ${nextOrd}`);
    createNotification(req.business.id, 'Order Status Updated', `Order ${existing.order_number} is now ${nextOrd}.`, 'info', '/orders.html');

    res.json({ order: updated });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update order status.' });
  }
});

// DELETE /api/orders/:id
router.delete('/:id', requireAuth, (req, res) => {
  try {
    const db = getDb();
    const existing = db.prepare('SELECT * FROM orders WHERE id = ? AND business_id = ?').get(req.params.id, req.business.id);
    if (!existing) return res.status(404).json({ error: 'Order not found.' });
    db.prepare('DELETE FROM orders WHERE id = ? AND business_id = ?').run(existing.id, req.business.id);
    logAudit(req.business.id, req.user.id, req.user.name, 'DELETE', 'order', existing.id, `Deleted order ${existing.order_number}`);
    res.json({ message: 'Order deleted.' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete order.' });
  }
});

module.exports = router;
