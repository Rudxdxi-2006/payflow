require('dotenv').config();
const path = require('path');
const express = require('express');
const session = require('express-session');
const { initDb } = require('./database');
const { ensureDemoBusinessSeeded } = require('./services/seedService');

const authRoutes = require('./routes/auth');
const dashboardRoutes = require('./routes/dashboard');
const customerRoutes = require('./routes/customers');
const paymentRoutes = require('./routes/payments');
const reminderRoutes = require('./routes/reminders');
const orderRoutes = require('./routes/orders');
const bookingRoutes = require('./routes/bookings');
const invoiceRoutes = require('./routes/invoices');
const analyticsRoutes = require('./routes/analytics');
const notificationRoutes = require('./routes/notifications');
const adminRoutes = require('./routes/admin');
const aiRoutes = require('./routes/ai');

const app = express();
const PORT = process.env.PORT || 3000;
app.set('trust proxy', 1);

let readyPromise = null;
function ensureReady() {
  if (!readyPromise) {
    readyPromise = initDb()
      .then(() => ensureDemoBusinessSeeded())
      .catch(err => {
        readyPromise = null;
        throw err;
      });
  }
  return readyPromise;
}

app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));

app.use(session({
  secret: process.env.SESSION_SECRET || 'payflow-dev-secret-change-in-prod',
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 7 * 24 * 60 * 60 * 1000
  }
}));

// Health check
app.get('/api/health', async (req, res) => {
  try {
    await ensureReady();
    res.json({ status: 'ok', service: 'PAYFLOW', db: 'ready', timestamp: new Date().toISOString() });
  } catch (err) {
    res.status(500).json({ status: 'error', service: 'PAYFLOW', dbError: err.message });
  }
});

// Serve static frontend files immediately without blocking on DB init
const rootDir = path.join(__dirname, '..');
app.use('/css', express.static(path.join(rootDir, 'css')));
app.use('/js', express.static(path.join(rootDir, 'js')));
app.use('/assets', express.static(path.join(rootDir, 'assets')));

const htmlPages = [
  'index.html', 'login.html', 'register.html', 'dashboard.html',
  'payments.html', 'reminders.html', 'orders.html', 'bookings.html',
  'customers.html', 'invoices.html', 'analytics.html', 'settings.html'
];

app.get('/', (req, res) => {
  res.sendFile(path.join(rootDir, 'index.html'));
});

htmlPages.forEach(page => {
  app.get(`/${page}`, (req, res) => {
    res.sendFile(path.join(rootDir, page));
  });
});

// Initialize DB & demo seed for API routes
app.use('/api', async (req, res, next) => {
  try {
    await ensureReady();
    next();
  } catch (err) {
    next(err);
  }
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/reminders', reminderRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/bookings', bookingRoutes);
app.use('/api/invoices', invoiceRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/ai', aiRoutes);

// 404 handler for API
app.use('/api/*', (req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error.', detail: err.message });
});

if (require.main === module) {
  ensureReady().then(() => {
    app.listen(PORT, () => {
      console.log(`PAYFLOW server running at http://localhost:${PORT}`);
    });
  });
}

module.exports = app;
