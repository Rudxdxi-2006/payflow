let allPayments = [];

document.addEventListener('DOMContentLoaded', async () => {
  await window.PAYFLOW.initAppShell('Payments', 'payments');
  await loadCustomersForSelect();
  await loadPayments();

  document.getElementById('new-payment-btn').addEventListener('click', () => {
    document.getElementById('pay-due').value = new Date().toISOString().slice(0, 10);
    window.PAYFLOW.openModal('payment-modal');
  });

  document.getElementById('pay-search').addEventListener('input', loadPayments);
  document.getElementById('pay-status-filter').addEventListener('change', loadPayments);

  document.getElementById('payment-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await window.PAYFLOW.api('/api/payments', {
        method: 'POST',
        body: {
          customer_id: document.getElementById('pay-customer').value,
          amount: document.getElementById('pay-amount').value,
          amount_received: document.getElementById('pay-received').value,
          due_date: document.getElementById('pay-due').value,
          payment_method: document.getElementById('pay-method').value,
          description: document.getElementById('pay-desc').value
        }
      });
      window.PAYFLOW.closeModal('payment-modal');
      document.getElementById('payment-form').reset();
      window.PAYFLOW.toast('Payment record added.', 'success');
      await loadPayments();
    } catch (err) {
      window.PAYFLOW.toast(err.message, 'error');
    }
  });

  document.getElementById('record-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('rec-id').value;
    try {
      await window.PAYFLOW.api(`/api/payments/${id}/record`, {
        method: 'POST',
        body: {
          received_amount: document.getElementById('rec-amount').value,
          payment_method: document.getElementById('rec-method').value
        }
      });
      window.PAYFLOW.closeModal('record-modal');
      window.PAYFLOW.toast('Payment recorded successfully.', 'success');
      await loadPayments();
    } catch (err) {
      window.PAYFLOW.toast(err.message, 'error');
    }
  });
});

async function loadCustomersForSelect() {
  const data = await window.PAYFLOW.api('/api/customers');
  const sel = document.getElementById('pay-customer');
  sel.innerHTML = data.customers.map(c => `<option value="${c.id}">${window.PAYFLOW.escapeHtml(c.name)} (${window.PAYFLOW.escapeHtml(c.customer_code)})</option>`).join('');
}

async function loadPayments() {
  const search = document.getElementById('pay-search').value;
  const status = document.getElementById('pay-status-filter').value;
  const params = new URLSearchParams({ search, status });
  const data = await window.PAYFLOW.api(`/api/payments?${params.toString()}`);
  allPayments = data.payments;

  document.getElementById('sum-billed').textContent = window.PAYFLOW.fmtMoney(data.summary.total_billed);
  document.getElementById('sum-received').textContent = window.PAYFLOW.fmtMoney(data.summary.total_received);
  document.getElementById('sum-pending').textContent = window.PAYFLOW.fmtMoney(data.summary.total_pending);
  document.getElementById('sum-overdue').textContent = window.PAYFLOW.fmtMoney(data.summary.total_overdue);

  const wrap = document.getElementById('payments-table');
  if (!allPayments.length) {
    wrap.innerHTML = '<div class="empty-state">No payment records match your filter.</div>';
    return;
  }

  wrap.innerHTML = `
    <table>
      <thead>
        <tr>
          <th>TXN ID</th><th>Customer</th><th>Amount</th><th>Received</th><th>Balance</th>
          <th>Due Date</th><th>Method</th><th>Status</th><th>Actions</th>
        </tr>
      </thead>
      <tbody>
        ${allPayments.map(p => `
          <tr>
            <td><strong>${window.PAYFLOW.escapeHtml(p.transaction_id)}</strong><br><small style="color:var(--text-muted)">${window.PAYFLOW.escapeHtml(p.description || '')}</small></td>
            <td>${window.PAYFLOW.escapeHtml(p.customer_name)}</td>
            <td>${window.PAYFLOW.fmtMoney(p.amount)}</td>
            <td style="color:var(--success);">${window.PAYFLOW.fmtMoney(p.amount_received)}</td>
            <td style="color:${p.balance > 0 ? 'var(--warning)' : 'var(--text-muted)'};font-weight:600;">${window.PAYFLOW.fmtMoney(p.balance)}</td>
            <td>${window.PAYFLOW.escapeHtml(p.due_date)}</td>
            <td>${window.PAYFLOW.escapeHtml(p.payment_method)}</td>
            <td>${window.PAYFLOW.statusBadge(p.status)}</td>
            <td style="white-space:nowrap;">
              ${p.balance > 0 ? `<button class="btn btn-primary btn-sm" onclick="openRecordModal(${p.id})">Record Pay</button>` : ''}
              <button class="btn btn-danger btn-sm" onclick="deletePayment(${p.id})">Delete</button>
            </td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

window.openRecordModal = function(id) {
  const p = allPayments.find(x => x.id === id);
  if (!p) return;
  document.getElementById('rec-id').value = p.id;
  document.getElementById('rec-info').textContent = `${p.transaction_id} — ${p.customer_name} | Remaining Balance: ${window.PAYFLOW.fmtMoney(p.balance)}`;
  document.getElementById('rec-amount').value = p.balance;
  document.getElementById('rec-amount').max = p.balance;
  window.PAYFLOW.openModal('record-modal');
};

window.deletePayment = async function(id) {
  if (!confirm('Delete this payment record?')) return;
  try {
    await window.PAYFLOW.api(`/api/payments/${id}`, { method: 'DELETE' });
    window.PAYFLOW.toast('Payment deleted.', 'success');
    await loadPayments();
  } catch (err) {
    window.PAYFLOW.toast(err.message, 'error');
  }
};
