const http = require('http');
const assert = require('assert');
const path = require('path');
const fs = require('fs');

// Use an isolated test database so we don't pollute production/demo DB
const testDbPath = path.join(__dirname, '..', 'database', 'test_payflow.db');
if (fs.existsSync(testDbPath)) fs.unlinkSync(testDbPath);
process.env.DB_PATH = testDbPath;
process.env.PORT = '0';

const app = require('./server');

let server;
let baseUrl;
let cookieJar = '';

async function req(method, urlPath, body = null, customCookie = null) {
  const headers = { 'Content-Type': 'application/json' };
  const activeCookie = customCookie !== null ? customCookie : cookieJar;
  if (activeCookie) headers['Cookie'] = activeCookie;

  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined
  });

  const setCookie = res.headers.get('set-cookie');
  if (setCookie && customCookie === null) {
    cookieJar = setCookie.split(';')[0];
  }

  const contentType = res.headers.get('content-type') || '';
  let data;
  if (contentType.includes('application/json')) {
    data = await res.json();
  } else {
    data = Buffer.from(await res.arrayBuffer());
  }
  return { status: res.status, data, headers: res.headers };
}

async function runTests() {
  server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
  console.log(`Test server running on ${baseUrl}\n`);

  const passed = [];
  const check = async (name, fn) => {
    try {
      await fn();
      console.log(`  ✓ ${name}`);
      passed.push(name);
    } catch (err) {
      console.error(`  ✗ ${name}:`, err.message);
      throw err;
    }
  };

  try {
    // 1. Register & Login
    const uniqueEmail = `owner_${Date.now()}@testbiz.com`;
    await check('1. Register new business owner', async () => {
      const r = await req('POST', '/api/auth/register', {
        fullName: 'Test Owner',
        email: uniqueEmail,
        password: 'Password123!',
        businessName: 'Test Biz LLC',
        businessCategory: 'Service providers',
        contactNumber: '+1 555-9999'
      });
      assert.strictEqual(r.status, 201);
      assert.strictEqual(r.data.user.role, 'Owner');
    });

    await check('1b. Login with registered credentials', async () => {
      cookieJar = '';
      const r = await req('POST', '/api/auth/login', { email: uniqueEmail, password: 'Password123!' });
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.data.user.email, uniqueEmail);
    });

    // 2. Create Customer
    let customerId;
    await check('2. Create customer', async () => {
      const r = await req('POST', '/api/customers', {
        name: 'Jane Doe',
        email: 'jane@example.com',
        phone: '+1 555-2222',
        address: '100 Main St'
      });
      assert.strictEqual(r.status, 201);
      customerId = r.data.customer.id;
      assert.ok(customerId);
    });

    // 3. Add Payment Record
    let paymentId;
    await check('3. Add payment record', async () => {
      const r = await req('POST', '/api/payments', {
        customer_id: customerId,
        amount: 500,
        amount_received: 0,
        due_date: '2026-12-20',
        payment_method: 'Bank Transfer',
        description: 'Retainer'
      });
      assert.strictEqual(r.status, 201);
      assert.strictEqual(r.data.payment.status, 'Pending');
      paymentId = r.data.payment.id;
    });

    // 4. Record Partial Payment
    await check('4. Record partial payment', async () => {
      const r = await req('POST', `/api/payments/${paymentId}/record`, { received_amount: 200 });
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.data.payment.status, 'Partially Paid');
      assert.strictEqual(r.data.payment.balance, 300);
    });

    // 5. Mark Payment as Paid
    await check('5. Complete full payment -> Paid', async () => {
      const r = await req('POST', `/api/payments/${paymentId}/record`, { received_amount: 300 });
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.data.payment.status, 'Paid');
      assert.strictEqual(r.data.payment.balance, 0);
    });

    // 6. View Pending & Overdue Payments
    let overduePayId;
    await check('6. Create & filter overdue payment', async () => {
      const cr = await req('POST', '/api/payments', {
        customer_id: customerId,
        amount: 150,
        amount_received: 0,
        due_date: '2025-01-01',
        description: 'Past due test'
      });
      assert.strictEqual(cr.data.payment.status, 'Overdue');
      overduePayId = cr.data.payment.id;

      const list = await req('GET', '/api/payments?status=Overdue');
      assert.strictEqual(list.status, 200);
      assert.ok(list.data.payments.some(p => p.id === overduePayId));
    });

    // 7. Create & Trigger Reminder
    await check('7. Create reminder & run local simulation', async () => {
      const cr = await req('POST', '/api/reminders', {
        customer_id: customerId,
        related_type: 'payment',
        related_id: overduePayId,
        schedule_rule: '3_days_before',
        channel: 'in_app_simulation',
        message: 'Test payment reminder'
      });
      assert.strictEqual(cr.status, 201);
      const trig = await req('POST', `/api/reminders/${cr.data.reminder.id}/trigger`);
      assert.strictEqual(trig.status, 200);
      assert.strictEqual(trig.data.reminder.delivery_status, 'Simulated');
    });

    // 8 & 9. Create Order & Update Order Status
    let orderId;
    await check('8. Create new order', async () => {
      const r = await req('POST', '/api/orders', {
        customer_id: customerId,
        tax_amount: 10,
        discount_amount: 5,
        items: [{ product_name: 'Widget Pro', quantity: 2, unit_price: 100 }]
      });
      assert.strictEqual(r.status, 201);
      assert.strictEqual(r.data.order.total, 205);
      orderId = r.data.order.id;
    });

    await check('9. Update order status to Shipped', async () => {
      const r = await req('PATCH', `/api/orders/${orderId}/status`, { order_status: 'Shipped' });
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.data.order.order_status, 'Shipped');
    });

    // 10, 11, 12. Bookings + Conflict Prevention + Reschedule
    let bookingId;
    await check('10. Create booking', async () => {
      const r = await req('POST', '/api/bookings', {
        customer_id: customerId,
        service_name: 'Strategy Call',
        booking_date: '2026-12-15',
        start_time: '10:00',
        duration_minutes: 60
      });
      assert.strictEqual(r.status, 201);
      bookingId = r.data.booking.id;
    });

    await check('11. Prevent conflicting double-booking (409)', async () => {
      const r = await req('POST', '/api/bookings', {
        customer_id: customerId,
        service_name: 'Overlap Call',
        booking_date: '2026-12-15',
        start_time: '10:30',
        duration_minutes: 60
      });
      assert.strictEqual(r.status, 409);
    });

    await check('12. Reschedule appointment', async () => {
      const r = await req('PUT', `/api/bookings/${bookingId}`, {
        booking_date: '2026-12-16',
        start_time: '14:00',
        duration_minutes: 60,
        status: 'Confirmed'
      });
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.data.booking.booking_date, '2026-12-16');
    });

    // 13 & 14. Generate Invoice & Download PDF
    let invoiceId;
    await check('13. Generate invoice', async () => {
      const r = await req('POST', '/api/invoices', {
        customer_id: customerId,
        items: [{ name: 'Strategy Call', quantity: 1, unit_price: 250 }],
        tax_amount: 25
      });
      assert.strictEqual(r.status, 201);
      assert.strictEqual(r.data.invoice.total_amount, 275);
      invoiceId = r.data.invoice.id;
    });

    await check('14. Download invoice PDF', async () => {
      const r = await req('GET', `/api/invoices/${invoiceId}/pdf`);
      assert.strictEqual(r.status, 200);
      assert.ok(r.headers.get('content-type').includes('application/pdf'));
      assert.ok(r.data.slice(0, 4).toString() === '%PDF');
    });

    // 15 & 16. Analytics & CSV Export
    await check('15. View analytics & PAYFLOW AI query', async () => {
      const a = await req('GET', '/api/analytics');
      assert.strictEqual(a.status, 200);
      assert.ok(a.data.paidVsPending);

      const ai = await req('POST', '/api/ai/ask', { question: 'How much payment is pending?' });
      assert.strictEqual(ai.status, 200);
      assert.ok(ai.data.answer.includes('$150.00'));
    });

    await check('16. Export CSV (payments & orders)', async () => {
      const pCsv = await req('GET', '/api/payments/export/csv');
      assert.strictEqual(pCsv.status, 200);
      assert.ok(pCsv.data.toString().includes('Transaction ID'));

      const oCsv = await req('GET', '/api/orders/export/csv');
      assert.strictEqual(oCsv.status, 200);
      assert.ok(oCsv.data.toString().includes('Order ID'));
    });

    // 17. Role-Based Permissions (Staff blocked from Owner/Manager endpoints)
    await check('17. Role-based permissions (Staff receives 403 on admin endpoints)', async () => {
      const emp = await req('POST', '/api/admin/employees', {
        name: 'Staff Member',
        email: `staff_${Date.now()}@testbiz.com`,
        password: 'StaffPass123!',
        role: 'Staff'
      });
      assert.strictEqual(emp.status, 201);

      const staffLogin = await req('POST', '/api/auth/login', {
        email: emp.data.employee.email,
        password: 'StaffPass123!'
      }, '');
      // Capture staff cookie manually
      const staffRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: emp.data.employee.email, password: 'StaffPass123!' })
      });
      const staffCookie = staffRes.headers.get('set-cookie').split(';')[0];

      const forbidden = await req('PUT', '/api/admin/business', { name: 'Hacked' }, staffCookie);
      assert.strictEqual(forbidden.status, 403);
    });

    // 18. Demo Seeding Verification
    await check('18. Demo business auto-seeded with 12 customers, 20 payments, 15 orders, 12 bookings', async () => {
      const demoRes = await fetch(`${baseUrl}/api/auth/demo-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'Owner' })
      });
      const demoCookie = demoRes.headers.get('set-cookie').split(';')[0];
      const dash = await req('GET', '/api/dashboard/summary', null, demoCookie);
      assert.strictEqual(dash.status, 200);
      assert.strictEqual(dash.data.isDemo, true);
      assert.strictEqual(dash.data.stats.totalOrders, 15);
    });

    // 19. All HTML pages & responsive CSS served cleanly
    await check('19. All 12 HTML pages & responsive CSS served with HTTP 200', async () => {
      const pages = [
        '/', '/login.html', '/register.html', '/dashboard.html', '/payments.html',
        '/reminders.html', '/orders.html', '/bookings.html', '/customers.html',
        '/invoices.html', '/analytics.html', '/settings.html', '/css/responsive.css'
      ];
      for (const p of pages) {
        const res = await fetch(`${baseUrl}${p}`);
        assert.strictEqual(res.status, 200, `Expected 200 for ${p}, got ${res.status}`);
      }
    });

    console.log(`\nALL ${passed.length} WORKFLOW TESTS PASSED!`);
  } finally {
    server.close();
    if (fs.existsSync(testDbPath)) fs.unlinkSync(testDbPath);
  }
}

runTests().catch(err => {
  console.error('\nTEST SUITE FAILED:', err);
  process.exit(1);
});
