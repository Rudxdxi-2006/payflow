const express = require('express');
const bcrypt = require('bcryptjs');
const { getDb, logAudit, createNotification } = require('../database');
const { requireAuth } = require('../middleware/auth');
const { ensureDemoBusinessSeeded } = require('../services/seedService');
const { getIntegrationStatus } = require('../services/helpers');

const router = express.Router();

const VALID_CATEGORIES = [
  'Retail shops',
  'Freelancers',
  'Salons',
  'Coaching centres',
  'Clinics',
  'Event planners',
  'Service providers',
  'Other businesses'
];

// POST /api/auth/register
router.post('/register', (req, res) => {
  try {
    const { fullName, email, password, businessName, businessCategory, contactNumber } = req.body;
    if (!fullName || !email || !password || !businessName || !businessCategory || !contactNumber) {
      return res.status(400).json({ error: 'All registration fields are required.' });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }
    if (!VALID_CATEGORIES.includes(businessCategory)) {
      return res.status(400).json({ error: 'Invalid business category.' });
    }

    const db = getDb();
    const normalizedEmail = String(email).trim().toLowerCase();
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail);
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const passwordHash = bcrypt.hashSync(password, 10);

    const tx = db.transaction(() => {
      const bizRes = db.prepare(`
        INSERT INTO businesses (name, category, contact_number, email, is_demo)
        VALUES (?, ?, ?, ?, 0)
      `).run(String(businessName).trim(), businessCategory, String(contactNumber).trim(), normalizedEmail);

      const businessId = bizRes.lastInsertRowid;

      const userRes = db.prepare(`
        INSERT INTO users (business_id, name, email, password_hash, role, phone, status)
        VALUES (?, ?, ?, ?, 'Owner', ?, 'active')
      `).run(businessId, String(fullName).trim(), normalizedEmail, passwordHash, String(contactNumber).trim());

      return { businessId, userId: userRes.lastInsertRowid };
    });

    const { businessId, userId } = tx();
    req.session.userId = userId;

    logAudit(businessId, userId, fullName, 'REGISTER', 'user', userId, 'Registered new business owner account');
    createNotification(businessId, 'Welcome to PAYFLOW', `Your workspace for ${businessName} is ready.`, 'success', '/dashboard.html', userId, 0);

    const user = db.prepare('SELECT id, business_id, name, email, role, phone, status FROM users WHERE id = ?').get(userId);
    const business = db.prepare('SELECT * FROM businesses WHERE id = ?').get(businessId);
    res.status(201).json({ user, business, integrations: getIntegrationStatus() });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ error: 'Failed to register user.' });
  }
});

// POST /api/auth/login
router.post('/login', (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const db = getDb();
    const normalizedEmail = String(email).trim().toLowerCase();
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(normalizedEmail);

    if (!user || !bcrypt.compareSync(password, user.password_hash)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }
    if (user.status !== 'active') {
      return res.status(403).json({ error: 'Your account is inactive. Contact your administrator.' });
    }

    req.session.userId = user.id;
    const business = db.prepare('SELECT * FROM businesses WHERE id = ?').get(user.business_id);
    logAudit(user.business_id, user.id, user.name, 'LOGIN', 'user', user.id, 'User signed in');

    const { password_hash, ...safeUser } = user;
    res.json({ user: safeUser, business, integrations: getIntegrationStatus() });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Failed to log in.' });
  }
});

// POST /api/auth/demo-login
router.post('/demo-login', (req, res) => {
  try {
    const role = ['Owner', 'Manager', 'Staff'].includes(req.body?.role) ? req.body.role : 'Owner';
    const businessId = ensureDemoBusinessSeeded();
    const db = getDb();
    const user = db.prepare('SELECT * FROM users WHERE business_id = ? AND role = ? LIMIT 1').get(businessId, role);
    if (!user) {
      return res.status(404).json({ error: 'Demo user not found.' });
    }
    req.session.userId = user.id;
    const business = db.prepare('SELECT * FROM businesses WHERE id = ?').get(businessId);
    const { password_hash, ...safeUser } = user;
    res.json({ user: safeUser, business, integrations: getIntegrationStatus() });
  } catch (err) {
    console.error('Demo login error:', err);
    res.status(500).json({ error: 'Failed to launch demo.' });
  }
});

// POST /api/auth/logout
router.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('connect.sid');
    res.json({ message: 'Logged out successfully.' });
  });
});

// GET /api/auth/me
router.get('/me', requireAuth, (req, res) => {
  res.json({
    user: req.user,
    business: req.business,
    integrations: getIntegrationStatus()
  });
});

// PUT /api/auth/profile
router.put('/profile', requireAuth, (req, res) => {
  try {
    const { name, phone, currentPassword, newPassword } = req.body;
    const db = getDb();

    if (newPassword) {
      if (String(newPassword).length < 6) {
        return res.status(400).json({ error: 'New password must be at least 6 characters.' });
      }
      const fullUser = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
      if (!currentPassword || !bcrypt.compareSync(currentPassword, fullUser.password_hash)) {
        return res.status(400).json({ error: 'Current password is incorrect.' });
      }
      const newHash = bcrypt.hashSync(newPassword, 10);
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(newHash, req.user.id);
    }

    db.prepare('UPDATE users SET name = ?, phone = ? WHERE id = ?').run(
      name ? String(name).trim() : req.user.name,
      phone !== undefined ? String(phone).trim() : req.user.phone,
      req.user.id
    );

    const updated = db.prepare('SELECT id, business_id, name, email, role, phone, status FROM users WHERE id = ?').get(req.user.id);
    logAudit(req.business.id, req.user.id, updated.name, 'UPDATE_PROFILE', 'user', req.user.id, 'Updated personal profile');
    res.json({ user: updated });
  } catch (err) {
    console.error('Profile update error:', err);
    res.status(500).json({ error: 'Failed to update profile.' });
  }
});

module.exports = router;
