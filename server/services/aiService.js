const { todayISO, addDaysISO } = require('./helpers');

function fmtMoney(amount, currency = 'USD') {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(Number(amount) || 0);
}

function answerBusinessQuery(db, businessId, question, currency = 'USD') {
  const q = String(question || '').trim().toLowerCase();
  const today = todayISO();
  const weekEnd = addDaysISO(today, 7);
  const monthStart = today.slice(0, 7) + '-01';

  if (!q) {
    return {
      answer: 'Ask me about pending payments, overdue customers, upcoming bookings, this month\'s revenue, or processing orders.',
      mode: 'rule-based',
      data: {}
    };
  }

  // 1. Overdue payments / customers with overdue payments
  if (q.includes('overdue')) {
    const rows = db.prepare(`
      SELECT p.transaction_id, p.amount, p.amount_received, p.balance, p.due_date, c.name AS customer_name
      FROM payments p
      JOIN customers c ON p.customer_id = c.id
      WHERE p.business_id = ? AND (p.status = 'Overdue' OR (p.balance > 0 AND p.due_date < ?))
      ORDER BY p.due_date ASC
    `).all(businessId, today);

    if (rows.length === 0) {
      return {
        answer: 'Great news! There are currently 0 overdue payments in your database.',
        mode: 'rule-based',
        data: { count: 0, totalOverdue: 0, items: [] }
      };
    }

    const totalOverdue = rows.reduce((s, r) => s + Number(r.balance), 0);
    const list = rows.slice(0, 6).map(r => `• ${r.customer_name} (${r.transaction_id}): ${fmtMoney(r.balance, currency)} due ${r.due_date}`).join('\n');
    return {
      answer: `You have ${rows.length} overdue payment(s) totaling ${fmtMoney(totalOverdue, currency)}:\n${list}${rows.length > 6 ? `\n...and ${rows.length - 6} more.` : ''}`,
      mode: 'rule-based',
      data: { count: rows.length, totalOverdue, items: rows }
    };
  }

  // 2. Pending payments
  if (q.includes('pending') || q.includes('due') || q.includes('owe') || q.includes('outstanding')) {
    const summary = db.prepare(`
      SELECT COUNT(*) AS cnt, COALESCE(SUM(balance), 0) AS total_balance
      FROM payments
      WHERE business_id = ? AND balance > 0
    `).get(businessId);

    const breakdown = db.prepare(`
      SELECT status, COUNT(*) AS cnt, COALESCE(SUM(balance), 0) AS bal
      FROM payments
      WHERE business_id = ? AND balance > 0
      GROUP BY status
    `).all(businessId);

    const details = breakdown.map(b => `${b.status}: ${b.cnt} (${fmtMoney(b.bal, currency)})`).join(' | ');
    return {
      answer: `Total pending balance across ${summary.cnt} unpaid/partial record(s) is ${fmtMoney(summary.total_balance, currency)}.${details ? `\nBreakdown: ${details}` : ''}`,
      mode: 'rule-based',
      data: { summary, breakdown }
    };
  }

  // 3. Bookings this week / upcoming appointments
  if (q.includes('booking') || q.includes('appointment') || q.includes('schedule')) {
    const isWeek = q.includes('week');
    const rows = db.prepare(`
      SELECT b.booking_date, b.start_time, b.service_name, b.staff_name, b.status, c.name AS customer_name
      FROM bookings b
      JOIN customers c ON b.customer_id = c.id
      WHERE b.business_id = ?
        AND b.status NOT IN ('Cancelled', 'No-show', 'Completed')
        AND b.booking_date >= ?
        ${isWeek ? 'AND b.booking_date <= ?' : ''}
      ORDER BY b.booking_date ASC, b.start_time ASC
      LIMIT 10
    `).all(...(isWeek ? [businessId, today, weekEnd] : [businessId, today]));

    if (rows.length === 0) {
      return {
        answer: `You have 0 upcoming bookings${isWeek ? ' this week' : ''} starting from ${today}.`,
        mode: 'rule-based',
        data: { count: 0, items: [] }
      };
    }

    const list = rows.map(r => `• ${r.booking_date} ${r.start_time} — ${r.customer_name} (${r.service_name}${r.staff_name ? `, Staff: ${r.staff_name}` : ''}) [${r.status}]`).join('\n');
    return {
      answer: `You have ${rows.length} upcoming booking(s)${isWeek ? ' in the next 7 days' : ''}:\n${list}`,
      mode: 'rule-based',
      data: { count: rows.length, items: rows }
    };
  }

  // 4. Revenue this month / total revenue
  if (q.includes('revenue') || q.includes('earned') || q.includes('income') || q.includes('received')) {
    const isMonth = q.includes('month');
    const row = db.prepare(`
      SELECT
        COALESCE(SUM(amount), 0) AS billed,
        COALESCE(SUM(amount_received), 0) AS received,
        COALESCE(SUM(balance), 0) AS pending
      FROM payments
      WHERE business_id = ?
        ${isMonth ? 'AND COALESCE(payment_date, due_date) >= ?' : ''}
    `).get(...(isMonth ? [businessId, monthStart] : [businessId]));

    return {
      answer: `${isMonth ? `This month (since ${monthStart})` : 'Overall'}: Total billed is ${fmtMoney(row.billed, currency)}, amount received is ${fmtMoney(row.received, currency)}, and remaining pending balance is ${fmtMoney(row.pending, currency)}.`,
      mode: 'rule-based',
      data: row
    };
  }

  // 5. Orders processing / order status
  if (q.includes('order')) {
    const processingOnly = q.includes('processing') || q.includes('active') || q.includes('pending');
    const rows = db.prepare(`
      SELECT o.order_number, o.order_date, o.total, o.order_status, o.payment_status, c.name AS customer_name
      FROM orders o
      JOIN customers c ON o.customer_id = c.id
      WHERE o.business_id = ?
        ${processingOnly ? "AND o.order_status IN ('New', 'Confirmed', 'Processing', 'Packed', 'Shipped')" : ''}
      ORDER BY o.order_date DESC, o.id DESC
      LIMIT 10
    `).all(businessId);

    if (rows.length === 0) {
      return {
        answer: 'No matching orders found in your database.',
        mode: 'rule-based',
        data: { count: 0, items: [] }
      };
    }

    const list = rows.map(r => `• ${r.order_number} — ${r.customer_name}: ${fmtMoney(r.total, currency)} (${r.order_status}, Payment: ${r.payment_status})`).join('\n');
    return {
      answer: `Found ${rows.length} ${processingOnly ? 'active/processing ' : ''}order(s):\n${list}`,
      mode: 'rule-based',
      data: { count: rows.length, items: rows }
    };
  }

  // 6. Customers summary
  if (q.includes('customer') || q.includes('client')) {
    const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM customers WHERE business_id = ?').get(businessId);
    const topCustomers = db.prepare(`
      SELECT c.name, COALESCE(SUM(p.amount_received), 0) AS paid, COALESCE(SUM(p.balance), 0) AS balance
      FROM customers c
      LEFT JOIN payments p ON p.customer_id = c.id
      WHERE c.business_id = ?
      GROUP BY c.id
      ORDER BY paid DESC
      LIMIT 5
    `).all(businessId);

    const list = topCustomers.map(c => `• ${c.name}: Paid ${fmtMoney(c.paid, currency)}, Balance ${fmtMoney(c.balance, currency)}`).join('\n');
    return {
      answer: `You have ${countRow.cnt} total customer(s). Top customers by payments received:\n${list}`,
      mode: 'rule-based',
      data: { count: countRow.cnt, topCustomers }
    };
  }

  // 7. Invoices summary
  if (q.includes('invoice')) {
    const inv = db.prepare(`
      SELECT COUNT(*) AS cnt, COALESCE(SUM(total_amount), 0) AS total, COALESCE(SUM(balance), 0) AS balance
      FROM invoices WHERE business_id = ?
    `).get(businessId);
    return {
      answer: `You have ${inv.cnt} invoice(s) totaling ${fmtMoney(inv.total, currency)}, with ${fmtMoney(inv.balance, currency)} remaining unpaid.`,
      mode: 'rule-based',
      data: inv
    };
  }

  // Fallback summary from live database
  const stats = db.prepare(`
    SELECT
      (SELECT COALESCE(SUM(amount_received), 0) FROM payments WHERE business_id = ?) AS received,
      (SELECT COALESCE(SUM(balance), 0) FROM payments WHERE business_id = ?) AS pending,
      (SELECT COUNT(*) FROM orders WHERE business_id = ?) AS orders,
      (SELECT COUNT(*) FROM bookings WHERE business_id = ? AND status NOT IN ('Cancelled', 'No-show', 'Completed')) AS active_bookings
  `).get(businessId, businessId, businessId, businessId);

  return {
    answer: `Here is your live business snapshot: Received ${fmtMoney(stats.received, currency)}, Pending ${fmtMoney(stats.pending, currency)}, ${stats.orders} total orders, and ${stats.active_bookings} active bookings.\nTry asking: "How much payment is pending?", "Which customers have overdue payments?", "How many bookings do I have this week?", or "Which orders are still processing?"`,
    mode: 'rule-based',
    data: stats
  };
}

module.exports = {
  answerBusinessQuery
};
