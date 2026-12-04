const express = require('express');
const { getDb } = require('../database');
const { requireAuth } = require('../middleware/auth');
const { todayISO, addDaysISO } = require('../services/helpers');

const router = express.Router();

// GET /api/analytics
router.get('/', requireAuth, (req, res) => {
  try {
    const db = getDb();
    const businessId = req.business.id;
    const { range = 'all', start, end } = req.query;
    const today = todayISO();

    let startDate = null;
    let endDate = null;
    if (range === 'daily' || range === 'today') {
      startDate = today;
      endDate = today;
    } else if (range === 'weekly' || range === 'week') {
      startDate = addDaysISO(today, -6);
      endDate = today;
    } else if (range === 'monthly' || range === 'month') {
      startDate = today.slice(0, 7) + '-01';
      endDate = today;
    } else if (range === 'custom' && start && end) {
      startDate = start;
      endDate = end;
    }

    const payFilter = startDate ? 'AND COALESCE(payment_date, due_date) BETWEEN ? AND ?' : '';
    const payParams = startDate ? [businessId, startDate, endDate] : [businessId];

    // 1. Monthly revenue
    const monthlyRevenue = db.prepare(`
      SELECT substr(COALESCE(payment_date, due_date), 1, 7) AS month,
             COALESCE(SUM(amount_received), 0) AS received,
             COALESCE(SUM(balance), 0) AS pending
      FROM payments
      WHERE business_id = ? ${payFilter}
      GROUP BY month
      ORDER BY month ASC
    `).all(...payParams);

    // 2. Paid vs Pending payments
    const paidVsPending = db.prepare(`
      SELECT
        COALESCE(SUM(amount_received), 0) AS paid,
        COALESCE(SUM(CASE WHEN status != 'Overdue' THEN balance ELSE 0 END), 0) AS pending,
        COALESCE(SUM(CASE WHEN status = 'Overdue' THEN balance ELSE 0 END), 0) AS overdue
      FROM payments
      WHERE business_id = ? ${payFilter}
    `).get(...payParams);

    // 3. Order status distribution
    const ordFilter = startDate ? 'AND order_date BETWEEN ? AND ?' : '';
    const ordParams = startDate ? [businessId, startDate, endDate] : [businessId];
    const orderDistribution = db.prepare(`
      SELECT order_status AS status, COUNT(*) AS count, COALESCE(SUM(total), 0) AS revenue
      FROM orders
      WHERE business_id = ? ${ordFilter}
      GROUP BY order_status
    `).all(...ordParams);

    // 4. Booking trends
    const bookingTrends = db.prepare(`
      SELECT booking_date AS date, COUNT(*) AS count
      FROM bookings
      WHERE business_id = ?
      GROUP BY booking_date
      ORDER BY booking_date ASC
      LIMIT 30
    `).all(businessId);

    // 5. Customer growth
    const customerGrowth = db.prepare(`
      SELECT substr(created_at, 1, 10) AS date, COUNT(*) AS count
      FROM customers
      WHERE business_id = ?
      GROUP BY date
      ORDER BY date ASC
    `).all(businessId);

    // 6. Top outstanding payments
    const outstandingList = db.prepare(`
      SELECT p.transaction_id, p.balance, p.due_date, p.status, c.name AS customer_name
      FROM payments p
      JOIN customers c ON p.customer_id = c.id
      WHERE p.business_id = ? AND p.balance > 0
      ORDER BY p.balance DESC
      LIMIT 10
    `).all(businessId);

    res.json({
      range,
      startDate,
      endDate,
      monthlyRevenue,
      paidVsPending,
      orderDistribution,
      bookingTrends,
      customerGrowth,
      outstandingList
    });
  } catch (err) {
    console.error('Analytics error:', err);
    res.status(500).json({ error: 'Failed to load analytics.' });
  }
});

module.exports = router;
