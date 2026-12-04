let revenueChartInstance = null;

document.addEventListener('DOMContentLoaded', async () => {
  await window.PAYFLOW.initAppShell('Dashboard', 'dashboard');

  const rangeSelect = document.getElementById('date-range-select');
  const startInput = document.getElementById('custom-start');
  const endInput = document.getElementById('custom-end');
  const applyBtn = document.getElementById('apply-range-btn');

  rangeSelect.addEventListener('change', () => {
    const isCustom = rangeSelect.value === 'custom';
    startInput.style.display = isCustom ? 'inline-block' : 'none';
    endInput.style.display = isCustom ? 'inline-block' : 'none';
    applyBtn.style.display = isCustom ? 'inline-flex' : 'none';
    if (!isCustom) loadDashboard();
  });

  applyBtn.addEventListener('click', loadDashboard);
  await loadDashboard();
});

async function loadDashboard() {
  const range = document.getElementById('date-range-select').value;
  const start = document.getElementById('custom-start').value;
  const end = document.getElementById('custom-end').value;

  const params = new URLSearchParams({ range });
  if (range === 'custom' && start && end) {
    params.set('start', start);
    params.set('end', end);
  }

  try {
    const data = await window.PAYFLOW.api(`/api/dashboard/summary?${params.toString()}`);

    if (data.isDemo) {
      document.getElementById('demo-banner').style.display = 'flex';
    }

    document.getElementById('stat-revenue').textContent = window.PAYFLOW.fmtMoney(data.stats.totalRevenue);
    document.getElementById('stat-received').textContent = window.PAYFLOW.fmtMoney(data.stats.amountReceived);
    document.getElementById('stat-pending').textContent = window.PAYFLOW.fmtMoney(data.stats.pendingPayments);
    document.getElementById('stat-orders').textContent = data.stats.totalOrders;
    document.getElementById('stat-active-bookings').textContent = data.stats.activeBookings;
    document.getElementById('stat-upcoming').textContent = data.stats.upcomingAppointments;

    renderRevenueChart(data.revenueSeries);
    renderPendingList(data.pendingList);
    renderRecentTransactions(data.recentTransactions);
    renderUpcomingBookings(data.upcomingBookings);
    renderRecentOrders(data.recentOrders);
  } catch (err) {
    window.PAYFLOW.toast(err.message, 'error');
  }
}

function renderRevenueChart(series) {
  const ctx = document.getElementById('revenue-chart');
  if (!ctx || typeof Chart === 'undefined') return;
  if (revenueChartInstance) revenueChartInstance.destroy();

  revenueChartInstance = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: series.map(s => s.period),
      datasets: [
        {
          label: 'Received',
          data: series.map(s => s.received),
          backgroundColor: 'rgba(139, 92, 246, 0.78)',
          borderRadius: 6
        },
        {
          label: 'Pending',
          data: series.map(s => s.pending),
          backgroundColor: 'rgba(59, 130, 246, 0.45)',
          borderRadius: 6
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { labels: { color: '#cbd5e1' } } },
      scales: {
        x: { ticks: { color: '#94a3b8' }, grid: { color: 'rgba(148,163,184,0.08)' } },
        y: { ticks: { color: '#94a3b8' }, grid: { color: 'rgba(148,163,184,0.08)' } }
      }
    }
  });
}

function renderPendingList(rows) {
  const el = document.getElementById('pending-list');
  if (!rows.length) {
    el.innerHTML = '<div class="empty-state">No pending payments!</div>';
    return;
  }
  el.innerHTML = `
    <table>
      <thead><tr><th>Customer</th><th>Due</th><th>Balance</th><th>Status</th></tr></thead>
      <tbody>
        ${rows.map(r => `
          <tr>
            <td><strong>${window.PAYFLOW.escapeHtml(r.customer_name)}</strong><br><small style="color:var(--text-muted)">${window.PAYFLOW.escapeHtml(r.transaction_id)}</small></td>
            <td>${window.PAYFLOW.escapeHtml(r.due_date)}</td>
            <td><strong>${window.PAYFLOW.fmtMoney(r.balance)}</strong></td>
            <td>${window.PAYFLOW.statusBadge(r.status)}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

function renderRecentTransactions(rows) {
  const el = document.getElementById('recent-transactions');
  if (!rows.length) {
    el.innerHTML = '<div class="empty-state">No transactions yet.</div>';
    return;
  }
  el.innerHTML = `
    <table>
      <thead><tr><th>TXN ID</th><th>Customer</th><th>Received</th><th>Status</th></tr></thead>
      <tbody>
        ${rows.map(r => `
          <tr>
            <td>${window.PAYFLOW.escapeHtml(r.transaction_id)}</td>
            <td>${window.PAYFLOW.escapeHtml(r.customer_name)}</td>
            <td>${window.PAYFLOW.fmtMoney(r.amount_received)} / ${window.PAYFLOW.fmtMoney(r.amount)}</td>
            <td>${window.PAYFLOW.statusBadge(r.status)}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

function renderUpcomingBookings(rows) {
  const el = document.getElementById('upcoming-bookings');
  if (!rows.length) {
    el.innerHTML = '<div class="empty-state">No upcoming bookings.</div>';
    return;
  }
  el.innerHTML = `
    <table>
      <thead><tr><th>Date & Time</th><th>Customer</th><th>Service</th><th>Status</th></tr></thead>
      <tbody>
        ${rows.map(b => `
          <tr>
            <td>${window.PAYFLOW.escapeHtml(b.booking_date)} ${window.PAYFLOW.escapeHtml(b.start_time)}</td>
            <td>${window.PAYFLOW.escapeHtml(b.customer_name)}</td>
            <td>${window.PAYFLOW.escapeHtml(b.service_name)}</td>
            <td>${window.PAYFLOW.statusBadge(b.status)}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

function renderRecentOrders(rows) {
  const el = document.getElementById('recent-orders');
  if (!rows.length) {
    el.innerHTML = '<div class="empty-state">No orders yet.</div>';
    return;
  }
  el.innerHTML = `
    <table>
      <thead><tr><th>Order ID</th><th>Customer</th><th>Date</th><th>Total</th><th>Payment</th><th>Order Status</th></tr></thead>
      <tbody>
        ${rows.map(o => `
          <tr>
            <td><strong>${window.PAYFLOW.escapeHtml(o.order_number)}</strong></td>
            <td>${window.PAYFLOW.escapeHtml(o.customer_name)}</td>
            <td>${window.PAYFLOW.escapeHtml(o.order_date)}</td>
            <td>${window.PAYFLOW.fmtMoney(o.total)}</td>
            <td>${window.PAYFLOW.statusBadge(o.payment_status)}</td>
            <td>${window.PAYFLOW.statusBadge(o.order_status)}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}
