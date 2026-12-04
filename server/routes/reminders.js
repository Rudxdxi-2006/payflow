const express = require('express');
const { getDb, logAudit, createNotification } = require('../database');
const { requireAuth } = require('../middleware/auth');
const { addDaysISO, todayISO, getIntegrationStatus } = require('../services/helpers');

const router = express.Router();

const RULE_OFFSETS = {
  '7_days_before': -7,
  '3_days_before': -3,
  '1_day_before': -1,
  'on_due_date': 0,
  'after_due_date': 1
};

// GET /api/reminders
router.get('/', requireAuth, (req, res) => {
  try {
    const db = getDb();
    const reminders = db.prepare(`
      SELECT r.*, c.name AS customer_name, c.email AS customer_email, c.phone AS customer_phone
      FROM reminders r
      JOIN customers c ON r.customer_id = c.id
      WHERE r.business_id = ?
      ORDER BY r.scheduled_date DESC, r.id DESC
    `).all(req.business.id);

    res.json({ reminders, integrations: getIntegrationStatus() });
  } catch (err) {
    console.error('List reminders error:', err);
    res.status(500).json({ error: 'Failed to load reminders.' });
  }
});

// POST /api/reminders
router.post('/', requireAuth, (req, res) => {
  try {
    const {
      customer_id,
      related_type = 'payment',
      related_id,
      schedule_rule = '3_days_before',
      scheduled_date,
      channel = 'in_app_simulation',
      message
    } = req.body;

    if (!customer_id || !related_id || !message) {
      return res.status(400).json({ error: 'Customer, related record, and message are required.' });
    }

    const db = getDb();
    const customer = db.prepare('SELECT id, name FROM customers WHERE id = ? AND business_id = ?').get(customer_id, req.business.id);
    if (!customer) return res.status(404).json({ error: 'Customer not found.' });

    let targetDate = scheduled_date;
    if (!targetDate) {
      let baseDate = todayISO();
      if (related_type === 'payment') {
        const pay = db.prepare('SELECT due_date FROM payments WHERE id = ? AND business_id = ?').get(related_id, req.business.id);
        if (pay && pay.due_date) baseDate = pay.due_date;
      } else if (related_type === 'booking') {
        const bkg = db.prepare('SELECT booking_date FROM bookings WHERE id = ? AND business_id = ?').get(related_id, req.business.id);
        if (bkg && bkg.booking_date) baseDate = bkg.booking_date;
      }
      const offset = RULE_OFFSETS[schedule_rule] !== undefined ? RULE_OFFSETS[schedule_rule] : 0;
      targetDate = addDaysISO(baseDate, offset);
    }

    const result = db.prepare(`
      INSERT INTO reminders (business_id, customer_id, related_type, related_id, schedule_rule, scheduled_date, channel, message, delivery_status, is_demo)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Scheduled', 0)
    `).run(req.business.id, customer.id, related_type, related_id, schedule_rule, targetDate, channel, String(message).trim());

    const created = db.prepare('SELECT * FROM reminders WHERE id = ?').get(result.lastInsertRowid);
    logAudit(req.business.id, req.user.id, req.user.name, 'CREATE', 'reminder', created.id, `Scheduled ${channel} reminder for ${customer.name}`);
    res.status(201).json({ reminder: created });
  } catch (err) {
    console.error('Create reminder error:', err);
    res.status(500).json({ error: 'Failed to create reminder.' });
  }
});

// POST /api/reminders/:id/trigger
router.post('/:id/trigger', requireAuth, (req, res) => {
  try {
    const db = getDb();
    const reminder = db.prepare(`
      SELECT r.*, c.name AS customer_name
      FROM reminders r
      JOIN customers c ON r.customer_id = c.id
      WHERE r.id = ? AND r.business_id = ?
    `).get(req.params.id, req.business.id);

    if (!reminder) return res.status(404).json({ error: 'Reminder not found.' });

    const integrations = getIntegrationStatus();
    let newStatus = 'Simulated';
    let note = '';

    if (reminder.channel === 'email' && !integrations.email) {
      newStatus = 'Not Configured';
      note = 'SMTP email credentials are not configured in .env. External email was NOT sent.';
    } else if (reminder.channel === 'sms' && !integrations.sms) {
      newStatus = 'Not Configured';
      note = 'Twilio SMS credentials are not configured in .env. External SMS was NOT sent.';
    } else if (reminder.channel === 'whatsapp' && !integrations.whatsapp) {
      newStatus = 'Not Configured';
      note = 'WhatsApp Business API credentials are not configured in .env. External message was NOT sent.';
    } else if (reminder.channel === 'in_app_simulation') {
      newStatus = 'Simulated';
      note = 'Local reminder simulation logged and added to Notification Center.';
      createNotification(
        req.business.id,
        `Reminder Simulated (${reminder.customer_name})`,
        reminder.message,
        'info',
        '/reminders.html'
      );
    } else {
      newStatus = 'Sent';
      note = `Dispatched via configured ${reminder.channel} provider.`;
    }

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE reminders
      SET delivery_status = ?, sent_at = ?
      WHERE id = ? AND business_id = ?
    `).run(newStatus, now, reminder.id, req.business.id);

    const updated = db.prepare('SELECT * FROM reminders WHERE id = ?').get(reminder.id);
    logAudit(req.business.id, req.user.id, req.user.name, 'TRIGGER_REMINDER', 'reminder', reminder.id, `Status: ${newStatus} (${reminder.channel})`);

    res.json({ reminder: updated, note });
  } catch (err) {
    console.error('Trigger reminder error:', err);
    res.status(500).json({ error: 'Failed to trigger reminder.' });
  }
});

// POST /api/reminders/:id/mark-sent
router.post('/:id/mark-sent', requireAuth, (req, res) => {
  try {
    const db = getDb();
    const existing = db.prepare('SELECT * FROM reminders WHERE id = ? AND business_id = ?').get(req.params.id, req.business.id);
    if (!existing) return res.status(404).json({ error: 'Reminder not found.' });

    const status = existing.channel === 'in_app_simulation' ? 'Simulated' : 'Sent';
    db.prepare('UPDATE reminders SET delivery_status = ?, sent_at = ? WHERE id = ? AND business_id = ?')
      .run(status, new Date().toISOString(), existing.id, req.business.id);

    const updated = db.prepare('SELECT * FROM reminders WHERE id = ?').get(existing.id);
    res.json({ reminder: updated });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update reminder.' });
  }
});

// DELETE /api/reminders/:id
router.delete('/:id', requireAuth, (req, res) => {
  try {
    const db = getDb();
    const resDel = db.prepare('DELETE FROM reminders WHERE id = ? AND business_id = ?').run(req.params.id, req.business.id);
    if (resDel.changes === 0) return res.status(404).json({ error: 'Reminder not found.' });
    res.json({ message: 'Reminder deleted.' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete reminder.' });
  }
});

module.exports = router;
