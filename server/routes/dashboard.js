const express = require('express');
const { getDb } = require('../database');
const { requireAuth } = require('../middleware/auth');
const { todayISO, addDaysISO } = require('../services/helpers');

const router = express.Router();

function resolveDateRange(range, start, end) {
  const today = todayISO();
  if (range === 'today') return { startDate: today, endDate: today };
  if (range === 'week') return { startDate: addDaysISO(today, -6), endDate: today };
  if (range === 'month') return { startDate: today.slice(0, 7) + '-01', endDate: today };
  if (range === 'custom' && start && end) return { startDate: start, endDate: end };
  return { startDate: null, endDate: null };
}

// GET /api/dashboard/summary
router.get('/summary', requireAuth, (req, res) => {
  try {
    const db = getDb();
    const businessId = req.business.id;
    const { range = 'all', start, end } = req.query;
    const { startDate, endDate } = resolveDateRange(range, start, end);
    const today = todayISO();

    const dateClausePay = startDate ? 'AND COALESCE(payment_date, due_date) BETWEEN ? AND ?' : '';
    const dateParamsPay = startDate ? [businessId, startDate, endDate] : [businessId];

    const payStats = db.prepare(`
      SELECT
        COALESCE(SUM(amount), 0) AS total_revenue,
        COALESCE(SUM(amount_received), 0) AS amount_received,
        COALESCE(SUM(balance), 0) AS pending_payments
      FROM payments
      WHERE business_id = ? ${dateClausePay}
    `).get(...dateParamsPay);

    const dateClauseOrd = startDate ? 'AND order_date BETWEEN ? AND ?' : '';
    const dateParamsOrd = startDate ? [businessId, startDate, endDate] : [businessId];

    const ordStats = db.prepare(`
      SELECT COUNT(*) AS total_orders
      FROM orders
      WHERE business_id = ? ${dateClauseOrd}
    `).get(...dateParamsOrd);

    const bookingStats = db.prepare(`
      SELECT
        SUM(CASE WHEN status NOT IN ('Cancelled', 'No-show', 'Completed') THEN 1 ELSE 0 END) AS active_bookings,
        SUM(CASE WHEN status IN ('Confirmed', 'Upcoming', 'Requested') AND booking_date >= ? THEN 1 ELSE 0 END) AS upcoming_appointments
      FROM bookings
      WHERE business_id = ?
    `).get(today, businessId);

    const recentTransactions = db.prepare(`
      SELECT p.*, c.name AS customer_name
      FROM payments p
      JOIN customers c ON p.customer_id = c.id
      WHERE p.business_id = ?
      ORDER BY COALESCE(p.payment_date, p.created_at) DESC, p.id DESC
      LIMIT 6
    `).all(businessId);

    const pendingList = db.prepare(`
      SELECT p.*, c.name AS customer_name
      FROM payments p
      JOIN customers c ON p.customer_id = c.id
      WHERE p.business_id = ? AND p.balance > 0
      ORDER BY p.due_date ASC
      LIMIT 6
    `).all(businessId);

    const upcomingBookings = db.prepare(`
      SELECT b.*, c.name AS customer_name
      FROM bookings b
      JOIN customers c ON b.customer_id = c.id
      WHERE b.business_id = ? AND b.booking_date >= ? AND b.status NOT IN ('Cancelled', 'No-show', 'Completed')
      ORDER BY b.booking_date ASC, b.start_time ASC
      LIMIT 6
    `).all(businessId, today);

    const recentOrders = db.prepare(`
      SELECT o.*, c.name AS customer_name
      FROM orders o
      JOIN customers c ON o.customer_id = c.id
      WHERE o.business_id = ?
      ORDER BY o.order_date DESC, o.id DESC
      LIMIT 6
    `).all(businessId);

    // Revenue chart (last 6 months or daily in range)
    const revenueSeries = db.prepare(`
      SELECT
        substr(COALESCE(payment_date, due_date), 1, 7) AS period,
        COALESCE(SUM(amount_received), 0) AS received,
        COALESCE(SUM(balance), 0) AS pending
      FROM payments
      WHERE business_id = ?
      GROUP BY period
      ORDER BY period ASC
      LIMIT 12
    `).all(businessId);

    res.json({
      isDemo: Boolean(req.business.is_demo),
      range,
      stats: {
        totalRevenue: Number(payStats.total_revenue) || 0,
        amountReceived: Number(payStats.amount_received) || 0,
        pendingPayments: Number(payStats.pending_payments) || 0,
        totalOrders: Number(ordStats.total_orders) || 0,
        activeBookings: Number(bookingStats.active_bookings) || 0,
        upcomingAppointments: Number(bookingStats.upcoming_appointments) || 0
      },
      revenueSeries,
      recentTransactions,
      pendingList,
      upcomingBookings,
      recentOrders
    });
  } catch (err) {
    console.error('Dashboard summary error:', err);
    res.status(500).json({ error: 'Failed to load dashboard summary.' });
  }
});

module.exports = router;
