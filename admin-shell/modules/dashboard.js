(function () {
  'use strict';

  window.AdminShell = window.AdminShell || { modules: {} };
  const { escapeHtml, formatRelative, formatBytes } = window.AdminShell.util;

  window.AdminShell.modules.dashboard = async function render(container) {
    container.innerHTML = '<p class="muted">Lade...</p>';

    const db = window.AdminShell && window.AdminShell.db;
    if (!db) {
      container.innerHTML = '<p class="error">Supabase nicht verbunden.</p>';
      return;
    }

    // Step 1: Devices
    const { data: devices, error } = await db
      .from('inventory')
      .select('id, name, type, status')
      .limit(50);

    if (error) {
      container.innerHTML = '<p class="error">Fehler: ' + escapeHtml(error.message) + '</p>';
      return;
    }

    // Step 2: Jobs (nachdem devices geladen)
    const { data: jobs } = await db
      .from('backup_jobs')
      .select('id, name, last_status')
      .limit(50);

    // Step 3: System Stats (mit try-catch)
    let sys = null;
    try {
      const { data: sysData } = await db
        .from('system_stats')
        .select('*')
        .order('collected_at', { ascending: false })
        .limit(1);
      sys = sysData?.[0];
    } catch (e) {
      // Tabelle vielleicht nicht da
    }

    const count = devices?.length || 0;
    const online = devices?.filter(d => (d.status || '').toLowerCase() === 'online').length || 0;
    const offline = devices?.filter(d => (d.status || '').toLowerCase() === 'offline').length || 0;
    const jobCount = jobs?.length || 0;
    const jobSuccess = jobs?.filter(j => (j.last_status || '').toLowerCase() === 'success').length || 0;

    // System Card HTML
    let sysHtml = '';
    if (sys) {
      sysHtml = `
        <div class="stat-card">
          <span class="stat-label">CPU</span>
          <span class="stat-value ${sys.cpu_percent > 80 ? 'danger' : ''}">${Math.round(sys.cpu_percent)}%</span>
        </div>
        <div class="stat-card">
          <span class="stat-label">RAM</span>
          <span class="stat-value ${sys.memory_percent > 80 ? 'danger' : ''}">${Math.round(sys.memory_percent)}%</span>
        </div>
      `;
    }

    const rows = devices?.map(d => `<tr><td>${escapeHtml(d.name)}</td><td>${escapeHtml(d.type || '-')}</td><td>${escapeHtml(d.status || '-')}</td></tr>`).join('') || '';

    container.innerHTML = `
      <header class="page-header">
        <h1>Dashboard</h1>
        <p>AdminShell - ${count} Geräte, ${jobCount} Backup-Jobs</p>
      </header>
      <div class="stat-grid">
        <div class="stat-card">
          <span class="stat-label">Geräte</span>
          <span class="stat-value accent">${count}</span>
        </div>
        <div class="stat-card">
          <span class="stat-label">Online</span>
          <span class="stat-value success">${online}</span>
        </div>
        <div class="stat-card">
          <span class="stat-label">Offline</span>
          <span class="stat-value danger">${offline}</span>
        </div>
        <div class="stat-card">
          <span class="stat-label">Backups OK</span>
          <span class="stat-value success">${jobSuccess}/${jobCount}</span>
        </div>
        ${sysHtml}
      </div>
      <section class="card">
        <h2>Geräte</h2>
        <table class="data-table">
          <thead><tr><th>Name</th><th>Typ</th><th>Status</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </section>
    `;
  };
})();