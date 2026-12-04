document.addEventListener('DOMContentLoaded', async () => {
  const me = await window.PAYFLOW.initAppShell('Settings & Administration', 'settings');
  const isAdmin = ['Owner', 'Manager'].includes(me.user.role);

  document.getElementById('role-indicator').textContent = `Signed in as ${me.user.role}`;
  document.getElementById('up-name').value = me.user.name || '';
  document.getElementById('up-phone').value = me.user.phone || '';

  if (!isAdmin) {
    document.getElementById('bp-save-btn').disabled = true;
    document.getElementById('bp-save-btn').textContent = 'Owner / Manager Only';
    document.getElementById('add-product-btn').style.display = 'none';
    document.getElementById('add-emp-btn').style.display = 'none';
    document.getElementById('audit-panel').style.display = 'none';
  }

  await loadAdminOverview(isAdmin);

  document.getElementById('user-profile-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await window.PAYFLOW.api('/api/auth/profile', {
        method: 'PUT',
        body: {
          name: document.getElementById('up-name').value,
          phone: document.getElementById('up-phone').value,
          currentPassword: document.getElementById('up-cur-pass').value || undefined,
          newPassword: document.getElementById('up-new-pass').value || undefined
        }
      });
      window.PAYFLOW.toast('Personal profile updated.', 'success');
    } catch (err) {
      window.PAYFLOW.toast(err.message, 'error');
    }
  });

  document.getElementById('biz-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await window.PAYFLOW.api('/api/admin/business', {
        method: 'PUT',
        body: {
          name: document.getElementById('bp-name').value,
          contact_number: document.getElementById('bp-phone').value,
          currency: document.getElementById('bp-currency').value,
          booking_start_hour: document.getElementById('bp-start').value,
          booking_end_hour: document.getElementById('bp-end').value,
          address: document.getElementById('bp-address').value
        }
      });
      window.PAYFLOW.toast('Business settings saved.', 'success');
    } catch (err) {
      window.PAYFLOW.toast(err.message, 'error');
    }
  });

  document.getElementById('add-product-btn').addEventListener('click', () => window.PAYFLOW.openModal('product-modal'));
  document.getElementById('add-emp-btn').addEventListener('click', () => window.PAYFLOW.openModal('emp-modal'));

  document.getElementById('product-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await window.PAYFLOW.api('/api/admin/products', {
        method: 'POST',
        body: {
          name: document.getElementById('prod-name').value,
          type: document.getElementById('prod-type').value,
          price: document.getElementById('prod-price').value,
          duration_minutes: document.getElementById('prod-dur').value,
          sku: document.getElementById('prod-sku').value,
          stock: document.getElementById('prod-stock').value
        }
      });
      window.PAYFLOW.closeModal('product-modal');
      document.getElementById('product-form').reset();
      window.PAYFLOW.toast('Catalog item added.', 'success');
      await loadAdminOverview(isAdmin);
    } catch (err) {
      window.PAYFLOW.toast(err.message, 'error');
    }
  });

  document.getElementById('emp-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await window.PAYFLOW.api('/api/admin/employees', {
        method: 'POST',
        body: {
          name: document.getElementById('emp-name').value,
          email: document.getElementById('emp-email').value,
          password: document.getElementById('emp-pass').value,
          role: document.getElementById('emp-role').value
        }
      });
      window.PAYFLOW.closeModal('emp-modal');
      document.getElementById('emp-form').reset();
      window.PAYFLOW.toast('Employee added.', 'success');
      await loadAdminOverview(isAdmin);
    } catch (err) {
      window.PAYFLOW.toast(err.message, 'error');
    }
  });
});

async function loadAdminOverview(isAdmin) {
  const data = await window.PAYFLOW.api('/api/admin/overview');
  const b = data.business;
  document.getElementById('bp-name').value = b.name || '';
  document.getElementById('bp-cat').value = b.category || '';
  document.getElementById('bp-phone').value = b.contact_number || '';
  document.getElementById('bp-currency').value = b.currency || 'USD';
  document.getElementById('bp-start').value = b.booking_start_hour || '09:00';
  document.getElementById('bp-end').value = b.booking_end_hour || '19:00';
  document.getElementById('bp-address').value = b.address || '';

  const prodWrap = document.getElementById('products-table');
  prodWrap.innerHTML = `
    <table>
      <thead><tr><th>Name</th><th>Type</th><th>SKU</th><th>Price</th><th>Duration/Stock</th>${isAdmin ? '<th>Action</th>' : ''}</tr></thead>
      <tbody>
        ${data.products.map(p => `
          <tr>
            <td><strong>${window.PAYFLOW.escapeHtml(p.name)}</strong></td>
            <td><span class="badge ${p.type === 'service' ? 'badge-purple' : 'badge-info'}">${p.type}</span></td>
            <td>${window.PAYFLOW.escapeHtml(p.sku || '-')}</td>
            <td>${window.PAYFLOW.fmtMoney(p.price)}</td>
            <td>${p.type === 'service' ? `${p.duration_minutes} mins` : `${p.stock} in stock`}</td>
            ${isAdmin ? `<td><button class="btn btn-danger btn-sm" onclick="deleteProduct(${p.id})">Delete</button></td>` : ''}
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;

  const staffWrap = document.getElementById('staff-table');
  staffWrap.innerHTML = `
    <table>
      <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th></tr></thead>
      <tbody>
        ${data.staff.map(s => `
          <tr>
            <td><strong>${window.PAYFLOW.escapeHtml(s.name)}</strong></td>
            <td>${window.PAYFLOW.escapeHtml(s.email)}</td>
            <td><span class="badge badge-purple">${s.role}</span></td>
            <td>${window.PAYFLOW.statusBadge(s.status === 'active' ? 'Paid' : 'Cancelled')}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;

  if (isAdmin) {
    const auditWrap = document.getElementById('audit-table');
    auditWrap.innerHTML = `
      <table>
        <thead><tr><th>Time</th><th>User</th><th>Action</th><th>Entity</th><th>Details</th></tr></thead>
        <tbody>
          ${data.auditLogs.length ? data.auditLogs.map(l => `
            <tr>
              <td><small style="color:var(--text-muted);">${window.PAYFLOW.escapeHtml(l.created_at)}</small></td>
              <td>${window.PAYFLOW.escapeHtml(l.user_name || 'System')}</td>
              <td><span class="badge badge-info">${window.PAYFLOW.escapeHtml(l.action)}</span></td>
              <td>${window.PAYFLOW.escapeHtml(l.entity_type)}</td>
              <td>${window.PAYFLOW.escapeHtml(l.details)}</td>
            </tr>
          `).join('') : '<tr><td colspan="5">No audit entries yet.</td></tr>'}
        </tbody>
      </table>
    `;
  }
}

window.deleteProduct = async function(id) {
  if (!confirm('Delete this catalog item?')) return;
  await window.PAYFLOW.api(`/api/admin/products/${id}`, { method: 'DELETE' });
  await loadAdminOverview(true);
};
