const express = require('express');
const PDFDocument = require('pdfkit');
const { getDb, logAudit } = require('../database');
const { requireAuth } = require('../middleware/auth');
const { generateCode, todayISO, addDaysISO } = require('../services/helpers');

const router = express.Router();

router.get('/', requireAuth, async (req, res) => {
  try {
    const db = getDb();
    const invoices = await db.prepare(`
      SELECT i.*, c.name AS customer_name, c.email AS customer_email, c.phone AS customer_phone, c.address AS customer_address
      FROM invoices i
      JOIN customers c ON i.customer_id = c.id
      WHERE i.business_id = ?
      ORDER BY i.id DESC
    `).all(req.business.id);

    res.json({ invoices });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load invoices.' });
  }
});

router.post('/', requireAuth, async (req, res) => {
  try {
    const {
      customer_id,
      order_id = null,
      issue_date,
      due_date,
      items = [],
      tax_amount = 0,
      discount_amount = 0,
      amount_paid = 0,
      notes = 'Thank you for your business.'
    } = req.body;

    if (!customer_id || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Customer and at least one line item are required.' });
    }

    const db = getDb();
    const customer = await db.prepare('SELECT id, name FROM customers WHERE id = ? AND business_id = ?').get(customer_id, req.business.id);
    if (!customer) return res.status(404).json({ error: 'Customer not found.' });

    const subtotal = items.reduce((s, it) => s + (Number(it.quantity) || 1) * (Number(it.unit_price) || 0), 0);
    const tax = Number(tax_amount) || 0;
    const discount = Number(discount_amount) || 0;
    const total = Math.max(0, Number((subtotal + tax - discount).toFixed(2)));
    const paid = Math.min(total, Math.max(0, Number(amount_paid) || 0));
    const balance = Math.max(0, Number((total - paid).toFixed(2)));

    const iDate = issue_date || todayISO();
    const dDate = due_date || addDaysISO(iDate, 14);
    let status = 'Unpaid';
    if (balance <= 0.009) status = 'Paid';
    else if (dDate < todayISO()) status = 'Overdue';
    else if (paid > 0) status = 'Partially Paid';

    const invNum = generateCode('INV');
    const normalizedItems = items.map(it => ({
      name: it.name || it.product_name || 'Item',
      quantity: Number(it.quantity) || 1,
      unit_price: Number(it.unit_price) || 0,
      line_total: Number(((Number(it.quantity) || 1) * (Number(it.unit_price) || 0)).toFixed(2))
    }));

    const result = await db.prepare(`
      INSERT INTO invoices (business_id, customer_id, order_id, invoice_number, issue_date, due_date, items_json, subtotal, tax_amount, discount_amount, total_amount, amount_paid, balance, status, notes, is_demo)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
    `).run(req.business.id, customer.id, order_id, invNum, iDate, dDate, JSON.stringify(normalizedItems), subtotal, tax, discount, total, paid, balance, status, notes);

    const created = await db.prepare('SELECT * FROM invoices WHERE id = ?').get(result.lastInsertRowid);
    await logAudit(req.business.id, req.user.id, req.user.name, 'CREATE', 'invoice', created.id, `Generated invoice ${invNum} ($${total})`);
    res.status(201).json({ invoice: created });
  } catch (err) {
    console.error('Create invoice error:', err);
    res.status(500).json({ error: 'Failed to create invoice.' });
  }
});

async function sendPdf(req, res, isReceipt) {
  try {
    const db = getDb();
    const inv = await db.prepare(`
      SELECT i.*, c.name AS customer_name, c.email AS customer_email, c.phone AS customer_phone, c.address AS customer_address
      FROM invoices i
      JOIN customers c ON i.customer_id = c.id
      WHERE i.id = ? AND i.business_id = ?
    `).get(req.params.id, req.business.id);

    if (!inv) return res.status(404).json({ error: 'Invoice not found.' });

    const doc = new PDFDocument({ margin: 50, size: 'A4' });
    const filename = `${isReceipt ? 'RECEIPT' : 'INVOICE'}-${inv.invoice_number}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    doc.pipe(res);

    doc.fillColor('#111827').fontSize(22).text('PAYFLOW', 50, 45);
    doc.fillColor('#6366f1').fontSize(10).text('Every Payment. Every Order. Every Booking. Under Control.', 50, 72);

    doc.fillColor('#111827').fontSize(18).text(isReceipt ? 'PAYMENT RECEIPT' : 'INVOICE', 380, 45, { align: 'right' });
    doc.fontSize(10).fillColor('#4b5563').text(`# ${inv.invoice_number}`, 380, 68, { align: 'right' });
    doc.text(`Issue Date: ${inv.issue_date}`, 380, 82, { align: 'right' });
    if (inv.due_date) doc.text(`Due Date: ${inv.due_date}`, 380, 96, { align: 'right' });

    doc.moveTo(50, 120).lineTo(545, 120).strokeColor('#e5e7eb').stroke();

    doc.fillColor('#111827').fontSize(11).text('From:', 50, 135);
    doc.fillColor('#374151').fontSize(10)
      .text(req.business.name, 50, 152)
      .text(req.business.category, 50, 166)
      .text(req.business.contact_number || '', 50, 180)
      .text(req.business.address || '', 50, 194, { width: 220 });

    doc.fillColor('#111827').fontSize(11).text('Bill To:', 320, 135);
    doc.fillColor('#374151').fontSize(10)
      .text(inv.customer_name, 320, 152)
      .text(inv.customer_email || '', 320, 166)
      .text(inv.customer_phone || '', 320, 180)
      .text(inv.customer_address || '', 320, 194, { width: 220 });

    let y = 245;
    doc.rect(50, y, 495, 24).fill('#f3f4f6');
    doc.fillColor('#111827').fontSize(10)
      .text('Item / Service', 60, y + 7)
      .text('Qty', 310, y + 7, { width: 50, align: 'right' })
      .text('Price', 380, y + 7, { width: 70, align: 'right' })
      .text('Total', 465, y + 7, { width: 70, align: 'right' });

    y += 32;
    let items = [];
    try { items = JSON.parse(inv.items_json || '[]'); } catch { items = []; }

    items.forEach(item => {
      doc.fillColor('#374151').fontSize(10)
        .text(item.name || 'Item', 60, y, { width: 240 })
        .text(String(item.quantity || 1), 310, y, { width: 50, align: 'right' })
        .text(`$${Number(item.unit_price || 0).toFixed(2)}`, 380, y, { width: 70, align: 'right' })
        .text(`$${Number(item.line_total || 0).toFixed(2)}`, 465, y, { width: 70, align: 'right' });
      y += 22;
    });

    doc.moveTo(50, y + 6).lineTo(545, y + 6).strokeColor('#e5e7eb').stroke();
    y += 20;

    const summaryRows = [
      ['Subtotal', `$${Number(inv.subtotal).toFixed(2)}`],
      ['Tax', `$${Number(inv.tax_amount).toFixed(2)}`],
      ['Discount', `-$${Number(inv.discount_amount).toFixed(2)}`],
      ['Total Amount', `$${Number(inv.total_amount).toFixed(2)}`],
      ['Amount Paid', `$${Number(inv.amount_paid).toFixed(2)}`],
      ['Remaining Balance', `$${Number(inv.balance).toFixed(2)}`]
    ];

    summaryRows.forEach(([label, val], idx) => {
      doc.fillColor(idx >= 3 ? '#111827' : '#4b5563')
        .fontSize(idx === 3 ? 11 : 10)
        .text(label, 340, y, { width: 120, align: 'right' })
        .text(val, 465, y, { width: 70, align: 'right' });
      y += 18;
    });

    y += 15;
    doc.fillColor('#6b7280').fontSize(9).text(`Status: ${inv.status}`, 50, y);
    if (inv.notes) doc.text(`Notes: ${inv.notes}`, 50, y + 14);

    doc.end();
  } catch (err) {
    res.status(500).json({ error: 'Failed to generate PDF.' });
  }
}

router.get('/:id/pdf', requireAuth, (req, res) => sendPdf(req, res, false));
router.get('/:id/receipt-pdf', requireAuth, (req, res) => sendPdf(req, res, true));

router.delete('/:id', requireAuth, async (req, res) => {
  try {
    const db = getDb();
    const resDel = await db.prepare('DELETE FROM invoices WHERE id = ? AND business_id = ?').run(req.params.id, req.business.id);
    if (resDel.changes === 0) return res.status(404).json({ error: 'Invoice not found.' });
    res.json({ message: 'Invoice deleted.' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete invoice.' });
  }
});

module.exports = router;
