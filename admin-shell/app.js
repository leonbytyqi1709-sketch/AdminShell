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

  function parseRoute() {
    const hash = window.location.hash.replace(/^#\/?/, '').trim();
    const name = hash.split('/')[0];
    return routes[name] ? name : DEFAULT_ROUTE;
  }

  function setActiveNav(route) {
    const items = document.querySelectorAll('.nav-item');
    items.forEach(function (el) {
      el.classList.toggle('active', el.dataset.route === route);
    });
  }

  function router() {
    const route = parseRoute();
    const main = document.getElementById('main');
    main.innerHTML = '';
    setActiveNav(route);
    routes[route](main);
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
