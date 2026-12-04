const express = require('express');
const { getDb } = require('../database');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

// GET /api/notifications
router.get('/', requireAuth, (req, res) => {
  try {
    const db = getDb();
    const notifications = db.prepare(`
      SELECT *
      FROM notifications
      WHERE business_id = ? AND (user_id IS NULL OR user_id = ?)
      ORDER BY read_status ASC, id DESC
      LIMIT 50
    `).all(req.business.id, req.user.id);

    const unreadCount = notifications.filter(n => n.read_status === 0).length;
    res.json({ notifications, unreadCount });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load notifications.' });
  }
});

// PATCH /api/notifications/:id/read
router.patch('/:id/read', requireAuth, (req, res) => {
  try {
    const db = getDb();
    db.prepare('UPDATE notifications SET read_status = 1 WHERE id = ? AND business_id = ?')
      .run(req.params.id, req.business.id);
    res.json({ message: 'Marked as read.' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to mark notification as read.' });
  }
});

// POST /api/notifications/read-all
router.post('/read-all', requireAuth, (req, res) => {
  try {
    const db = getDb();
    db.prepare('UPDATE notifications SET read_status = 1 WHERE business_id = ? AND (user_id IS NULL OR user_id = ?)')
      .run(req.business.id, req.user.id);
    res.json({ message: 'All notifications marked as read.' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to mark all as read.' });
  }
});

module.exports = router;
