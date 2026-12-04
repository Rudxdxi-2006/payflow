const express = require('express');
const bcrypt = require('bcryptjs');
const { getDb, logAudit } = require('../database');
const { requireAuth, requireRole } = require('../middleware/auth');
const { getIntegrationStatus } = require('../services/helpers');

const router = express.Router();

// GET /api/admin/overview
router.get('/overview', requireAuth, (req, res) => {
  try {
    const db = getDb();
    const products = db.prepare('SELECT * FROM products WHERE business_id = ? ORDER BY type, name').all(req.business.id);
    const staff = db.prepare('SELECT id, name, email, role, phone, status, created_at FROM users WHERE business_id = ? ORDER BY role, name').all(req.business.id);
    const auditLogs = ['Owner', 'Manager'].includes(req.user.role)
      ? db.prepare('SELECT * FROM audit_logs WHERE business_id = ? ORDER BY id DESC LIMIT 40').all(req.business.id)
      : [];

    res.json({
      business: req.business,
      products,
      staff,
      auditLogs,
      integrations: getIntegrationStatus()
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load administration data.' });
  }
});

// PUT /api/admin/business (Owner or Manager only)
router.put('/business', requireAuth, requireRole('Owner', 'Manager'), (req, res) => {
  try {
    const {
      name,
      category,
      contact_number,
      email,
      address,
      currency,
      tax_rate,
      booking_start_hour,
      booking_end_hour,
      reminder_preferences,
      notification_settings
    } = req.body;

    const db = getDb();
    db.prepare(`
      UPDATE businesses
      SET name = ?, category = ?, contact_number = ?, email = ?, address = ?, currency = ?, tax_rate = ?, booking_start_hour = ?, booking_end_hour = ?, reminder_preferences = ?, notification_settings = ?
      WHERE id = ?
    `).run(
      name || req.business.name,
      category || req.business.category,
      contact_number || req.business.contact_number,
      email !== undefined ? email : req.business.email,
      address !== undefined ? address : req.business.address,
      currency || req.business.currency,
      tax_rate !== undefined ? Number(tax_rate) : req.business.tax_rate,
      booking_start_hour || req.business.booking_start_hour,
      booking_end_hour || req.business.booking_end_hour,
      reminder_preferences ? (typeof reminder_preferences === 'string' ? reminder_preferences : JSON.stringify(reminder_preferences)) : req.business.reminder_preferences,
      notification_settings ? (typeof notification_settings === 'string' ? notification_settings : JSON.stringify(notification_settings)) : req.business.notification_settings,
      req.business.id
    );

    const updated = db.prepare('SELECT * FROM businesses WHERE id = ?').get(req.business.id);
    logAudit(req.business.id, req.user.id, req.user.name, 'UPDATE_BUSINESS', 'business', req.business.id, 'Updated business settings');
    res.json({ business: updated });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update business settings.' });
  }
});

// POST /api/admin/employees (Owner or Manager only)
router.post('/employees', requireAuth, requireRole('Owner', 'Manager'), (req, res) => {
  try {
    const { name, email, password, role = 'Staff', phone = '' } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ error: 'Name, email, and password are required.' });
    }
    if (!['Owner', 'Manager', 'Staff'].includes(role)) {
      return res.status(400).json({ error: 'Invalid role.' });
    }
    if (role === 'Owner' && req.user.role !== 'Owner') {
      return res.status(403).json({ error: 'Only an Owner can create another Owner.' });
    }

    const db = getDb();
    const normalizedEmail = String(email).trim().toLowerCase();
    const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail);
    if (exists) return res.status(409).json({ error: 'Email already in use.' });

    const hash = bcrypt.hashSync(password, 10);
    const result = db.prepare(`
      INSERT INTO users (business_id, name, email, password_hash, role, phone, status)
      VALUES (?, ?, ?, ?, ?, ?, 'active')
    `).run(req.business.id, String(name).trim(), normalizedEmail, hash, role, phone);

    const created = db.prepare('SELECT id, name, email, role, phone, status, created_at FROM users WHERE id = ?').get(result.lastInsertRowid);
    logAudit(req.business.id, req.user.id, req.user.name, 'ADD_EMPLOYEE', 'user', created.id, `Added ${created.name} (${role})`);
    res.status(201).json({ employee: created });
  } catch (err) {
    res.status(500).json({ error: 'Failed to add employee.' });
  }
});

// PATCH /api/admin/employees/:id (Owner or Manager only)
router.patch('/employees/:id', requireAuth, requireRole('Owner', 'Manager'), (req, res) => {
  try {
    const db = getDb();
    const target = db.prepare('SELECT * FROM users WHERE id = ? AND business_id = ?').get(req.params.id, req.business.id);
    if (!target) return res.status(404).json({ error: 'Employee not found.' });

    const role = req.body.role || target.role;
    const status = req.body.status || target.status;
    if (!['Owner', 'Manager', 'Staff'].includes(role) || !['active', 'inactive'].includes(status)) {
      return res.status(400).json({ error: 'Invalid role or status.' });
    }

    db.prepare('UPDATE users SET role = ?, status = ? WHERE id = ? AND business_id = ?')
      .run(role, status, target.id, req.business.id);

    const updated = db.prepare('SELECT id, name, email, role, phone, status, created_at FROM users WHERE id = ?').get(target.id);
    logAudit(req.business.id, req.user.id, req.user.name, 'UPDATE_EMPLOYEE', 'user', target.id, `Updated ${target.name}: ${role}, ${status}`);
    res.json({ employee: updated });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update employee.' });
  }
});

// GET /api/admin/products (any authenticated user can view catalog for orders/bookings)
router.get('/products', requireAuth, (req, res) => {
  try {
    const db = getDb();
    const products = db.prepare('SELECT * FROM products WHERE business_id = ? ORDER BY type, name').all(req.business.id);
    res.json({ products });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load products.' });
  }
});

// POST /api/admin/products (Owner or Manager only)
router.post('/products', requireAuth, requireRole('Owner', 'Manager'), (req, res) => {
  try {
    const { name, type = 'product', sku = '', price = 0, duration_minutes = 60, stock = 0, description = '' } = req.body;
    if (!name) return res.status(400).json({ error: 'Product/service name is required.' });

    const db = getDb();
    const resIns = db.prepare(`
      INSERT INTO products (business_id, name, type, sku, price, duration_minutes, stock, description, active, is_demo)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 0)
    `).run(req.business.id, String(name).trim(), type, sku, Number(price) || 0, Number(duration_minutes) || 60, Number(stock) || 0, description);

    const created = db.prepare('SELECT * FROM products WHERE id = ?').get(resIns.lastInsertRowid);
    logAudit(req.business.id, req.user.id, req.user.name, 'CREATE', 'product', created.id, `Added ${type}: ${created.name}`);
    res.status(201).json({ product: created });
  } catch (err) {
    res.status(500).json({ error: 'Failed to create product/service.' });
  }
});

// DELETE /api/admin/products/:id (Owner or Manager only)
router.delete('/products/:id', requireAuth, requireRole('Owner', 'Manager'), (req, res) => {
  try {
    const db = getDb();
    const resDel = db.prepare('DELETE FROM products WHERE id = ? AND business_id = ?').run(req.params.id, req.business.id);
    if (resDel.changes === 0) return res.status(404).json({ error: 'Item not found.' });
    res.json({ message: 'Item deleted.' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete item.' });
  }
});

module.exports = router;
