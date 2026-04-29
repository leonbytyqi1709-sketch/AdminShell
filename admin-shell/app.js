(function () {
  const modules = (window.AdminShell && window.AdminShell.modules) || {};

  const routes = {
    dashboard: modules.dashboard,
    monitor: modules.monitor,
    inventory: modules.inventory,
    logs: modules.logs,
    backups: modules.backups,
  };

  const DEFAULT_ROUTE = 'dashboard';

  const TITLES = {
    dashboard: 'Dashboard',
    monitor: 'Netzwerk-Monitor',
    inventory: 'IT-Inventar',
    logs: 'Log-Analyse',
    backups: 'Backups',
  };

  function parseRoute() {
    const hash = window.location.hash.replace(/^#\/?/, '').trim();
    const name = hash.split('/')[0];
    return routes[name] ? name : DEFAULT_ROUTE;
  }

  function setPageTitle(route) {
    document.title = (TITLES[route] || 'AdminShell') + ' · AdminShell';
  }

  function setActiveNav(route) {
    const items = document.querySelectorAll('.nav-item');
    items.forEach(function (el) {
      el.classList.toggle('active', el.dataset.route === route);
    });
  }

  function renderConnectionError(main) {
    main.innerHTML = `
      <header class="page-header">
        <h1>Verbindungsfehler</h1>
        <p>AdminShell kann den Supabase-Client nicht initialisieren.</p>
      </header>
      <section class="card">
        <div class="empty-state">
          <p>Das passiert wenn das Supabase-SDK vom CDN nicht geladen werden konnte.</p>
          <p class="meta">
            Mögliche Ursachen: keine Internet-Verbindung, Werbeblocker blockiert <code>cdn.jsdelivr.net</code>,
            oder deine Supabase-URL/Anon-Key in <code>supabase.js</code> sind nicht korrekt.
          </p>
          <p class="meta">
            Öffne die Browser-Konsole (F12) für Details. Nach Fix: Seite neu laden (<code>Strg+F5</code>).
          </p>
        </div>
      </section>
    `;
  }

  async function checkAuth() {
    const db = window.AdminShell && window.AdminShell.db;
    if (!db) return null;

    const { data: { session } } = await db.auth.getSession();
    return session ? session.user : null;
  }

  async function handleLogout() {
    const db = window.AdminShell && window.AdminShell.db;
    if (!db) return;

    const ok = await window.AdminShell.confirm('Möchten Sie sich wirklich abmelden?', {
      title: 'Abmelden',
      confirmLabel: 'Abmelden',
      danger: true
    });

    if (ok) {
      await db.auth.signOut();
      window.location.reload();
    }
  }

  async function router() {
    const main = document.getElementById('main');
    const db = window.AdminShell && window.AdminShell.db;

    if (!db) {
      main.innerHTML = '';
      renderConnectionError(main);
      return;
    }

    try {
      // Auth Check
      const user = await checkAuth();
      if (!user) {
        // Wenn nicht eingeloggt, zeige Login (unabhängig von der Route)
        main.innerHTML = '';
        document.body.classList.add('auth-mode');
        if (window.AdminShell.modules.auth) {
          window.AdminShell.modules.auth(main);
        } else {
          throw new Error('Auth-Modul konnte nicht geladen werden.');
        }
        return;
      }

      // Wenn eingeloggt, normale UI sicherstellen
      document.body.classList.remove('auth-mode');
      const emailEl = document.getElementById('user-email');
      if (emailEl) emailEl.innerText = user.email;

      const route = parseRoute();
      main.innerHTML = '';
      setActiveNav(route);
      setPageTitle(route);

      await routes[route](main);
      // Sanfter Fade-In nach dem Rendern
      main.classList.remove('fade-in');
      // eslint-disable-next-line no-unused-expressions
      void main.offsetWidth;
      main.classList.add('fade-in');
    } catch (err) {
      console.error('[AdminShell] Router-Fehler:', err);
      main.innerHTML = `
        <header class="page-header">
          <h1>Unerwarteter Fehler</h1>
          <p>Da ist was schiefgegangen.</p>
        </header>
        <section class="card">
          <div class="empty-state">
            <p>${(err && err.message) ? String(err.message).replace(/</g, '&lt;') : 'Unbekannter Fehler.'}</p>
            <p class="meta">Details in der Browser-Konsole (F12). Strg+F5 für Neuladen.</p>
          </div>
        </section>
      `;
    }

    main.scrollTop = 0;
  }

  window.addEventListener('hashchange', router);
  window.addEventListener('DOMContentLoaded', function () {
    const logoutBtn = document.getElementById('logout-btn');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', handleLogout);
    }

    if (!window.location.hash) {
      window.location.hash = '#/' + DEFAULT_ROUTE;
    } else {
      router();
    }
  });
})();