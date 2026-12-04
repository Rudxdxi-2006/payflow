const express = require('express');
const { getDb, logAudit } = require('../database');
const { requireAuth } = require('../middleware/auth');
const { generateCode } = require('../services/helpers');

const router = express.Router();

// GET /api/customers
router.get('/', requireAuth, (req, res) => {
  try {
    const db = getDb();
    const businessId = req.business.id;
    const search = (req.query.search || '').trim();

    const rows = db.prepare(`
      SELECT
        c.*,
        COALESCE((SELECT SUM(o.total) FROM orders o WHERE o.customer_id = c.id), 0) AS total_purchases,
        COALESCE((SELECT SUM(p.amount_received) FROM payments p WHERE p.customer_id = c.id), 0) AS total_payments,
        COALESCE((SELECT SUM(p.balance) FROM payments p WHERE p.customer_id = c.id), 0) AS outstanding_balance
      FROM customers c
      WHERE c.business_id = ?
        AND (? = '' OR c.name LIKE ? OR c.email LIKE ? OR c.phone LIKE ? OR c.customer_code LIKE ?)
      ORDER BY c.id DESC
    `).all(businessId, search, `%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);

    res.json({ customers: rows });
  } catch (err) {
    console.error('List customers error:', err);
    res.status(500).json({ error: 'Failed to load customers.' });
  }
});

// GET /api/customers/:id
router.get('/:id', requireAuth, (req, res) => {
  try {
    const db = getDb();
    const businessId = req.business.id;
    const customer = db.prepare(`
      SELECT
        c.*,
        COALESCE((SELECT SUM(o.total) FROM orders o WHERE o.customer_id = c.id), 0) AS total_purchases,
        COALESCE((SELECT SUM(p.amount_received) FROM payments p WHERE p.customer_id = c.id), 0) AS total_payments,
        COALESCE((SELECT SUM(p.balance) FROM payments p WHERE p.customer_id = c.id), 0) AS outstanding_balance
      FROM customers c
      WHERE c.id = ? AND c.business_id = ?
    `).get(req.params.id, businessId);

    if (!customer) return res.status(404).json({ error: 'Customer not found.' });

    const payments = db.prepare('SELECT * FROM payments WHERE customer_id = ? AND business_id = ? ORDER BY id DESC').all(customer.id, businessId);
    const orders = db.prepare('SELECT * FROM orders WHERE customer_id = ? AND business_id = ? ORDER BY id DESC').all(customer.id, businessId);
    const bookings = db.prepare('SELECT * FROM bookings WHERE customer_id = ? AND business_id = ? ORDER BY booking_date DESC').all(customer.id, businessId);

    res.json({ customer, payments, orders, bookings });
  } catch (err) {
    console.error('Get customer error:', err);
    res.status(500).json({ error: 'Failed to load customer profile.' });
  }
});

// POST /api/customers
router.post('/', requireAuth, (req, res) => {
  try {
    const { name, email, phone, address, notes } = req.body;
    if (!name || !String(name).trim()) {
      return res.status(400).json({ error: 'Customer name is required.' });
    }
    const db = getDb();
    const code = generateCode('CUST');
    const result = db.prepare(`
      INSERT INTO customers (business_id, customer_code, name, email, phone, address, notes, is_demo)
      VALUES (?, ?, ?, ?, ?, ?, ?, 0)
    `).run(req.business.id, code, String(name).trim(), email || '', phone || '', address || '', notes || '');

    const created = db.prepare('SELECT * FROM customers WHERE id = ?').get(result.lastInsertRowid);
    logAudit(req.business.id, req.user.id, req.user.name, 'CREATE', 'customer', created.id, `Created customer ${created.name}`);
    res.status(201).json({ customer: created });
  } catch (err) {
    console.error('Create customer error:', err);
    res.status(500).json({ error: 'Failed to create customer.' });
  }
});

// PUT /api/customers/:id
router.put('/:id', requireAuth, (req, res) => {
  try {
    const { name, email, phone, address, notes } = req.body;
    const db = getDb();
    const existing = db.prepare('SELECT * FROM customers WHERE id = ? AND business_id = ?').get(req.params.id, req.business.id);
    if (!existing) return res.status(404).json({ error: 'Customer not found.' });

    db.prepare(`
      UPDATE customers
      SET name = ?, email = ?, phone = ?, address = ?, notes = ?
      WHERE id = ? AND business_id = ?
    `).run(
      name ? String(name).trim() : existing.name,
      email !== undefined ? email : existing.email,
      phone !== undefined ? phone : existing.phone,
      address !== undefined ? address : existing.address,
      notes !== undefined ? notes : existing.notes,
      existing.id,
      req.business.id
    );

    const updated = db.prepare('SELECT * FROM customers WHERE id = ?').get(existing.id);
    logAudit(req.business.id, req.user.id, req.user.name, 'UPDATE', 'customer', existing.id, `Updated customer ${updated.name}`);
    res.json({ customer: updated });
  } catch (err) {
    console.error('Update customer error:', err);
    res.status(500).json({ error: 'Failed to update customer.' });
  }
});

// DELETE /api/customers/:id
router.delete('/:id', requireAuth, (req, res) => {
  try {
    const db = getDb();
    const existing = db.prepare('SELECT * FROM customers WHERE id = ? AND business_id = ?').get(req.params.id, req.business.id);
    if (!existing) return res.status(404).json({ error: 'Customer not found.' });

    db.prepare('DELETE FROM customers WHERE id = ? AND business_id = ?').run(existing.id, req.business.id);
    logAudit(req.business.id, req.user.id, req.user.name, 'DELETE', 'customer', existing.id, `Deleted customer ${existing.name}`);
    res.json({ message: 'Customer deleted.' });
  } catch (err) {
    console.error('Delete customer error:', err);
    res.status(500).json({ error: 'Failed to delete customer.' });
  }
});

module.exports = router;
