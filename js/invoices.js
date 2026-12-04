let allInvoices = [];

document.addEventListener('DOMContentLoaded', async () => {
  await window.PAYFLOW.initAppShell('Invoices & Receipts', 'invoices');
  await loadInvoiceCustomers();
  await loadInvoices();

  document.getElementById('new-invoice-btn').addEventListener('click', () => {
    const d = new Date();
    d.setDate(d.getDate() + 14);
    document.getElementById('inv-due').value = d.toISOString().slice(0, 10);
    window.PAYFLOW.openModal('invoice-modal');
  });

  document.getElementById('prev-print-btn').addEventListener('click', () => {
    const content = document.getElementById('prev-body').innerHTML;
    const win = window.open('', '_blank', 'width=820,height=900');
    win.document.write(`<html><head><title>Invoice Print</title><style>body{font-family:sans-serif;padding:30px;color:#111827;}table{width:100%;border-collapse:collapse;}th,td{padding:8px;border-bottom:1px solid #e5e7eb;text-align:left;}</style></head><body>${content}</body></html>`);
    win.document.close();
    win.print();
  });

  document.getElementById('invoice-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await window.PAYFLOW.api('/api/invoices', {
        method: 'POST',
        body: {
          customer_id: document.getElementById('inv-customer').value,
          due_date: document.getElementById('inv-due').value,
          tax_amount: document.getElementById('inv-tax').value,
          discount_amount: document.getElementById('inv-discount').value,
          amount_paid: document.getElementById('inv-paid').value,
          items: [{
            name: document.getElementById('inv-item-name').value,
            quantity: document.getElementById('inv-qty').value,
            unit_price: document.getElementById('inv-price').value
          }]
        }
      });
      window.PAYFLOW.closeModal('invoice-modal');
      document.getElementById('invoice-form').reset();
      window.PAYFLOW.toast('Invoice created.', 'success');
      await loadInvoices();
    } catch (err) {
      window.PAYFLOW.toast(err.message, 'error');
    }
  });
});

async function loadInvoiceCustomers() {
  const data = await window.PAYFLOW.api('/api/customers');
  document.getElementById('inv-customer').innerHTML = data.customers
    .map(c => `<option value="${c.id}">${window.PAYFLOW.escapeHtml(c.name)}</option>`).join('');
}

async function loadInvoices() {
  const data = await window.PAYFLOW.api('/api/invoices');
  allInvoices = data.invoices;

  const wrap = document.getElementById('invoices-table');
  if (!allInvoices.length) {
    wrap.innerHTML = '<div class="empty-state">No invoices generated yet.</div>';
    return;
  }

  wrap.innerHTML = `
    <table>
      <thead>
        <tr>
          <th>Invoice #</th><th>Customer</th><th>Issue Date</th><th>Total</th><th>Paid</th><th>Balance</th><th>Status</th><th>Actions</th>
        </tr>
      </thead>
      <tbody>
        ${allInvoices.map(inv => `
          <tr>
            <td><strong>${window.PAYFLOW.escapeHtml(inv.invoice_number)}</strong></td>
            <td>${window.PAYFLOW.escapeHtml(inv.customer_name)}</td>
            <td>${window.PAYFLOW.escapeHtml(inv.issue_date)}</td>
            <td><strong>${window.PAYFLOW.fmtMoney(inv.total_amount)}</strong></td>
            <td style="color:var(--success);">${window.PAYFLOW.fmtMoney(inv.amount_paid)}</td>
            <td style="color:${inv.balance > 0 ? 'var(--warning)' : 'var(--text-muted)'};">${window.PAYFLOW.fmtMoney(inv.balance)}</td>
            <td>${window.PAYFLOW.statusBadge(inv.status)}</td>
            <td style="white-space:nowrap;">
              <button class="btn btn-secondary btn-sm" onclick="previewInvoice(${inv.id})">Preview</button>
              <a class="btn btn-primary btn-sm" href="/api/invoices/${inv.id}/pdf" target="_blank">Invoice PDF</a>
              <a class="btn btn-secondary btn-sm" href="/api/invoices/${inv.id}/receipt-pdf" target="_blank">Receipt PDF</a>
            </td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

window.previewInvoice = function(id) {
  const inv = allInvoices.find(x => x.id === id);
  if (!inv) return;
  let items = [];
  try { items = JSON.parse(inv.items_json || '[]'); } catch { items = []; }

  document.getElementById('prev-title').textContent = `Invoice ${inv.invoice_number}`;
  document.getElementById('prev-pdf-link').href = `/api/invoices/${inv.id}/pdf`;
  document.getElementById('prev-body').innerHTML = `
    <div style="display:flex;justify-content:space-between;margin-bottom:20px;border-bottom:2px solid #e5e7eb;padding-bottom:14px;">
      <div>
        <h2 style="margin:0;color:#4f46e5;">PAYFLOW</h2>
        <div style="font-size:12px;color:#6b7280;">${window.PAYFLOW.escapeHtml(window.PAYFLOW.business.name)}</div>
      </div>
      <div style="text-align:right;">
        <h3 style="margin:0;">INVOICE #${window.PAYFLOW.escapeHtml(inv.invoice_number)}</h3>
        <div style="font-size:12px;color:#4b5563;">Issue: ${inv.issue_date} | Due: ${inv.due_date || '-'}</div>
      </div>
    </div>
    <div style="margin-bottom:18px;">
      <strong>Bill To:</strong> ${window.PAYFLOW.escapeHtml(inv.customer_name)}<br>
      <small style="color:#4b5563;">${window.PAYFLOW.escapeHtml(inv.customer_email || '')} • ${window.PAYFLOW.escapeHtml(inv.customer_phone || '')}</small>
    </div>
    <table style="width:100%;border-collapse:collapse;margin-bottom:16px;">
      <thead><tr style="background:#f3f4f6;"><th style="padding:8px;text-align:left;color:#111827;">Item</th><th style="padding:8px;text-align:right;color:#111827;">Qty</th><th style="padding:8px;text-align:right;color:#111827;">Price</th><th style="padding:8px;text-align:right;color:#111827;">Total</th></tr></thead>
      <tbody>
        ${items.map(it => `<tr><td style="padding:8px;border-bottom:1px solid #e5e7eb;">${window.PAYFLOW.escapeHtml(it.name)}</td><td style="padding:8px;text-align:right;border-bottom:1px solid #e5e7eb;">${it.quantity}</td><td style="padding:8px;text-align:right;border-bottom:1px solid #e5e7eb;">${window.PAYFLOW.fmtMoney(it.unit_price)}</td><td style="padding:8px;text-align:right;border-bottom:1px solid #e5e7eb;">${window.PAYFLOW.fmtMoney(it.line_total)}</td></tr>`).join('')}
      </tbody>
    </table>
    <div style="text-align:right;font-size:14px;line-height:1.7;">
      <div>Subtotal: ${window.PAYFLOW.fmtMoney(inv.subtotal)}</div>
      <div>Tax: ${window.PAYFLOW.fmtMoney(inv.tax_amount)}</div>
      <div>Discount: -${window.PAYFLOW.fmtMoney(inv.discount_amount)}</div>
      <div style="font-size:16px;font-weight:700;">Total: ${window.PAYFLOW.fmtMoney(inv.total_amount)}</div>
      <div>Paid: ${window.PAYFLOW.fmtMoney(inv.amount_paid)} | <strong>Balance: ${window.PAYFLOW.fmtMoney(inv.balance)}</strong></div>
    </div>
  `;
  window.PAYFLOW.openModal('preview-modal');
};
