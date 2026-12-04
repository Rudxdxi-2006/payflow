const express = require('express');
const { getDb, logAudit, createNotification } = require('../database');
const { requireAuth } = require('../middleware/auth');
const { addMinutesToTime } = require('../services/helpers');

const router = express.Router();

const BOOKING_STATUSES = ['Requested', 'Confirmed', 'Upcoming', 'Completed', 'Cancelled', 'No-show'];

async function hasBookingConflict(db, businessId, bookingDate, startTime, endTime, staffId, excludeBookingId = null) {
  let sql = `
    SELECT id, start_time, end_time, staff_name, service_name
    FROM bookings
    WHERE business_id = ?
      AND booking_date = ?
      AND status NOT IN ('Cancelled', 'No-show')
      AND start_time < ?
      AND end_time > ?
  `;
  const params = [businessId, bookingDate, endTime, startTime];

  if (excludeBookingId !== null && excludeBookingId !== undefined) {
    sql += ' AND id != ?';
    params.push(excludeBookingId);
  }
  if (staffId) {
    sql += ' AND (staff_id = ? OR staff_id IS NULL)';
    params.push(staffId);
  }

  const rows = await db.prepare(sql).all(...params);
  return rows[0] || null;
}

router.get('/', requireAuth, async (req, res) => {
  try {
    const db = getDb();
    const status = (req.query.status || '').trim();
    const date = (req.query.date || '').trim();

    let sql = `
      SELECT b.*, c.name AS customer_name, c.phone AS customer_phone, c.email AS customer_email
      FROM bookings b
      JOIN customers c ON b.customer_id = c.id
      WHERE b.business_id = ?
    `;
    const params = [req.business.id];
    if (status) {
      sql += ' AND b.status = ?';
      params.push(status);
    }
    if (date) {
      sql += ' AND b.booking_date = ?';
      params.push(date);
    }
    sql += ' ORDER BY b.booking_date ASC, b.start_time ASC';

    const bookings = await db.prepare(sql).all(...params);
    res.json({ bookings });
  } catch (err) {
    console.error('List bookings error:', err);
    res.status(500).json({ error: 'Failed to load bookings.' });
  }
});

router.post('/', requireAuth, async (req, res) => {
  try {
    const {
      customer_id,
      service_id = null,
      service_name,
      staff_id = null,
      staff_name = '',
      booking_date,
      start_time,
      duration_minutes = 60,
      status = 'Confirmed',
      notes = ''
    } = req.body;

    if (!customer_id || !service_name || !booking_date || !start_time) {
      return res.status(400).json({ error: 'Customer, service, date, and start time are required.' });
    }
    if (!BOOKING_STATUSES.includes(status)) {
      return res.status(400).json({ error: 'Invalid booking status.' });
    }

    const db = getDb();
    const customer = await db.prepare('SELECT id, name FROM customers WHERE id = ? AND business_id = ?').get(customer_id, req.business.id);
    if (!customer) return res.status(404).json({ error: 'Customer not found.' });

    const dur = Math.max(15, Number(duration_minutes) || 60);
    const end_time = addMinutesToTime(start_time, dur);

    const conflict = await hasBookingConflict(db, req.business.id, booking_date, start_time, end_time, staff_id);
    if (conflict) {
      return res.status(409).json({
        error: `Double booking prevented: Conflicts with "${conflict.service_name}" (${conflict.start_time} - ${conflict.end_time})${conflict.staff_name ? ` for ${conflict.staff_name}` : ''}.`
      });
    }

    let resolvedStaffName = staff_name;
    if (staff_id && !resolvedStaffName) {
      const st = await db.prepare('SELECT name FROM users WHERE id = ? AND business_id = ?').get(staff_id, req.business.id);
      if (st) resolvedStaffName = st.name;
    }

    const result = await db.prepare(`
      INSERT INTO bookings (business_id, customer_id, service_id, service_name, staff_id, staff_name, booking_date, start_time, end_time, duration_minutes, status, notes, is_demo)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
    `).run(req.business.id, customer.id, service_id, service_name, staff_id || null, resolvedStaffName, booking_date, start_time, end_time, dur, status, notes);

    const created = await db.prepare('SELECT * FROM bookings WHERE id = ?').get(result.lastInsertRowid);
    await logAudit(req.business.id, req.user.id, req.user.name, 'CREATE', 'booking', created.id, `Booked ${service_name} on ${booking_date} ${start_time}`);
    await createNotification(req.business.id, 'New Booking Created', `${customer.name} booked ${service_name} on ${booking_date} at ${start_time}.`, 'success', '/bookings.html');

    res.status(201).json({ booking: created });
  } catch (err) {
    console.error('Create booking error:', err);
    res.status(500).json({ error: 'Failed to create booking.' });
  }
});

router.put('/:id', requireAuth, async (req, res) => {
  try {
    const db = getDb();
    const existing = await db.prepare('SELECT * FROM bookings WHERE id = ? AND business_id = ?').get(req.params.id, req.business.id);
    if (!existing) return res.status(404).json({ error: 'Booking not found.' });

    const booking_date = req.body.booking_date || existing.booking_date;
    const start_time = req.body.start_time || existing.start_time;
    const duration_minutes = req.body.duration_minutes ? Math.max(15, Number(req.body.duration_minutes)) : existing.duration_minutes;
    const end_time = addMinutesToTime(start_time, duration_minutes);
    const staff_id = req.body.staff_id !== undefined ? req.body.staff_id : existing.staff_id;
    const status = req.body.status || existing.status;

    if (!BOOKING_STATUSES.includes(status)) {
      return res.status(400).json({ error: 'Invalid booking status.' });
    }

    if (!['Cancelled', 'No-show'].includes(status)) {
      const conflict = await hasBookingConflict(db, req.business.id, booking_date, start_time, end_time, staff_id, existing.id);
      if (conflict) {
        return res.status(409).json({
          error: `Reschedule conflict: Overlaps with "${conflict.service_name}" (${conflict.start_time} - ${conflict.end_time}).`
        });
      }
    }

    await db.prepare(`
      UPDATE bookings
      SET booking_date = ?, start_time = ?, end_time = ?, duration_minutes = ?, staff_id = ?, staff_name = ?, status = ?, notes = ?
      WHERE id = ? AND business_id = ?
    `).run(
      booking_date,
      start_time,
      end_time,
      duration_minutes,
      staff_id,
      req.body.staff_name !== undefined ? req.body.staff_name : existing.staff_name,
      status,
      req.body.notes !== undefined ? req.body.notes : existing.notes,
      existing.id,
      req.business.id
    );

    const updated = await db.prepare('SELECT * FROM bookings WHERE id = ?').get(existing.id);
    await logAudit(req.business.id, req.user.id, req.user.name, 'UPDATE', 'booking', existing.id, `Updated booking #${existing.id} (${booking_date} ${start_time}, ${status})`);
    if (status === 'Cancelled') {
      await createNotification(req.business.id, 'Booking Cancelled', `Booking for ${existing.service_name} on ${booking_date} was cancelled.`, 'warning', '/bookings.html');
    }

    res.json({ booking: updated });
  } catch (err) {
    console.error('Update booking error:', err);
    res.status(500).json({ error: 'Failed to update booking.' });
  }
});

router.delete('/:id', requireAuth, async (req, res) => {
  try {
    const db = getDb();
    const resDel = await db.prepare('DELETE FROM bookings WHERE id = ? AND business_id = ?').run(req.params.id, req.business.id);
    if (resDel.changes === 0) return res.status(404).json({ error: 'Booking not found.' });
    res.json({ message: 'Booking deleted.' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete booking.' });
  }
});

module.exports = router;
