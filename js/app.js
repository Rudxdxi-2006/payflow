// PAYFLOW Shared Core Utilities & App Shell
window.PAYFLOW = {
  user: null,
  business: null,
  integrations: {},

  escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },

  fmtMoney(val) {
    const currency = this.business?.currency || 'USD';
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(Number(val) || 0);
  },

  toast(message, type = 'info') {
    let container = document.getElementById('toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toast-container';
      container.className = 'toast-container';
      document.body.appendChild(container);
    }
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => el.remove(), 3800);
  },

  async api(url, options = {}) {
    const opts = {
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options
    };
    if (opts.body && typeof opts.body !== 'string') {
      opts.body = JSON.stringify(opts.body);
    }
    const res = await fetch(url, opts);
    if (res.status === 401 && !window.location.pathname.endsWith('login.html') && !window.location.pathname.endsWith('register.html')) {
      window.location.href = '/login.html';
      throw new Error('Authentication required');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
  },

  statusBadge(status) {
    const map = {
      Paid: 'badge-success',
      Delivered: 'badge-success',
      Completed: 'badge-success',
      Sent: 'badge-success',
      Confirmed: 'badge-info',
      Upcoming: 'badge-info',
      Shipped: 'badge-info',
      Simulated: 'badge-purple',
      'Partially Paid': 'badge-warning',
      Pending: 'badge-warning',
      Unpaid: 'badge-warning',
      Processing: 'badge-purple',
      Packed: 'badge-purple',
      Requested: 'badge-warning',
      Scheduled: 'badge-info',
      New: 'badge-info',
      Overdue: 'badge-danger',
      Cancelled: 'badge-danger',
      Returned: 'badge-danger',
      'No-show': 'badge-danger',
      'Not Configured': 'badge-muted',
      Failed: 'badge-danger'
    };
    const cls = map[status] || 'badge-muted';
    return `<span class="badge ${cls}">${this.escapeHtml(status)}</span>`;
  },

  openModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.add('open');
  },

  closeModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.remove('open');
  },

  async initAppShell(pageTitle, activeNav) {
    const me = await this.api('/api/auth/me');
    this.user = me.user;
    this.business = me.business;
    this.integrations = me.integrations || {};

    const navItems = [
      { id: 'dashboard', label: 'Dashboard', href: '/dashboard.html', icon: '📊' },
      { id: 'payments', label: 'Payments', href: '/payments.html', icon: '💳' },
      { id: 'reminders', label: 'Reminders', href: '/reminders.html', icon: '⏰' },
      { id: 'orders', label: 'Orders', href: '/orders.html', icon: '📦' },
      { id: 'bookings', label: 'Bookings', href: '/bookings.html', icon: '📅' },
      { id: 'customers', label: 'Customers', href: '/customers.html', icon: '👥' },
      { id: 'invoices', label: 'Invoices', href: '/invoices.html', icon: '🧾' },
      { id: 'analytics', label: 'Analytics', href: '/analytics.html', icon: '📈' },
      { id: 'settings', label: 'Settings & Admin', href: '/settings.html', icon: '⚙️' }
    ];

    const sidebarEl = document.getElementById('app-sidebar');
    if (sidebarEl) {
      sidebarEl.innerHTML = `
        <div class="sidebar-brand">
          <a href="/dashboard.html" class="logo-mark">
            <span class="logo-icon">P</span>
            <span>PAYFLOW</span>
          </a>
          <span class="sidebar-tagline">Every Payment. Every Order. Every Booking. Under Control.</span>
        </div>
        <nav class="sidebar-nav">
          ${navItems.map(item => `
            <a href="${item.href}" class="nav-item ${activeNav === item.id ? 'active' : ''}">
              <span>${item.icon}</span>
              <span>${item.label}</span>
            </a>
          `).join('')}
        </nav>
        <div class="sidebar-footer">
          <div style="font-size:0.8rem;color:var(--text-secondary);margin-bottom:8px;">
            <strong style="color:var(--text-primary);display:block;">${this.escapeHtml(this.business.name)}</strong>
            <span>Role: ${this.escapeHtml(this.user.role)}</span>
          </div>
          <button id="logout-btn" class="btn btn-secondary btn-sm" style="width:100%;">Sign Out</button>
          <div style="font-size:0.7rem;color:var(--text-muted);text-align:center;margin-top:8px;">Created by <strong style="color:var(--text-secondary);">RAO RUDRA</strong></div>
        </div>
      `;
    }

    const topbarEl = document.getElementById('app-topbar');
    if (topbarEl) {
      const initials = (this.user.name || 'U').split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase();
      topbarEl.innerHTML = `
        <div class="topbar-left">
          <button id="mobile-menu-btn" class="btn btn-secondary btn-sm mobile-menu-btn">☰</button>
          <span class="topbar-title">${this.escapeHtml(pageTitle)}</span>
          ${this.business.is_demo ? '<span class="demo-pill" title="Sample demo dataset">DEMO DATA</span>' : ''}
        </div>
        <div class="topbar-right">
          <button id="notif-toggle-btn" class="notif-btn" title="Notifications">
            🔔
            <span id="notif-badge" class="notif-badge" style="display:none;">0</span>
          </button>
          <div id="notif-dropdown" class="notif-dropdown glass">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
              <strong style="font-size:0.92rem;">Notification Center</strong>
              <button id="mark-all-read-btn" class="btn btn-ghost btn-sm">Mark all read</button>
            </div>
            <div id="notif-list"></div>
          </div>
          <div class="user-chip">
            <span class="user-avatar">${this.escapeHtml(initials)}</span>
            <span class="user-name-text" style="font-size:0.84rem;font-weight:600;">${this.escapeHtml(this.user.name)}</span>
          </div>
        </div>
      `;
    }

    this.bindShellEvents();
    this.mountAiAssistant();
    await this.loadNotifications();
    return me;
  },

  bindShellEvents() {
    const logoutBtn = document.getElementById('logout-btn');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', async () => {
        await this.api('/api/auth/logout', { method: 'POST' });
        window.location.href = '/login.html';
      });
    }

    const menuBtn = document.getElementById('mobile-menu-btn');
    const sidebar = document.getElementById('app-sidebar');
    if (menuBtn && sidebar) {
      menuBtn.addEventListener('click', () => sidebar.classList.toggle('open'));
    }

    const notifBtn = document.getElementById('notif-toggle-btn');
    const notifDrop = document.getElementById('notif-dropdown');
    if (notifBtn && notifDrop) {
      notifBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        notifDrop.classList.toggle('open');
      });
      document.addEventListener('click', (e) => {
        if (!notifDrop.contains(e.target) && e.target !== notifBtn) {
          notifDrop.classList.remove('open');
        }
      });
    }

    const markAllBtn = document.getElementById('mark-all-read-btn');
    if (markAllBtn) {
      markAllBtn.addEventListener('click', async () => {
        await this.api('/api/notifications/read-all', { method: 'POST' });
        await this.loadNotifications();
      });
    }
  },

  async loadNotifications() {
    try {
      const data = await this.api('/api/notifications');
      const badge = document.getElementById('notif-badge');
      const list = document.getElementById('notif-list');
      if (badge) {
        badge.textContent = data.unreadCount;
        badge.style.display = data.unreadCount > 0 ? 'grid' : 'none';
      }
      if (list) {
        if (!data.notifications.length) {
          list.innerHTML = '<div class="empty-state" style="padding:18px;">No notifications yet.</div>';
          return;
        }
        list.innerHTML = data.notifications.map(n => `
          <div class="notif-item ${n.read_status === 0 ? 'unread' : ''}" data-id="${n.id}" data-link="${this.escapeHtml(n.link || '')}">
            <div style="display:flex;justify-content:space-between;gap:8px;">
              <strong style="font-size:0.84rem;">${this.escapeHtml(n.title)}</strong>
              <small style="color:var(--text-muted);font-size:0.7rem;">${n.read_status === 0 ? 'New' : 'Read'}</small>
            </div>
            <p style="font-size:0.8rem;color:var(--text-secondary);margin-top:3px;">${this.escapeHtml(n.message)}</p>
          </div>
        `).join('');

        list.querySelectorAll('.notif-item').forEach(item => {
          item.addEventListener('click', async () => {
            const id = item.dataset.id;
            const link = item.dataset.link;
            await this.api(`/api/notifications/${id}/read`, { method: 'PATCH' });
            if (link) window.location.href = link;
            else await this.loadNotifications();
          });
        });
      }
    } catch (err) {
      console.error('Notification load error:', err);
    }
  },

  mountAiAssistant() {
    if (document.getElementById('ai-fab')) return;
    const fab = document.createElement('button');
    fab.id = 'ai-fab';
    fab.className = 'ai-fab';
    fab.innerHTML = '✨ PAYFLOW AI';

    const drawer = document.createElement('div');
    drawer.id = 'ai-drawer';
    drawer.className = 'ai-drawer glass';
    drawer.innerHTML = `
      <div class="ai-header">
        <div>
          <strong style="font-size:0.95rem;">PAYFLOW AI Assistant</strong>
          <div style="font-size:0.72rem;color:var(--text-secondary);">Live database-backed insights</div>
        </div>
        <button id="ai-close-btn" class="btn btn-ghost btn-sm">✕</button>
      </div>
      <div id="ai-messages" class="ai-messages">
        <div class="ai-msg bot">Hello! Ask me about pending payments, overdue customers, upcoming bookings, revenue, or processing orders.</div>
      </div>
      <div class="ai-chips">
        <button class="ai-chip" data-q="How much payment is pending?">Pending payments</button>
        <button class="ai-chip" data-q="Which customers have overdue payments?">Overdue customers</button>
        <button class="ai-chip" data-q="How many bookings do I have this week?">Weekly bookings</button>
        <button class="ai-chip" data-q="What is my total revenue this month?">Monthly revenue</button>
        <button class="ai-chip" data-q="Which orders are still processing?">Processing orders</button>
      </div>
      <form id="ai-form" class="ai-input-row">
        <input id="ai-input" class="form-control" placeholder="Ask PAYFLOW AI..." autocomplete="off" />
        <button type="submit" class="btn btn-primary btn-sm">Ask</button>
      </form>
    `;

    document.body.appendChild(fab);
    document.body.appendChild(drawer);

    fab.addEventListener('click', () => drawer.classList.toggle('open'));
    document.getElementById('ai-close-btn').addEventListener('click', () => drawer.classList.remove('open'));

    const askQuestion = async (question) => {
      if (!question.trim()) return;
      const msgs = document.getElementById('ai-messages');
      const uDiv = document.createElement('div');
      uDiv.className = 'ai-msg user';
      uDiv.textContent = question;
      msgs.appendChild(uDiv);
      msgs.scrollTop = msgs.scrollHeight;

      try {
        const res = await this.api('/api/ai/ask', { method: 'POST', body: { question } });
        const bDiv = document.createElement('div');
        bDiv.className = 'ai-msg bot';
        bDiv.textContent = res.answer;
        msgs.appendChild(bDiv);
      } catch (err) {
        const bDiv = document.createElement('div');
        bDiv.className = 'ai-msg bot';
        bDiv.textContent = 'Error: ' + err.message;
        msgs.appendChild(bDiv);
      }
      msgs.scrollTop = msgs.scrollHeight;
    };

    document.getElementById('ai-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const input = document.getElementById('ai-input');
      const q = input.value;
      input.value = '';
      askQuestion(q);
    });

    drawer.querySelectorAll('.ai-chip').forEach(chip => {
      chip.addEventListener('click', () => askQuestion(chip.dataset.q));
    });
  }
};
