const TIMELINE_STAGES = ['New', 'Confirmed', 'Processing', 'Packed', 'Shipped', 'Delivered'];
let catalogProducts = [];

document.addEventListener('DOMContentLoaded', async () => {
  await window.PAYFLOW.initAppShell('Orders', 'orders');
  await loadOrderFormOptions();
  await loadOrders();

  document.getElementById('new-order-btn').addEventListener('click', () => {
    updateOrderPreview();
    window.PAYFLOW.openModal('order-modal');
  });

  document.getElementById('ord-search').addEventListener('input', loadOrders);
  document.getElementById('ord-status-filter').addEventListener('change', loadOrders);

  ['ord-product', 'ord-qty', 'ord-tax', 'ord-discount'].forEach(id => {
    document.getElementById(id).addEventListener('change', updateOrderPreview);
    document.getElementById(id).addEventListener('input', updateOrderPreview);
  });

  document.getElementById('order-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const prodId = Number(document.getElementById('ord-product').value);
    const prod = catalogProducts.find(p => p.id === prodId);
    const qty = Number(document.getElementById('ord-qty').value) || 1;
    if (!prod) return;

    try {
      await window.PAYFLOW.api('/api/orders', {
        method: 'POST',
        body: {
          customer_id: document.getElementById('ord-customer').value,
          payment_status: document.getElementById('ord-pay-status').value,
          tax_amount: document.getElementById('ord-tax').value,
          discount_amount: document.getElementById('ord-discount').value,
          notes: document.getElementById('ord-notes').value,
          items: [{ product_id: prod.id, product_name: prod.name, quantity: qty, unit_price: prod.price }]
        }
      });
      window.PAYFLOW.closeModal('order-modal');
      window.PAYFLOW.toast('Order created successfully.', 'success');
      await loadOrders();
    } catch (err) {
      window.PAYFLOW.toast(err.message, 'error');
    }
  });
});

async function loadOrderFormOptions() {
  const [custData, prodData] = await Promise.all([
    window.PAYFLOW.api('/api/customers'),
    window.PAYFLOW.api('/api/admin/products')
  ]);
  document.getElementById('ord-customer').innerHTML = custData.customers
    .map(c => `<option value="${c.id}">${window.PAYFLOW.escapeHtml(c.name)}</option>`).join('');
  catalogProducts = prodData.products;
  document.getElementById('ord-product').innerHTML = catalogProducts
    .map(p => `<option value="${p.id}">${window.PAYFLOW.escapeHtml(p.name)} (${window.PAYFLOW.fmtMoney(p.price)})</option>`).join('');
}

function updateOrderPreview() {
  const prodId = Number(document.getElementById('ord-product').value);
  const prod = catalogProducts.find(p => p.id === prodId);
  const qty = Number(document.getElementById('ord-qty').value) || 1;
  const tax = Number(document.getElementById('ord-tax').value) || 0;
  const discount = Number(document.getElementById('ord-discount').value) || 0;
  const subtotal = prod ? prod.price * qty : 0;
  const total = Math.max(0, subtotal + tax - discount);
  document.getElementById('ord-total-preview').textContent = window.PAYFLOW.fmtMoney(total);
}

async function loadOrders() {
  const search = document.getElementById('ord-search').value;
  const status = document.getElementById('ord-status-filter').value;
  const params = new URLSearchParams({ search, status });
  const data = await window.PAYFLOW.api(`/api/orders?${params.toString()}`);

  const wrap = document.getElementById('orders-list');
  if (!data.orders.length) {
    wrap.innerHTML = '<div class="empty-state">No orders found.</div>';
    return;
  }

  wrap.innerHTML = data.orders.map(o => {
    const stageIdx = TIMELINE_STAGES.indexOf(o.order_status);
    const timelineHtml = ['Cancelled', 'Returned'].includes(o.order_status)
      ? `<span class="badge badge-danger">${o.order_status}</span>`
      : `<div class="timeline">${TIMELINE_STAGES.map((st, idx) => {
          const cls = idx < stageIdx ? 'done' : (idx === stageIdx ? 'current' : '');
          return `<span class="timeline-step ${cls}">${st}</span>`;
        }).join('')}</div>`;

    const itemsSummary = (o.items || []).map(it => `${it.product_name} × ${it.quantity}`).join(', ');

    return `
      <div class="glass" style="padding:16px;border-radius:12px;margin-bottom:12px;">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:12px;">
          <div>
            <strong style="font-size:1rem;">${window.PAYFLOW.escapeHtml(o.order_number)}</strong>
            <span style="color:var(--text-secondary);margin-left:8px;">${window.PAYFLOW.escapeHtml(o.customer_name)}</span>
            <div style="font-size:0.82rem;color:var(--text-muted);margin-top:4px;">
              Date: ${window.PAYFLOW.escapeHtml(o.order_date)} • Items: ${window.PAYFLOW.escapeHtml(itemsSummary || 'Custom')}
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
            <strong style="font-size:1.05rem;">${window.PAYFLOW.fmtMoney(o.total)}</strong>
            ${window.PAYFLOW.statusBadge(o.payment_status)}
            <select class="form-control" style="width:auto;padding:6px 10px;font-size:0.82rem;" onchange="updateOrderStatus(${o.id}, this.value)">
              ${['New', 'Confirmed', 'Processing', 'Packed', 'Shipped', 'Delivered', 'Cancelled', 'Returned'].map(st =>
                `<option value="${st}" ${o.order_status === st ? 'selected' : ''}>${st}</option>`
              ).join('')}
            </select>
            <button class="btn btn-danger btn-sm" onclick="deleteOrder(${o.id})">Delete</button>
          </div>
        </div>
        ${timelineHtml}
      </div>
    `;
  }).join('');
}

window.updateOrderStatus = async function(id, nextStatus) {
  try {
    await window.PAYFLOW.api(`/api/orders/${id}/status`, {
      method: 'PATCH',
      body: { order_status: nextStatus }
    });
    window.PAYFLOW.toast(`Order updated to ${nextStatus}.`, 'success');
    await loadOrders();
    await window.PAYFLOW.loadNotifications();
  } catch (err) {
    window.PAYFLOW.toast(err.message, 'error');
  }
};

window.deleteOrder = async function(id) {
  if (!confirm('Delete this order?')) return;
  await window.PAYFLOW.api(`/api/orders/${id}`, { method: 'DELETE' });
  await loadOrders();
};
