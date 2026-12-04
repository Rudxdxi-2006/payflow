const { getDb } = require('../database');

async function requireAuth(req, res, next) {
  try {
    if (!req.session || !req.session.userId) {
      return res.status(401).json({ error: 'Authentication required. Please log in.' });
    }

    const db = getDb();
    const user = await db.prepare(`
      SELECT id, business_id, name, email, role, phone, status, created_at
      FROM users
      WHERE id = ?
    `).get(req.session.userId);

    if (!user || user.status !== 'active') {
      req.session.destroy(() => {});
      return res.status(401).json({ error: 'Session invalid or account inactive.' });
    }

    const business = await db.prepare(`
      SELECT * FROM businesses WHERE id = ?
    `).get(user.business_id);

    if (!business) {
      return res.status(401).json({ error: 'Associated business not found.' });
    }

    req.user = user;
    req.business = business;
    next();
  } catch (err) {
    next(err);
  }
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: `Access denied. Required role: ${allowedRoles.join(' or ')}. Your role: ${req.user.role}.`
      });
    }
    next();
  };
}

module.exports = {
  requireAuth,
  requireRole
};
