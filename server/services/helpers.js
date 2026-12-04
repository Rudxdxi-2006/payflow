function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function addDaysISO(baseDateStr, days) {
  const d = new Date(baseDateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function computePaymentStatus(amount, amountReceived, dueDate) {
  const total = Number(amount) || 0;
  const received = Number(amountReceived) || 0;
  const balance = Math.max(0, Number((total - received).toFixed(2)));
  if (balance <= 0.009 && total > 0) {
    return { status: 'Paid', balance: 0 };
  }
  const today = todayISO();
  if (dueDate && dueDate < today) {
    return { status: 'Overdue', balance };
  }
  if (received > 0) {
    return { status: 'Partially Paid', balance };
  }
  return { status: 'Pending', balance };
}

function getIntegrationStatus() {
  return {
    paymentGateway: Boolean(process.env.STRIPE_SECRET_KEY || (process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET)),
    email: Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS),
    sms: Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_PHONE_NUMBER),
    whatsapp: Boolean(process.env.WHATSAPP_BUSINESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID),
    aiExternal: Boolean(process.env.OPENAI_API_KEY || process.env.GEMINI_API_KEY)
  };
}

function escapeCsv(val) {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (/[",\n\r]/.test(str)) {
    return '"' + str.replace(/"/g, '""') + '"';
  }
  return str;
}

function toCsv(headers, rows) {
  const head = headers.map(escapeCsv).join(',');
  const body = rows.map(r => r.map(escapeCsv).join(',')).join('\n');
  return head + '\n' + body;
}

function generateCode(prefix) {
  const rand = Math.floor(1000 + Math.random() * 9000);
  const ts = Date.now().toString().slice(-4);
  return `${prefix}-${ts}${rand}`;
}

function addMinutesToTime(timeStr, minutes) {
  const [h, m] = timeStr.split(':').map(Number);
  const total = h * 60 + m + Number(minutes);
  const nh = Math.floor(total / 60) % 24;
  const nm = total % 60;
  return `${String(nh).padStart(2, '0')}:${String(nm).padStart(2, '0')}`;
}

module.exports = {
  todayISO,
  addDaysISO,
  computePaymentStatus,
  getIntegrationStatus,
  toCsv,
  generateCode,
  addMinutesToTime
};
