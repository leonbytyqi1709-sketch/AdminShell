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

  async function router() {
    const route = parseRoute();
    const main = document.getElementById('main');
    main.innerHTML = '';
    setActiveNav(route);
    setPageTitle(route);

    const db = window.AdminShell && window.AdminShell.db;
    if (!db) {
      renderConnectionError(main);
      return;
    }

    try {
      await routes[route](main);
      // Sanfter Fade-In nach dem Rendern
      main.classList.remove('fade-in');
      // eslint-disable-next-line no-unused-expressions
      void main.offsetWidth;
      main.classList.add('fade-in');
    } catch (err) {
      console.error('[AdminShell] Fehler beim Rendern von', route, err);
      main.innerHTML = `
        <header class="page-header">
          <h1>Unerwarteter Fehler</h1>
          <p>Beim Laden der Seite "${route}" ist was schiefgegangen.</p>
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
    if (!window.location.hash) {
      window.location.hash = '#/' + DEFAULT_ROUTE;
    } else {
      router();
    }
  });
})();
