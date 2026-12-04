document.addEventListener('DOMContentLoaded', () => {
  const loginForm = document.getElementById('login-form');
  const registerForm = document.getElementById('register-form');
  const errBox = document.getElementById('auth-error');

  function showError(msg) {
    if (errBox) {
      errBox.textContent = msg;
      errBox.style.display = 'block';
    }
  }

  if (loginForm) {
    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (errBox) errBox.style.display = 'none';
      const email = document.getElementById('email').value;
      const password = document.getElementById('password').value;
      try {
        await window.PAYFLOW.api('/api/auth/login', {
          method: 'POST',
          body: { email, password }
        });
        window.location.href = '/dashboard.html';
      } catch (err) {
        showError(err.message);
      }
    });

    document.querySelectorAll('.demo-role-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        try {
          await window.PAYFLOW.api('/api/auth/demo-login', {
            method: 'POST',
            body: { role: btn.dataset.role || 'Owner' }
          });
          window.location.href = '/dashboard.html';
        } catch (err) {
          showError(err.message);
        }
      });
    });
  }

  if (registerForm) {
    registerForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (errBox) errBox.style.display = 'none';
      const payload = {
        fullName: document.getElementById('fullName').value,
        email: document.getElementById('email').value,
        password: document.getElementById('password').value,
        businessName: document.getElementById('businessName').value,
        businessCategory: document.getElementById('businessCategory').value,
        contactNumber: document.getElementById('contactNumber').value
      };
      try {
        await window.PAYFLOW.api('/api/auth/register', {
          method: 'POST',
          body: payload
        });
        window.location.href = '/dashboard.html';
      } catch (err) {
        showError(err.message);
      }
    });
  }
});
