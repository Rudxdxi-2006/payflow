const charts = {};

document.addEventListener('DOMContentLoaded', async () => {
  await window.PAYFLOW.initAppShell('Analytics & Reports', 'analytics');

  const sel = document.getElementById('rep-range');
  const start = document.getElementById('rep-start');
  const end = document.getElementById('rep-end');
  const apply = document.getElementById('rep-apply');

  sel.addEventListener('change', () => {
    const isCustom = sel.value === 'custom';
    start.style.display = isCustom ? 'inline-block' : 'none';
    end.style.display = isCustom ? 'inline-block' : 'none';
    apply.style.display = isCustom ? 'inline-flex' : 'none';
    if (!isCustom) loadAnalytics();
  });
  apply.addEventListener('click', loadAnalytics);

  await loadAnalytics();
});

async function loadAnalytics() {
  const range = document.getElementById('rep-range').value;
  const start = document.getElementById('rep-start').value;
  const end = document.getElementById('rep-end').value;
  const params = new URLSearchParams({ range });
  if (range === 'custom' && start && end) {
    params.set('start', start);
    params.set('end', end);
  }

  const data = await window.PAYFLOW.api(`/api/analytics?${params.toString()}`);

  renderChart('chart-monthly', 'bar', {
    labels: data.monthlyRevenue.map(m => m.month),
    datasets: [
      { label: 'Received', data: data.monthlyRevenue.map(m => m.received), backgroundColor: '#8b5cf6' },
      { label: 'Pending', data: data.monthlyRevenue.map(m => m.pending), backgroundColor: '#3b82f6' }
    ]
  });

  renderChart('chart-paid-pending', 'doughnut', {
    labels: ['Paid', 'Pending', 'Overdue'],
    datasets: [{
      data: [data.paidVsPending.paid, data.paidVsPending.pending, data.paidVsPending.overdue],
      backgroundColor: ['#10b981', '#f59e0b', '#ef4444']
    }]
  });

  renderChart('chart-orders', 'pie', {
    labels: data.orderDistribution.map(o => o.status),
    datasets: [{
      data: data.orderDistribution.map(o => o.count),
      backgroundColor: ['#3b82f6', '#8b5cf6', '#06b6d4', '#f59e0b', '#10b981', '#22c55e', '#ef4444', '#64748b']
    }]
  });

  renderChart('chart-bookings', 'line', {
    labels: data.bookingTrends.map(b => b.date),
    datasets: [{
      label: 'Bookings',
      data: data.bookingTrends.map(b => b.count),
      borderColor: '#06b6d4',
      backgroundColor: 'rgba(6, 182, 212, 0.2)',
      fill: true,
      tension: 0.35
    }]
  });

  renderChart('chart-customers', 'line', {
    labels: data.customerGrowth.map(c => c.date),
    datasets: [{
      label: 'New Customers',
      data: data.customerGrowth.map(c => c.count),
      borderColor: '#8b5cf6',
      backgroundColor: 'rgba(139, 92, 246, 0.2)',
      fill: true,
      tension: 0.35
    }]
  });

  const outEl = document.getElementById('outstanding-table');
  if (!data.outstandingList.length) {
    outEl.innerHTML = '<div class="empty-state">No outstanding payments!</div>';
  } else {
    outEl.innerHTML = `
      <table>
        <thead><tr><th>TXN</th><th>Customer</th><th>Due Date</th><th>Balance</th><th>Status</th></tr></thead>
        <tbody>
          ${data.outstandingList.map(r => `
            <tr>
              <td>${window.PAYFLOW.escapeHtml(r.transaction_id)}</td>
              <td>${window.PAYFLOW.escapeHtml(r.customer_name)}</td>
              <td>${window.PAYFLOW.escapeHtml(r.due_date)}</td>
              <td><strong>${window.PAYFLOW.fmtMoney(r.balance)}</strong></td>
              <td>${window.PAYFLOW.statusBadge(r.status)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;
  }
}

function renderChart(canvasId, type, data) {
  const ctx = document.getElementById(canvasId);
  if (!ctx || typeof Chart === 'undefined') return;
  if (charts[canvasId]) charts[canvasId].destroy();

  const isCartesian = type === 'bar' || type === 'line';
  charts[canvasId] = new Chart(ctx, {
    type,
    data,
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { labels: { color: '#cbd5e1' } } },
      scales: isCartesian ? {
        x: { ticks: { color: '#94a3b8' }, grid: { color: 'rgba(148,163,184,0.08)' } },
        y: { ticks: { color: '#94a3b8' }, grid: { color: 'rgba(148,163,184,0.08)' } }
      } : {}
    }
  });
}
