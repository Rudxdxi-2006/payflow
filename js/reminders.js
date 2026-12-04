let unpaidPayments = [];

document.addEventListener('DOMContentLoaded', async () => {
  await window.PAYFLOW.initAppShell('Reminders', 'reminders');
  await loadUnpaidPayments();
  await loadReminders();

  document.getElementById('new-reminder-btn').addEventListener('click', () => {
    window.PAYFLOW.openModal('reminder-modal');
  });

  document.getElementById('rem-rule').addEventListener('change', (e) => {
    document.getElementById('rem-custom-date-wrap').style.display = e.target.value === 'custom' ? 'block' : 'none';
  });

  document.getElementById('reminder-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payId = Number(document.getElementById('rem-payment').value);
    const pay = unpaidPayments.find(p => p.id === payId);
    if (!pay) return;

    const rule = document.getElementById('rem-rule').value;
    const customDate = document.getElementById('rem-custom-date').value;

    try {
      await window.PAYFLOW.api('/api/reminders', {
        method: 'POST',
        body: {
          customer_id: pay.customer_id,
          related_type: 'payment',
          related_id: pay.id,
          schedule_rule: rule,
          scheduled_date: rule === 'custom' ? customDate : undefined,
          channel: document.getElementById('rem-channel').value,
          message: document.getElementById('rem-message').value
        }
      });
      window.PAYFLOW.closeModal('reminder-modal');
      window.PAYFLOW.toast('Reminder scheduled.', 'success');
      await loadReminders();
    } catch (err) {
      window.PAYFLOW.toast(err.message, 'error');
    }
  });
});

async function loadUnpaidPayments() {
  const data = await window.PAYFLOW.api('/api/payments');
  unpaidPayments = data.payments.filter(p => p.balance > 0);
  const sel = document.getElementById('rem-payment');
  if (!unpaidPayments.length) {
    sel.innerHTML = '<option value="">No unpaid payments</option>';
    return;
  }
  sel.innerHTML = unpaidPayments.map(p => `
    <option value="${p.id}">${window.PAYFLOW.escapeHtml(p.customer_name)} — ${window.PAYFLOW.escapeHtml(p.transaction_id)} (Bal: ${window.PAYFLOW.fmtMoney(p.balance)}, Due: ${p.due_date})</option>
  `).join('');
}

async function loadReminders() {
  const data = await window.PAYFLOW.api('/api/reminders');
  const ints = data.integrations || {};

  document.getElementById('channel-status-banner').innerHTML = `
    <strong style="font-size:0.86rem;">Messaging Channels:</strong>
    <span class="badge badge-purple">In-App Simulation: Ready</span>
    <span class="badge ${ints.email ? 'badge-success' : 'badge-muted'}">Email SMTP: ${ints.email ? 'Configured' : 'Not Configured'}</span>
    <span class="badge ${ints.sms ? 'badge-success' : 'badge-muted'}">Twilio SMS: ${ints.sms ? 'Configured' : 'Not Configured'}</span>
    <span class="badge ${ints.whatsapp ? 'badge-success' : 'badge-muted'}">WhatsApp Business: ${ints.whatsapp ? 'Configured' : 'Not Configured'}</span>
  `;

  const wrap = document.getElementById('reminders-table');
  if (!data.reminders.length) {
    wrap.innerHTML = '<div class="empty-state">No reminders scheduled yet.</div>';
    return;
  }

  wrap.innerHTML = `
    <table>
      <thead>
        <tr>
          <th>Customer</th><th>Rule</th><th>Scheduled Date</th><th>Channel</th><th>Message</th><th>Status</th><th>Actions</th>
        </tr>
      </thead>
      <tbody>
        ${data.reminders.map(r => `
          <tr>
            <td><strong>${window.PAYFLOW.escapeHtml(r.customer_name)}</strong><br><small style="color:var(--text-muted)">${window.PAYFLOW.escapeHtml(r.customer_email || r.customer_phone || '')}</small></td>
            <td>${window.PAYFLOW.escapeHtml(r.schedule_rule.replace(/_/g, ' '))}</td>
            <td>${window.PAYFLOW.escapeHtml(r.scheduled_date)}</td>
            <td>${window.PAYFLOW.escapeHtml(r.channel.replace(/_/g, ' '))}</td>
            <td style="max-width:260px;">${window.PAYFLOW.escapeHtml(r.message)}</td>
            <td>${window.PAYFLOW.statusBadge(r.delivery_status)}</td>
            <td style="white-space:nowrap;">
              <button class="btn btn-primary btn-sm" onclick="triggerReminder(${r.id})">Run / Simulate</button>
              <button class="btn btn-secondary btn-sm" onclick="markSent(${r.id})">Mark Sent</button>
              <button class="btn btn-danger btn-sm" onclick="deleteReminder(${r.id})">Delete</button>
            </td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

window.triggerReminder = async function(id) {
  try {
    const res = await window.PAYFLOW.api(`/api/reminders/${id}/trigger`, { method: 'POST' });
    window.PAYFLOW.toast(res.note, res.reminder.delivery_status === 'Not Configured' ? 'error' : 'success');
    await loadReminders();
    await window.PAYFLOW.loadNotifications();
  } catch (err) {
    window.PAYFLOW.toast(err.message, 'error');
  }
};

window.markSent = async function(id) {
  try {
    await window.PAYFLOW.api(`/api/reminders/${id}/mark-sent`, { method: 'POST' });
    window.PAYFLOW.toast('Reminder marked as sent.', 'success');
    await loadReminders();
  } catch (err) {
    window.PAYFLOW.toast(err.message, 'error');
  }
};

window.deleteReminder = async function(id) {
  if (!confirm('Delete this reminder?')) return;
  await window.PAYFLOW.api(`/api/reminders/${id}`, { method: 'DELETE' });
  await loadReminders();
};
