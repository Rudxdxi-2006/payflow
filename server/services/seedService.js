const bcrypt = require('bcryptjs');
const { getDb } = require('../database');
const { todayISO, addDaysISO, computePaymentStatus, addMinutesToTime } = require('./helpers');

function ensureDemoBusinessSeeded() {
  const db = getDb();
  const existing = db.prepare("SELECT id FROM businesses WHERE is_demo = 1 LIMIT 1").get();
  if (existing) return existing.id;

  const today = todayISO();
  const passwordHash = bcrypt.hashSync('PayflowDemo123!', 10);

  const insertBusiness = db.prepare(`
    INSERT INTO businesses (name, category, contact_number, email, address, currency, tax_rate, booking_start_hour, booking_end_hour, is_demo)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);

  const bizRes = insertBusiness.run(
    'Apex Studio & Retail (Demo)',
    'Service providers',
    '+1 (555) 234-8900',
    'hello@apexstudio-demo.com',
    '420 Market Street, Suite 300, San Francisco, CA',
    'USD',
    8.5,
    '09:00',
    '19:00'
  );
  const businessId = bizRes.lastInsertRowid;

  // Users: Owner, Manager, Staff
  const insertUser = db.prepare(`
    INSERT INTO users (business_id, name, email, password_hash, role, phone, status)
    VALUES (?, ?, ?, ?, ?, ?, 'active')
  `);
  const ownerId = insertUser.run(businessId, 'Aarav Mehta', 'demo@payflow.app', passwordHash, 'Owner', '+1 (555) 234-8901').lastInsertRowid;
  const managerId = insertUser.run(businessId, 'Elena Rostova', 'manager@payflow.app', passwordHash, 'Manager', '+1 (555) 234-8902').lastInsertRowid;
  const staffId = insertUser.run(businessId, 'Marcus Vance', 'staff@payflow.app', passwordHash, 'Staff', '+1 (555) 234-8903').lastInsertRowid;

  // 12 Customers
  const customerData = [
    ['CUST-1001', 'Liam Carter', 'liam.carter@example.com', '+1 555-0101', '128 Pine St, San Francisco, CA', 'VIP repeat client'],
    ['CUST-1002', 'Sophia Chen', 'sophia.chen@example.com', '+1 555-0102', '45 Oak Ave, Oakland, CA', 'Prefers email invoices'],
    ['CUST-1003', 'Noah Patel', 'noah.patel@example.com', '+1 555-0103', '890 Elm Blvd, San Jose, CA', 'Monthly retainer account'],
    ['CUST-1004', 'Olivia Brooks', 'olivia.brooks@example.com', '+1 555-0104', '332 Cedar Ln, Berkeley, CA', 'Weekend appointments only'],
    ['CUST-1005', 'Ethan Kim', 'ethan.kim@example.com', '+1 555-0105', '711 Maple Dr, Palo Alto, CA', 'Wholesale buyer'],
    ['CUST-1006', 'Ava Martinez', 'ava.martinez@example.com', '+1 555-0106', '219 Birch Ct, Daly City, CA', 'Requires tax invoice'],
    ['CUST-1007', 'Lucas Wright', 'lucas.wright@example.com', '+1 555-0107', '504 Walnut St, San Mateo, CA', 'Corporate account'],
    ['CUST-1008', 'Mia Thompson', 'mia.thompson@example.com', '+1 555-0108', '615 Spruce Way, Fremont, CA', 'New referral customer'],
    ['CUST-1009', 'Mason Lee', 'mason.lee@example.com', '+1 555-0109', '922 Willow Rd, Santa Clara, CA', 'Net-15 payment terms'],
    ['CUST-1010', 'Isabella Garcia', 'isabella.garcia@example.com', '+1 555-0110', '147 Chestnut Pl, Redwood City, CA', 'Event package client'],
    ['CUST-1011', 'James Anderson', 'james.anderson@example.com', '+1 555-0111', '388 Poplar Ave, Mountain View, CA', 'Equipment maintenance plan'],
    ['CUST-1012', 'Charlotte Nguyen', 'charlotte.nguyen@example.com', '+1 555-0112', '803 Sycamore St, Sunnyvale, CA', 'Priority support tier']
  ];

  const insertCustomer = db.prepare(`
    INSERT INTO customers (business_id, customer_code, name, email, phone, address, notes, is_demo)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1)
  `);
  const customerIds = customerData.map(c => insertCustomer.run(businessId, ...c).lastInsertRowid);

  // 8 Products & Services
  const catalogData = [
    ['Executive Strategy Session', 'service', 'SRV-101', 250.00, 60, 0, '1-on-1 business & operations consultation'],
    ['Full Brand & Design Package', 'service', 'SRV-102', 1200.00, 120, 0, 'Complete visual identity & digital kit'],
    ['Monthly Maintenance Retainer', 'service', 'SRV-103', 450.00, 45, 0, 'Ongoing support & priority scheduling'],
    ['VIP Studio Session', 'service', 'SRV-104', 180.00, 90, 0, 'Dedicated studio booking with senior staff'],
    ['Smart POS Terminal Kit', 'product', 'PRD-201', 399.00, 0, 24, 'Wireless countertop terminal & stand'],
    ['Thermal Receipt Printer', 'product', 'PRD-202', 149.00, 0, 40, 'High-speed Bluetooth & USB printer'],
    ['Starter Inventory Bundle', 'product', 'PRD-203', 620.00, 0, 15, 'Scanner, labels, and starter hardware'],
    ['Premium Gift & Merch Box', 'product', 'PRD-204', 85.00, 0, 60, 'Curated branded merchandise set']
  ];

  const insertProduct = db.prepare(`
    INSERT INTO products (business_id, name, type, sku, price, duration_minutes, stock, description, is_demo)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);
  const productIds = catalogData.map(p => insertProduct.run(businessId, ...p).lastInsertRowid);

  // 15 Orders
  const orderStatuses = [
    'Delivered', 'Delivered', 'Delivered', 'Shipped', 'Shipped',
    'Packed', 'Processing', 'Processing', 'Confirmed', 'Confirmed',
    'New', 'New', 'Delivered', 'Cancelled', 'Returned'
  ];
  const insertOrder = db.prepare(`
    INSERT INTO orders (business_id, customer_id, order_number, order_date, subtotal, tax_amount, discount_amount, total, payment_status, order_status, notes, is_demo)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);
  const insertOrderItem = db.prepare(`
    INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price, line_total)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const orderIds = [];
  for (let i = 0; i < 15; i++) {
    const custIdx = i % customerIds.length;
    const prodIdx = i % catalogData.length;
    const prod = catalogData[prodIdx];
    const qty = (i % 3) + 1;
    const subtotal = Number((prod[3] * qty).toFixed(2));
    const tax = Number((subtotal * 0.085).toFixed(2));
    const discount = i % 4 === 0 ? 25.00 : 0;
    const total = Number((subtotal + tax - discount).toFixed(2));
    const orderDate = addDaysISO(today, -(28 - i * 2));
    const payStatus = i < 7 ? 'Paid' : (i < 11 ? 'Partially Paid' : 'Pending');
    const ordStatus = orderStatuses[i];
    const ordNum = `ORD-${202600 + i + 1}`;
    const ordRes = insertOrder.run(
      businessId,
      customerIds[custIdx],
      ordNum,
      orderDate,
      subtotal,
      tax,
      discount,
      total,
      payStatus,
      ordStatus,
      `Demo order #${i + 1} for ${customerData[custIdx][1]}`
    );
    const ordId = ordRes.lastInsertRowid;
    orderIds.push({ id: ordId, customerId: customerIds[custIdx], total, subtotal, tax, discount, orderDate, payStatus, ordNum, prodName: prod[0], qty, unitPrice: prod[3] });
    insertOrderItem.run(ordId, productIds[prodIdx], prod[0], qty, prod[3], subtotal);
  }

  // 10 Invoices
  const insertInvoice = db.prepare(`
    INSERT INTO invoices (business_id, customer_id, order_id, invoice_number, issue_date, due_date, items_json, subtotal, tax_amount, discount_amount, total_amount, amount_paid, balance, status, notes, is_demo)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);
  const invoiceIds = [];
  for (let i = 0; i < 10; i++) {
    const o = orderIds[i];
    const paid = o.payStatus === 'Paid' ? o.total : (o.payStatus === 'Partially Paid' ? Number((o.total * 0.5).toFixed(2)) : 0);
    const bal = Number((o.total - paid).toFixed(2));
    const dueDate = addDaysISO(o.orderDate, 14);
    let invStatus = 'Unpaid';
    if (bal <= 0) invStatus = 'Paid';
    else if (dueDate < today) invStatus = 'Overdue';
    else if (paid > 0) invStatus = 'Partially Paid';

    const itemsJson = JSON.stringify([{ name: o.prodName, quantity: o.qty, unit_price: o.unitPrice, line_total: o.subtotal }]);
    const invRes = insertInvoice.run(
      businessId,
      o.customerId,
      o.id,
      `INV-${1040 + i}`,
      o.orderDate,
      dueDate,
      itemsJson,
      o.subtotal,
      o.tax,
      o.discount,
      o.total,
      paid,
      bal,
      invStatus,
      'Thank you for your business.'
    );
    invoiceIds.push(invRes.lastInsertRowid);
  }

  // 20 Payment Records (Paid, Pending, Partially Paid, Overdue)
  const insertPayment = db.prepare(`
    INSERT INTO payments (business_id, customer_id, order_id, invoice_id, transaction_id, amount, amount_received, balance, payment_date, due_date, payment_method, status, description, is_demo)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);

  const methods = ['Bank Transfer', 'UPI', 'Card Gateway', 'Cash', 'Bank Transfer'];
  const paymentTemplates = [
    // 8 Paid
    { cust: 0, amt: 450, rec: 450, pOff: -25, dOff: -20, desc: 'Monthly Maintenance Retainer' },
    { cust: 1, amt: 1200, rec: 1200, pOff: -22, dOff: -15, desc: 'Full Brand & Design Package' },
    { cust: 2, amt: 399, rec: 399, pOff: -18, dOff: -10, desc: 'Smart POS Terminal Kit' },
    { cust: 3, amt: 250, rec: 250, pOff: -14, dOff: -7, desc: 'Executive Strategy Session' },
    { cust: 4, amt: 620, rec: 620, pOff: -10, dOff: -5, desc: 'Starter Inventory Bundle' },
    { cust: 5, amt: 180, rec: 180, pOff: -6, dOff: -2, desc: 'VIP Studio Session' },
    { cust: 6, amt: 850, rec: 850, pOff: -3, dOff: 0, desc: 'Corporate Hardware Order' },
    { cust: 7, amt: 320, rec: 320, pOff: -1, dOff: 2, desc: 'Consulting & Setup Fee' },
    // 4 Partially Paid
    { cust: 8, amt: 1200, rec: 600, pOff: -5, dOff: 4, desc: 'Brand Package (50% Deposit)' },
    { cust: 9, amt: 900, rec: 400, pOff: -2, dOff: 6, desc: 'Event Production Retainer' },
    { cust: 10, amt: 620, rec: 300, pOff: -4, dOff: 9, desc: 'Inventory Bundle Installment' },
    { cust: 11, amt: 500, rec: 250, pOff: -1, dOff: 12, desc: 'Priority Support Plan' },
    // 4 Pending (upcoming due dates)
    { cust: 0, amt: 450, rec: 0, pOff: null, dOff: 0, desc: 'Due Today: Retainer Renewal' },
    { cust: 2, amt: 298, rec: 0, pOff: null, dOff: 3, desc: 'Thermal Printers x2' },
    { cust: 4, amt: 399, rec: 0, pOff: null, dOff: 7, desc: 'POS Terminal Add-on' },
    { cust: 6, amt: 750, rec: 0, pOff: null, dOff: 14, desc: 'Q4 Advisory Package' },
    // 4 Overdue (past due dates with remaining balance)
    { cust: 1, amt: 540, rec: 0, pOff: null, dOff: -9, desc: 'Overdue Studio Booking Balance' },
    { cust: 3, amt: 360, rec: 100, pOff: -15, dOff: -6, desc: 'Overdue Hardware Invoice' },
    { cust: 5, amt: 450, rec: 0, pOff: null, dOff: -4, desc: 'Overdue Monthly Retainer' },
    { cust: 8, amt: 280, rec: 0, pOff: null, dOff: -2, desc: 'Overdue Strategy Follow-up' }
  ];

  const paymentIds = [];
  paymentTemplates.forEach((pt, idx) => {
    const dueDate = addDaysISO(today, pt.dOff);
    const payDate = pt.pOff !== null ? addDaysISO(today, pt.pOff) : null;
    const { status, balance } = computePaymentStatus(pt.amt, pt.rec, dueDate);
    const txId = `TXN-${88001 + idx}`;
    const ordId = idx < orderIds.length ? orderIds[idx].id : null;
    const invId = idx < invoiceIds.length ? invoiceIds[idx] : null;
    const res = insertPayment.run(
      businessId,
      customerIds[pt.cust],
      ordId,
      invId,
      txId,
      pt.amt,
      pt.rec,
      balance,
      payDate,
      dueDate,
      methods[idx % methods.length],
      status,
      pt.desc
    );
    paymentIds.push({ id: res.lastInsertRowid, customerId: customerIds[pt.cust], dueDate, status, amt: pt.amt, bal: balance });
  });

  // 12 Bookings
  const insertBooking = db.prepare(`
    INSERT INTO bookings (business_id, customer_id, service_id, service_name, staff_id, staff_name, booking_date, start_time, end_time, duration_minutes, status, notes, is_demo)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);
  const bookingSpecs = [
    { cust: 0, srv: 0, staff: [ownerId, 'Aarav Mehta'], dOff: 0, start: '10:00', dur: 60, status: 'Confirmed', notes: 'Q4 growth review' },
    { cust: 1, srv: 3, staff: [staffId, 'Marcus Vance'], dOff: 0, start: '14:00', dur: 90, status: 'Upcoming', notes: 'Studio setup ready' },
    { cust: 2, srv: 2, staff: [managerId, 'Elena Rostova'], dOff: 1, start: '11:00', dur: 45, status: 'Confirmed', notes: 'Monthly check-in' },
    { cust: 3, srv: 1, staff: [ownerId, 'Aarav Mehta'], dOff: 1, start: '15:00', dur: 120, status: 'Requested', notes: 'Awaiting final brief' },
    { cust: 4, srv: 0, staff: [managerId, 'Elena Rostova'], dOff: 2, start: '09:30', dur: 60, status: 'Confirmed', notes: 'Hardware rollout' },
    { cust: 5, srv: 3, staff: [staffId, 'Marcus Vance'], dOff: 3, start: '13:00', dur: 90, status: 'Upcoming', notes: 'VIP session' },
    { cust: 6, srv: 0, staff: [ownerId, 'Aarav Mehta'], dOff: 4, start: '16:00', dur: 60, status: 'Confirmed', notes: 'Executive onboarding' },
    { cust: 7, srv: 2, staff: [staffId, 'Marcus Vance'], dOff: 5, start: '10:30', dur: 45, status: 'Requested', notes: 'New client intake' },
    { cust: 8, srv: 0, staff: [managerId, 'Elena Rostova'], dOff: -2, start: '11:00', dur: 60, status: 'Completed', notes: 'Completed on schedule' },
    { cust: 9, srv: 1, staff: [ownerId, 'Aarav Mehta'], dOff: -4, start: '14:00', dur: 120, status: 'Completed', notes: 'Deliverables approved' },
    { cust: 10, srv: 3, staff: [staffId, 'Marcus Vance'], dOff: -5, start: '12:00', dur: 90, status: 'Cancelled', notes: 'Client requested reschedule' },
    { cust: 11, srv: 2, staff: [managerId, 'Elena Rostova'], dOff: -1, start: '17:00', dur: 45, status: 'No-show', notes: 'Follow-up reminder sent' }
  ];
  bookingSpecs.forEach(b => {
    const srv = catalogData[b.srv];
    const bDate = addDaysISO(today, b.dOff);
    const endTime = addMinutesToTime(b.start, b.dur);
    insertBooking.run(
      businessId,
      customerIds[b.cust],
      productIds[b.srv],
      srv[0],
      b.staff[0],
      b.staff[1],
      bDate,
      b.start,
      endTime,
      b.dur,
      b.status,
      b.notes
    );
  });

  // 8 Reminders
  const insertReminder = db.prepare(`
    INSERT INTO reminders (business_id, customer_id, related_type, related_id, schedule_rule, scheduled_date, channel, message, delivery_status, sent_at, is_demo)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);
  const unpaidPayments = paymentIds.filter(p => p.bal > 0);
  unpaidPayments.slice(0, 8).forEach((p, idx) => {
    const rules = ['3_days_before', '1_day_before', 'on_due_date', 'after_due_date'];
    const rule = p.status === 'Overdue' ? 'after_due_date' : rules[idx % 3];
    const status = idx < 3 ? 'Simulated' : 'Scheduled';
    const sentAt = idx < 3 ? new Date().toISOString() : null;
    insertReminder.run(
      businessId,
      p.customerId,
      'payment',
      p.id,
      rule,
      p.dueDate,
      'in_app_simulation',
      `Friendly reminder: Your balance of $${p.bal.toFixed(2)} is ${p.status === 'Overdue' ? 'overdue' : 'due on ' + p.dueDate}.`,
      status,
      sentAt
    );
  });

  // 10 Notifications
  const insertNotif = db.prepare(`
    INSERT INTO notifications (business_id, user_id, type, title, message, read_status, link, is_demo)
    VALUES (?, NULL, ?, ?, ?, ?, ?, 1)
  `);
  const notifs = [
    ['warning', 'Overdue Payment Alert', 'Sophia Chen has an overdue payment of $540.00.', 0, '/payments.html'],
    ['warning', 'Overdue Payment Alert', 'Olivia Brooks has an overdue balance of $260.00.', 0, '/payments.html'],
    ['info', 'Payment Due Today', 'Liam Carter has a payment of $450.00 due today.', 0, '/payments.html'],
    ['info', 'Upcoming Appointment', 'Liam Carter is booked today at 10:00 for Executive Strategy Session.', 0, '/bookings.html'],
    ['info', 'Upcoming Appointment', 'Sophia Chen is booked today at 14:00 for VIP Studio Session.', 0, '/bookings.html'],
    ['success', 'New Order Created', 'Order ORD-202612 placed by Charlotte Nguyen.', 0, '/orders.html'],
    ['info', 'Order Status Updated', 'Order ORD-202604 has been marked as Shipped.', 1, '/orders.html'],
    ['info', 'Booking Requested', 'Olivia Brooks requested a Full Brand & Design Package slot.', 0, '/bookings.html'],
    ['warning', 'Cancelled Booking', 'James Anderson cancelled his VIP Studio Session.', 1, '/bookings.html'],
    ['success', 'Demo Environment Ready', 'Sample data loaded: 12 customers, 20 payments, 15 orders, 12 bookings.', 1, '/dashboard.html']
  ];
  notifs.forEach(n => insertNotif.run(businessId, ...n));

  return businessId;
}

module.exports = { ensureDemoBusinessSeeded };
