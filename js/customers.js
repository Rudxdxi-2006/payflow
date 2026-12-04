let allCustomers = [];

document.addEventListener('DOMContentLoaded', async () => {
  await window.PAYFLOW.initAppShell('Customers', 'customers');
  await loadCustomers();

  document.getElementById('cust-search').addEventListener('input', loadCustomers);

  document.getElementById('new-customer-btn').addEventListener('click', () => {
    document.getElementById('cust-id').value = '';
    document.getElementById('cust-modal-title').textContent = 'Add Customer';
    document.getElementById('customer-form').reset();
    window.PAYFLOW.openModal('customer-modal');
  });

  document.getElementById('customer-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('cust-id').value;
    const payload = {
      name: document.getElementById('cust-name').value,
      email: document.getElementById('cust-email').value,
      phone: document.getElementById('cust-phone').value,
      address: document.getElementById('cust-address').value,
      notes: document.getElementById('cust-notes').value
    };
    try {
      await window.PAYFLOW.api(id ? `/api/customers/${id}` : '/api/customers', {
        method: id ? 'PUT' : 'POST',
        body: payload
      });
      window.PAYFLOW.closeModal('customer-modal');
      window.PAYFLOW.toast(id ? 'Customer updated.' : 'Customer added.', 'success');
      await loadCustomers();
    } catch (err) {
      window.PAYFLOW.toast(err.message, 'error');
    }
  });
});

async function loadCustomers() {
  const search = document.getElementById('cust-search').value;
  const data = await window.PAYFLOW.api(`/api/customers?search=${encodeURIComponent(search)}`);
  allCustomers = data.customers;

  const wrap = document.getElementById('customers-table');
  if (!allCustomers.length) {
    wrap.innerHTML = '<div class="empty-state">No customers found.</div>';
    return;
  }

  wrap.innerHTML = `
    <table>
      <thead>
        <tr>
          <th>ID</th><th>Name</th><th>Contact</th><th>Total Purchases</th><th>Total Paid</th><th>Outstanding</th><th>Actions</th>
        </tr>
      </thead>
      <tbody>
        ${allCustomers.map(c => `
          <tr>
            <td><strong>${window.PAYFLOW.escapeHtml(c.customer_code)}</strong></td>
            <td><strong>${window.PAYFLOW.escapeHtml(c.name)}</strong></td>
            <td>${window.PAYFLOW.escapeHtml(c.email || '')}<br><small style="color:var(--text-muted)">${window.PAYFLOW.escapeHtml(c.phone || '')}</small></td>
            <td>${window.PAYFLOW.fmtMoney(c.total_purchases)}</td>
            <td style="color:var(--success);">${window.PAYFLOW.fmtMoney(c.total_payments)}</td>
            <td style="color:${c.outstanding_balance > 0 ? 'var(--warning)' : 'var(--text-muted)'};font-weight:600;">${window.PAYFLOW.fmtMoney(c.outstanding_balance)}</td>
            <td style="white-space:nowrap;">
              <button class="btn btn-primary btn-sm" onclick="viewProfile(${c.id})">Profile</button>
              <button class="btn btn-secondary btn-sm" onclick="editCustomer(${c.id})">Edit</button>
              <button class="btn btn-danger btn-sm" onclick="deleteCustomer(${c.id})">Delete</button>
            </td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

window.editCustomer = function(id) {
  const c = allCustomers.find(x => x.id === id);
  if (!c) return;
  document.getElementById('cust-id').value = c.id;
  document.getElementById('cust-modal-title').textContent = 'Edit Customer';
  document.getElementById('cust-name').value = c.name;
  document.getElementById('cust-email').value = c.email || '';
  document.getElementById('cust-phone').value = c.phone || '';
  document.getElementById('cust-address').value = c.address || '';
  document.getElementById('cust-notes').value = c.notes || '';
  window.PAYFLOW.openModal('customer-modal');
};

window.viewProfile = async function(id) {
  const data = await window.PAYFLOW.api(`/api/customers/${id}`);
  const c = data.customer;
  document.getElementById('prof-name').textContent = `${c.name} (${c.customer_code})`;
  document.getElementById('profile-body').innerHTML = `
    <div class="stats-grid" style="grid-template-columns:repeat(3,1fr);margin-bottom:16px;">
      <div class="stat-card glass"><div class="stat-label">Purchases</div><div class="stat-value" style="font-size:1.25rem;">${window.PAYFLOW.fmtMoney(c.total_purchases)}</div></div>
      <div class="stat-card glass"><div class="stat-label">Paid</div><div class="stat-value" style="font-size:1.25rem;color:var(--success);">${window.PAYFLOW.fmtMoney(c.total_payments)}</div></div>
      <div class="stat-card glass"><div class="stat-label">Outstanding</div><div class="stat-value" style="font-size:1.25rem;color:var(--warning);">${window.PAYFLOW.fmtMoney(c.outstanding_balance)}</div></div>
    </div>
    <p style="font-size:0.86rem;color:var(--text-secondary);margin-bottom:14px;">
      Email: ${window.PAYFLOW.escapeHtml(c.email || '-')} • Phone: ${window.PAYFLOW.escapeHtml(c.phone || '-')} • Address: ${window.PAYFLOW.escapeHtml(c.address || '-')}
    </p>
    <h4 style="margin-bottom:8px;">Payment History (${data.payments.length})</h4>
    <div class="table-wrap" style="margin-bottom:16px;">
      <table>
        <thead><tr><th>TXN</th><th>Amount</th><th>Balance</th><th>Due</th><th>Status</th></tr></thead>
        <tbody>
          ${data.payments.length ? data.payments.map(p => `<tr><td>${p.transaction_id}</td><td>${window.PAYFLOW.fmtMoney(p.amount)}</td><td>${window.PAYFLOW.fmtMoney(p.balance)}</td><td>${p.due_date}</td><td>${window.PAYFLOW.statusBadge(p.status)}</td></tr>`).join('') : '<tr><td colspan="5">No payments</td></tr>'}
        </tbody>
      </table>
    </div>
    <h4 style="margin-bottom:8px;">Orders (${data.orders.length}) & Bookings (${data.bookings.length})</h4>
    <p style="font-size:0.84rem;color:var(--text-secondary);">
      Orders: ${data.orders.map(o => `${o.order_number} (${o.order_status})`).join(', ') || 'None'}<br>
      Bookings: ${data.bookings.map(b => `${b.booking_date} ${b.service_name} (${b.status})`).join(', ') || 'None'}
    </p>
  `;
  window.PAYFLOW.openModal('profile-modal');
};

window.deleteCustomer = async function(id) {
  if (!confirm('Delete this customer and all their related records?')) return;
  await window.PAYFLOW.api(`/api/customers/${id}`, { method: 'DELETE' });
  window.PAYFLOW.toast('Customer deleted.', 'success');
  await loadCustomers();
};
