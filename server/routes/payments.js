const express = require('express');
const { getDb, logAudit, createNotification } = require('../database');
const { requireAuth } = require('../middleware/auth');
const { computePaymentStatus, generateCode, todayISO, toCsv } = require('../services/helpers');

const router = express.Router();

router.get('/', requireAuth, async (req, res) => {
  try {
    const db = getDb();
    const businessId = req.business.id;
    const search = (req.query.search || '').trim();
    const status = (req.query.status || '').trim();

    let sql = `
      SELECT p.*, c.name AS customer_name, c.email AS customer_email
      FROM payments p
      JOIN customers c ON p.customer_id = c.id
      WHERE p.business_id = ?
    `;
    const params = [businessId];
    if (status) {
      sql += ' AND p.status = ?';
      params.push(status);
    }
    if (search) {
      sql += ' AND (c.name LIKE ? OR p.transaction_id LIKE ? OR p.description LIKE ?)';
      const pat = `%${search}%`;
      params.push(pat, pat, pat);
    }
    sql += ' ORDER BY p.id DESC';

    const payments = await db.prepare(sql).all(...params);

    const summary = await db.prepare(`
      SELECT
        COALESCE(SUM(amount), 0) AS total_billed,
        COALESCE(SUM(amount_received), 0) AS total_received,
        COALESCE(SUM(balance), 0) AS total_pending,
        COALESCE(SUM(CASE WHEN status = 'Overdue' THEN balance ELSE 0 END), 0) AS total_overdue,
        COUNT(CASE WHEN status = 'Overdue' THEN 1 END) AS overdue_count
      FROM payments
      WHERE business_id = ?
    `).get(businessId);

    res.json({ payments, summary });
  } catch (err) {
    console.error('List payments error:', err);
    res.status(500).json({ error: 'Failed to load payments.' });
  }
});

router.get('/export/csv', requireAuth, async (req, res) => {
  try {
    const db = getDb();
    const rows = await db.prepare(`
      SELECT p.transaction_id, c.name AS customer_name, p.amount, p.amount_received, p.balance, p.payment_date, p.due_date, p.payment_method, p.status, p.description
      FROM payments p
      JOIN customers c ON p.customer_id = c.id
      WHERE p.business_id = ?
      ORDER BY p.id DESC
    `).all(req.business.id);

    const csv = toCsv(
      ['Transaction ID', 'Customer', 'Amount', 'Amount Received', 'Balance', 'Payment Date', 'Due Date', 'Method', 'Status', 'Description'],
      rows.map(r => [r.transaction_id, r.customer_name, r.amount, r.amount_received, r.balance, r.payment_date || '', r.due_date, r.payment_method, r.status, r.description || ''])
    );

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="payflow-payments.csv"');
    res.send(csv);
  } catch (err) {
    res.status(500).json({ error: 'Failed to export CSV.' });
  }
});

router.post('/', requireAuth, async (req, res) => {
  try {
    const { customer_id, amount, amount_received = 0, due_date, payment_date, payment_method = 'Bank Transfer', description = '', order_id = null, invoice_id = null } = req.body;
    if (!customer_id || !amount || Number(amount) <= 0 || !due_date) {
      return res.status(400).json({ error: 'Customer, positive amount, and due date are required.' });
    }

    const db = getDb();
    const customer = await db.prepare('SELECT id, name FROM customers WHERE id = ? AND business_id = ?').get(customer_id, req.business.id);
    if (!customer) return res.status(404).json({ error: 'Customer not found.' });

    const total = Number(amount);
    const received = Math.min(total, Math.max(0, Number(amount_received) || 0));
    const { status, balance } = computePaymentStatus(total, received, due_date);
    const txId = generateCode('TXN');
    const actualPayDate = received > 0 ? (payment_date || todayISO()) : null;

    const result = await db.prepare(`
      INSERT INTO payments (business_id, customer_id, order_id, invoice_id, transaction_id, amount, amount_received, balance, payment_date, due_date, payment_method, status, description, is_demo)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
    `).run(req.business.id, customer.id, order_id, invoice_id, txId, total, received, balance, actualPayDate, due_date, payment_method, status, description);

    const created = await db.prepare('SELECT * FROM payments WHERE id = ?').get(result.lastInsertRowid);
    await logAudit(req.business.id, req.user.id, req.user.name, 'CREATE', 'payment', created.id, `Created payment ${txId} ($${total})`);
    if (status === 'Overdue') {
      await createNotification(req.business.id, 'Overdue Payment Recorded', `${customer.name} has an overdue payment (${txId}) of $${balance.toFixed(2)}.`, 'warning', '/payments.html');
    }

    res.status(201).json({ payment: created });
  } catch (err) {
    console.error('Create payment error:', err);
    res.status(500).json({ error: 'Failed to create payment.' });
  }
});

router.post('/:id/record', requireAuth, async (req, res) => {
  try {
    const { received_amount, payment_method } = req.body;
    const addAmt = Number(received_amount);
    if (!addAmt || addAmt <= 0) {
      return res.status(400).json({ error: 'Payment amount must be greater than zero.' });
    }

    const db = getDb();
    const existing = await db.prepare('SELECT * FROM payments WHERE id = ? AND business_id = ?').get(req.params.id, req.business.id);
    if (!existing) return res.status(404).json({ error: 'Payment record not found.' });

    const newReceived = Math.min(existing.amount, Number((existing.amount_received + addAmt).toFixed(2)));
    const { status, balance } = computePaymentStatus(existing.amount, newReceived, existing.due_date);

    await db.prepare(`
      UPDATE payments
      SET amount_received = ?, balance = ?, status = ?, payment_date = ?, payment_method = ?
      WHERE id = ? AND business_id = ?
    `).run(newReceived, balance, status, todayISO(), payment_method || existing.payment_method, existing.id, req.business.id);

    const updated = await db.prepare('SELECT * FROM payments WHERE id = ?').get(existing.id);
    await logAudit(req.business.id, req.user.id, req.user.name, 'RECORD_PAYMENT', 'payment', existing.id, `Recorded $${addAmt.toFixed(2)} on ${existing.transaction_id} -> ${status}`);
    res.json({ payment: updated });
  } catch (err) {
    console.error('Record payment error:', err);
    res.status(500).json({ error: 'Failed to record payment.' });
  }
});

router.put('/:id', requireAuth, async (req, res) => {
  try {
    const db = getDb();
    const existing = await db.prepare('SELECT * FROM payments WHERE id = ? AND business_id = ?').get(req.params.id, req.business.id);
    if (!existing) return res.status(404).json({ error: 'Payment record not found.' });

    const amount = req.body.amount !== undefined ? Number(req.body.amount) : existing.amount;
    const amountReceived = req.body.amount_received !== undefined ? Math.min(amount, Math.max(0, Number(req.body.amount_received))) : existing.amount_received;
    const dueDate = req.body.due_date || existing.due_date;
    const { status, balance } = computePaymentStatus(amount, amountReceived, dueDate);

    await db.prepare(`
      UPDATE payments
      SET amount = ?, amount_received = ?, balance = ?, due_date = ?, payment_method = ?, description = ?, status = ?, payment_date = ?
      WHERE id = ? AND business_id = ?
    `).run(
      amount,
      amountReceived,
      balance,
      dueDate,
      req.body.payment_method || existing.payment_method,
      req.body.description !== undefined ? req.body.description : existing.description,
      status,
      amountReceived > 0 ? (existing.payment_date || todayISO()) : null,
      existing.id,
      req.business.id
    );

    const updated = await db.prepare('SELECT * FROM payments WHERE id = ?').get(existing.id);
    await logAudit(req.business.id, req.user.id, req.user.name, 'UPDATE', 'payment', existing.id, `Updated payment ${existing.transaction_id}`);
    res.json({ payment: updated });
  } catch (err) {
    console.error('Update payment error:', err);
    res.status(500).json({ error: 'Failed to update payment.' });
  }
});

router.delete('/:id', requireAuth, async (req, res) => {
  try {
    const db = getDb();
    const existing = await db.prepare('SELECT * FROM payments WHERE id = ? AND business_id = ?').get(req.params.id, req.business.id);
    if (!existing) return res.status(404).json({ error: 'Payment record not found.' });

    await db.prepare('DELETE FROM payments WHERE id = ? AND business_id = ?').run(existing.id, req.business.id);
    await logAudit(req.business.id, req.user.id, req.user.name, 'DELETE', 'payment', existing.id, `Deleted payment ${existing.transaction_id}`);
    res.json({ message: 'Payment record deleted.' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete payment.' });
  }
});

module.exports = router;
