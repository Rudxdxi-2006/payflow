let allBookings = [];
let servicesList = [];
let staffList = [];
let currentView = 'monthly';

document.addEventListener('DOMContentLoaded', async () => {
  await window.PAYFLOW.initAppShell('Bookings', 'bookings');
  await loadBookingOptions();
  await loadBookings();

  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentView = btn.dataset.view;
      renderCurrentView();
    });
  });

  document.getElementById('new-booking-btn').addEventListener('click', () => {
    document.getElementById('bkg-date').value = new Date().toISOString().slice(0, 10);
    window.PAYFLOW.openModal('booking-modal');
  });

  document.getElementById('bkg-service').addEventListener('change', (e) => {
    const srv = servicesList.find(s => String(s.id) === e.target.value);
    if (srv && srv.duration_minutes) {
      document.getElementById('bkg-duration').value = srv.duration_minutes;
    }
  });

  document.getElementById('booking-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const srvId = document.getElementById('bkg-service').value;
    const srv = servicesList.find(s => String(s.id) === srvId);
    const staffId = document.getElementById('bkg-staff').value;
    const staff = staffList.find(s => String(s.id) === staffId);

    try {
      await window.PAYFLOW.api('/api/bookings', {
        method: 'POST',
        body: {
          customer_id: document.getElementById('bkg-customer').value,
          service_id: srv ? srv.id : null,
          service_name: srv ? srv.name : 'General Consultation',
          staff_id: staff ? staff.id : null,
          staff_name: staff ? staff.name : '',
          booking_date: document.getElementById('bkg-date').value,
          start_time: document.getElementById('bkg-time').value,
          duration_minutes: document.getElementById('bkg-duration').value,
          notes: document.getElementById('bkg-notes').value
        }
      });
      window.PAYFLOW.closeModal('booking-modal');
      window.PAYFLOW.toast('Booking confirmed!', 'success');
      await loadBookings();
    } catch (err) {
      window.PAYFLOW.toast(err.message, 'error');
    }
  });

  document.getElementById('reschedule-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('res-id').value;
    try {
      await window.PAYFLOW.api(`/api/bookings/${id}`, {
        method: 'PUT',
        body: {
          booking_date: document.getElementById('res-date').value,
          start_time: document.getElementById('res-time').value,
          duration_minutes: document.getElementById('res-duration').value,
          status: document.getElementById('res-status').value
        }
      });
      window.PAYFLOW.closeModal('reschedule-modal');
      window.PAYFLOW.toast('Booking updated.', 'success');
      await loadBookings();
    } catch (err) {
      window.PAYFLOW.toast(err.message, 'error');
    }
  });
});

async function loadBookingOptions() {
  const [custData, adminData] = await Promise.all([
    window.PAYFLOW.api('/api/customers'),
    window.PAYFLOW.api('/api/admin/overview')
  ]);
  document.getElementById('bkg-customer').innerHTML = custData.customers
    .map(c => `<option value="${c.id}">${window.PAYFLOW.escapeHtml(c.name)}</option>`).join('');

  servicesList = adminData.products.filter(p => p.type === 'service');
  if (!servicesList.length) servicesList = adminData.products;
  document.getElementById('bkg-service').innerHTML = servicesList
    .map(s => `<option value="${s.id}">${window.PAYFLOW.escapeHtml(s.name)} (${s.duration_minutes || 60}m)</option>`).join('');

  staffList = adminData.staff;
  document.getElementById('bkg-staff').innerHTML = '<option value="">Any Available Staff</option>' +
    staffList.map(s => `<option value="${s.id}">${window.PAYFLOW.escapeHtml(s.name)} (${s.role})</option>`).join('');
}

async function loadBookings() {
  const data = await window.PAYFLOW.api('/api/bookings');
  allBookings = data.bookings;
  renderCurrentView();
}

function renderCurrentView() {
  const container = document.getElementById('booking-view-container');
  if (currentView === 'monthly') renderMonthlyCalendar(container);
  else if (currentView === 'weekly') renderWeeklyView(container);
  else if (currentView === 'daily') renderDailyView(container);
  else renderListView(container);
}

function renderMonthlyCalendar(container) {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const todayStr = now.toISOString().slice(0, 10);
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const monthName = now.toLocaleString('en-US', { month: 'long', year: 'numeric' });

  let cells = '';
  for (let i = 0; i < firstDay; i++) {
    cells += '<div class="cal-cell" style="opacity:0.35;"></div>';
  }
  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const dayBookings = allBookings.filter(b => b.booking_date === dateStr);
    cells += `
      <div class="cal-cell ${dateStr === todayStr ? 'today' : ''}">
        <div style="font-weight:700;color:${dateStr === todayStr ? 'var(--accent-purple)' : 'var(--text-secondary)'};">${d}</div>
        ${dayBookings.map(b => `
          <div class="cal-event" onclick="openReschedule(${b.id})" title="${window.PAYFLOW.escapeHtml(b.customer_name)} - ${window.PAYFLOW.escapeHtml(b.service_name)}">
            ${b.start_time} ${window.PAYFLOW.escapeHtml(b.customer_name)}
          </div>
        `).join('')}
      </div>
    `;
  }

  container.innerHTML = `
    <div class="panel-head"><h3>${monthName}</h3><small style="color:var(--text-muted);">Click any event to reschedule or update status</small></div>
    <div class="calendar-grid">
      <div class="cal-head">Sun</div><div class="cal-head">Mon</div><div class="cal-head">Tue</div>
      <div class="cal-head">Wed</div><div class="cal-head">Thu</div><div class="cal-head">Fri</div><div class="cal-head">Sat</div>
      ${cells}
    </div>
  `;
}

function renderWeeklyView(container) {
  const today = new Date();
  const days = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(today);
    d.setDate(today.getDate() + i);
    days.push(d.toISOString().slice(0, 10));
  }
  container.innerHTML = `
    <div class="panel-head"><h3>Next 7 Days Schedule</h3></div>
    <div class="card-grid-3">
      ${days.map(dateStr => {
        const items = allBookings.filter(b => b.booking_date === dateStr);
        return `
          <div class="glass" style="padding:14px;border-radius:12px;">
            <strong style="display:block;margin-bottom:8px;">${dateStr}</strong>
            ${items.length ? items.map(b => `
              <div style="padding:8px;border-radius:8px;background:rgba(15,23,42,0.8);margin-bottom:8px;cursor:pointer;" onclick="openReschedule(${b.id})">
                <div style="display:flex;justify-content:space-between;">
                  <strong>${b.start_time} - ${b.end_time}</strong>
                  ${window.PAYFLOW.statusBadge(b.status)}
                </div>
                <div style="font-size:0.84rem;margin-top:4px;">${window.PAYFLOW.escapeHtml(b.customer_name)}</div>
                <small style="color:var(--text-muted);">${window.PAYFLOW.escapeHtml(b.service_name)}</small>
              </div>
            `).join('') : '<small style="color:var(--text-muted);">No bookings</small>'}
          </div>
        `;
      }).join('')}
    </div>
  `;
}

function renderDailyView(container) {
  const todayStr = new Date().toISOString().slice(0, 10);
  const items = allBookings.filter(b => b.booking_date === todayStr);
  container.innerHTML = `
    <div class="panel-head"><h3>Today's Schedule (${todayStr})</h3></div>
    ${renderBookingsTableHtml(items)}
  `;
}

function renderListView(container) {
  container.innerHTML = `
    <div class="panel-head"><h3>All Bookings</h3></div>
    ${renderBookingsTableHtml(allBookings)}
  `;
}

function renderBookingsTableHtml(rows) {
  if (!rows.length) return '<div class="empty-state">No bookings found for this view.</div>';
  return `
    <div class="table-wrap">
      <table>
        <thead>
          <tr><th>Date</th><th>Time</th><th>Customer</th><th>Service</th><th>Staff</th><th>Status</th><th>Actions</th></tr>
        </thead>
        <tbody>
          ${rows.map(b => `
            <tr>
              <td>${window.PAYFLOW.escapeHtml(b.booking_date)}</td>
              <td>${window.PAYFLOW.escapeHtml(b.start_time)} - ${window.PAYFLOW.escapeHtml(b.end_time)}</td>
              <td><strong>${window.PAYFLOW.escapeHtml(b.customer_name)}</strong></td>
              <td>${window.PAYFLOW.escapeHtml(b.service_name)}</td>
              <td>${window.PAYFLOW.escapeHtml(b.staff_name || 'Unassigned')}</td>
              <td>${window.PAYFLOW.statusBadge(b.status)}</td>
              <td style="white-space:nowrap;">
                <button class="btn btn-secondary btn-sm" onclick="openReschedule(${b.id})">Reschedule / Edit</button>
                <button class="btn btn-danger btn-sm" onclick="deleteBooking(${b.id})">Delete</button>
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

window.openReschedule = function(id) {
  const b = allBookings.find(x => x.id === id);
  if (!b) return;
  document.getElementById('res-id').value = b.id;
  document.getElementById('res-date').value = b.booking_date;
  document.getElementById('res-time').value = b.start_time;
  document.getElementById('res-duration').value = b.duration_minutes;
  document.getElementById('res-status').value = b.status;
  window.PAYFLOW.openModal('reschedule-modal');
};

window.deleteBooking = async function(id) {
  if (!confirm('Delete this booking?')) return;
  await window.PAYFLOW.api(`/api/bookings/${id}`, { method: 'DELETE' });
  await loadBookings();
};
