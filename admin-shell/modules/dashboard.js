(function () {
  'use strict';

  window.AdminShell = window.AdminShell || { modules: {} };

  function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatRelative(iso) {
    if (!iso) return '–';
    const then = new Date(iso).getTime();
    const now = Date.now();
    const diff = Math.max(0, now - then);
    const min = Math.floor(diff / 60000);
    if (min < 1) return 'gerade eben';
    if (min < 60) return `vor ${min} Min.`;
    const hrs = Math.floor(min / 60);
    if (hrs < 24) return `vor ${hrs} Std.`;
    const days = Math.floor(hrs / 24);
    if (days < 30) return `vor ${days} Tagen`;
    return new Date(iso).toLocaleDateString('de-DE');
  }

  function formatBytes(bytes) {
    if (bytes === null || bytes === undefined || isNaN(Number(bytes))) return '–';
    const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
    let n = Number(bytes);
    let i = 0;
    while (n >= 1024 && i < units.length - 1) {
      n /= 1024;
      i += 1;
    }
    const rounded = n < 10 ? n.toFixed(1) : Math.round(n);
    return `${rounded} ${units[i]}`;
  }

  function renderRunStatus(status) {
    const normalized = (status || '').toLowerCase();
    const label = status ? escapeHtml(status) : '–';
    const cls = ['success', 'failed', 'running'].includes(normalized) ? normalized : 'unknown';
    return `<span class="status"><span class="status-dot ${cls}"></span>${label}</span>`;
  }

  function statCard(label, value, variant, meta) {
    return `
      <div class="stat-card">
        <span class="stat-label">${escapeHtml(label)}</span>
        <span class="stat-value ${variant || ''}">${escapeHtml(value)}</span>
        ${meta ? `<span class="stat-meta">${escapeHtml(meta)}</span>` : ''}
      </div>
    `;
  }

  window.AdminShell.modules.dashboard = async function render(container) {
    container.innerHTML = `
      <header class="page-header">
        <h1>Dashboard</h1>
        <p>Überblick über dein HomeLab.</p>
      </header>

      <div class="section-heading"><h2>Geräte</h2></div>
      <div class="stat-grid" id="dev-stats">
        <div class="stat-card"><div class="skeleton skeleton-line" style="width: 60%; height: 10px;"></div><div class="skeleton skeleton-line" style="width: 40%; height: 28px;"></div></div>
        <div class="stat-card"><div class="skeleton skeleton-line" style="width: 60%; height: 10px;"></div><div class="skeleton skeleton-line" style="width: 40%; height: 28px;"></div></div>
        <div class="stat-card"><div class="skeleton skeleton-line" style="width: 60%; height: 10px;"></div><div class="skeleton skeleton-line" style="width: 40%; height: 28px;"></div></div>
        <div class="stat-card"><div class="skeleton skeleton-line" style="width: 60%; height: 10px;"></div><div class="skeleton skeleton-line" style="width: 40%; height: 28px;"></div></div>
      </div>
      <section class="card">
        <h2 style="margin-bottom: var(--sp-3); font-size: 13px; color: var(--text-tertiary); font-weight: 500; text-transform: uppercase; letter-spacing: 0.04em;">Zuletzt hinzugefügt</h2>
        <div id="dev-recent"><p class="muted">Lade…</p></div>
      </section>

      <div class="section-heading" style="margin-top: var(--sp-8);"><h2>Netzwerk-Monitor</h2></div>
      <div class="stat-grid" id="mon-stats">
        <div class="stat-card"><div class="skeleton skeleton-line" style="width: 60%; height: 10px;"></div><div class="skeleton skeleton-line" style="width: 40%; height: 28px;"></div></div>
        <div class="stat-card"><div class="skeleton skeleton-line" style="width: 60%; height: 10px;"></div><div class="skeleton skeleton-line" style="width: 40%; height: 28px;"></div></div>
        <div class="stat-card"><div class="skeleton skeleton-line" style="width: 60%; height: 10px;"></div><div class="skeleton skeleton-line" style="width: 40%; height: 28px;"></div></div>
        <div class="stat-card"><div class="skeleton skeleton-line" style="width: 60%; height: 10px;"></div><div class="skeleton skeleton-line" style="width: 40%; height: 28px;"></div></div>
      </div>
      <section class="card">
        <h2 style="margin-bottom: var(--sp-3); font-size: 13px; color: var(--text-tertiary); font-weight: 500; text-transform: uppercase; letter-spacing: 0.04em;">Aktuelle Ausfälle</h2>
        <div id="mon-down"><p class="muted">Lade…</p></div>
      </section>

      <div class="section-heading" style="margin-top: var(--sp-8);"><h2>Backups</h2></div>
      <div class="stat-grid" id="bk-stats">
        <div class="stat-card"><div class="skeleton skeleton-line" style="width: 60%; height: 10px;"></div><div class="skeleton skeleton-line" style="width: 40%; height: 28px;"></div></div>
        <div class="stat-card"><div class="skeleton skeleton-line" style="width: 60%; height: 10px;"></div><div class="skeleton skeleton-line" style="width: 40%; height: 28px;"></div></div>
        <div class="stat-card"><div class="skeleton skeleton-line" style="width: 60%; height: 10px;"></div><div class="skeleton skeleton-line" style="width: 40%; height: 28px;"></div></div>
        <div class="stat-card"><div class="skeleton skeleton-line" style="width: 60%; height: 10px;"></div><div class="skeleton skeleton-line" style="width: 40%; height: 28px;"></div></div>
      </div>
      <section class="card">
        <h2 style="margin-bottom: var(--sp-3); font-size: 13px; color: var(--text-tertiary); font-weight: 500; text-transform: uppercase; letter-spacing: 0.04em;">Letzte Läufe</h2>
        <div id="bk-recent"><p class="muted">Lade…</p></div>
      </section>
    `;

    const db = window.AdminShell && window.AdminShell.db;
    if (!db) {
      container.querySelector('#dev-stats').innerHTML = '<p class="error">Supabase-Client nicht verbunden.</p>';
      return;
    }

    // --- Parallele Datenabfragen ---
    const [devicesRes, jobsRes, runsRes, monHostsRes, monStatusRes] = await Promise.all([
      db.from('inventory').select('id, name, type, status, location, created_at').order('created_at', { ascending: false }),
      db.from('backup_jobs').select('id, name, last_status, last_run_at'),
      db.from('backup_runs').select('id, started_at, status, size_bytes, job:backup_jobs(name)').order('started_at', { ascending: false }).limit(5),
      db.from('inventory').select('id, name, ip_address').not('ip_address', 'is', null),
      db.from('monitor_status').select('inventory_id, is_up, latency_ms, checked_at').order('checked_at', { ascending: false }).limit(500),
    ]);

    // --- Geräte-Stats ---
    const devStats = container.querySelector('#dev-stats');
    if (devicesRes.error) {
      devStats.innerHTML = `<p class="error">Fehler: ${escapeHtml(devicesRes.error.message)}</p>`;
    } else {
      const devices = devicesRes.data || [];
      const online = devices.filter((d) => (d.status || '').toLowerCase() === 'online').length;
      const offline = devices.filter((d) => (d.status || '').toLowerCase() === 'offline').length;
      const warning = devices.filter((d) => (d.status || '').toLowerCase() === 'warning').length;

      devStats.innerHTML = [
        statCard('Geräte gesamt', String(devices.length), 'accent'),
        statCard('Online', String(online), 'success'),
        statCard('Warnung', String(warning), 'warning'),
        statCard('Offline', String(offline), 'danger'),
      ].join('');

      // Recent devices
      const devRecent = container.querySelector('#dev-recent');
      const recentDevices = devices.slice(0, 5);
      if (recentDevices.length === 0) {
        devRecent.innerHTML = '<p class="muted">Noch keine Geräte erfasst.</p>';
      } else {
        devRecent.innerHTML = `
          <div class="recent-list">
            ${recentDevices.map((d) => `
              <div class="recent-item">
                <div>
                  <div class="label">${escapeHtml(d.name)}</div>
                  <div class="meta mono">${escapeHtml(d.type || '–')} · ${escapeHtml(d.location || '–')}</div>
                </div>
                <div class="meta">${escapeHtml(formatRelative(d.created_at))}</div>
              </div>
            `).join('')}
          </div>
        `;
      }
    }

    // --- Monitor-Stats ---
    const monStats = container.querySelector('#mon-stats');
    const monDown = container.querySelector('#mon-down');
    if (monHostsRes.error || monStatusRes.error) {
      const err = (monHostsRes.error || monStatusRes.error).message;
      monStats.innerHTML = `<p class="error">Fehler: ${escapeHtml(err)}</p>`;
      monDown.innerHTML = '';
    } else {
      const monHosts = monHostsRes.data || [];
      const monRows = monStatusRes.data || [];

      // Jüngsten Status pro Host ermitteln
      const latestByHost = new Map();
      for (const row of monRows) {
        if (row.inventory_id && !latestByHost.has(row.inventory_id)) {
          latestByHost.set(row.inventory_id, row);
        }
      }

      let monUp = 0, monDownCount = 0, monUnknown = 0;
      const downHosts = [];
      for (const h of monHosts) {
        const s = latestByHost.get(h.id);
        if (!s) monUnknown += 1;
        else if (s.is_up) monUp += 1;
        else {
          monDownCount += 1;
          downHosts.push({ ...h, status: s });
        }
      }

      monStats.innerHTML = [
        statCard('Hosts', String(monHosts.length), 'accent'),
        statCard('Online', String(monUp), 'success'),
        statCard('Offline', String(monDownCount), monDownCount > 0 ? 'danger' : ''),
        statCard('Unbekannt', String(monUnknown), monUnknown > 0 ? 'warning' : ''),
      ].join('');

      if (monHosts.length === 0) {
        monDown.innerHTML = `
          <div class="empty-state">
            <p>Keine Geräte mit IP-Adresse im Inventar.</p>
            <p class="meta">Lege Geräte unter <a href="#/inventory">IT-Inventar</a> mit IP an, um sie zu überwachen.</p>
          </div>
        `;
      } else if (downHosts.length === 0 && monUnknown === monHosts.length) {
        monDown.innerHTML = `
          <div class="empty-state">
            <p>Noch keine Ping-Daten.</p>
            <p class="meta">Starte <code>python monitor.py</code> im Ordner <code>/python</code>, dann füllt sich die Historie.</p>
          </div>
        `;
      } else if (downHosts.length === 0) {
        monDown.innerHTML = '<p class="muted">Alle Hosts online. ✨</p>';
      } else {
        monDown.innerHTML = `
          <div class="recent-list">
            ${downHosts.slice(0, 5).map((h) => `
              <div class="recent-item">
                <div>
                  <div class="label">${escapeHtml(h.name)}</div>
                  <div class="meta mono">${escapeHtml(h.ip_address || '–')}</div>
                </div>
                <div style="display:flex; align-items:center; gap: var(--sp-3);">
                  <span class="status"><span class="status-dot failed"></span>offline</span>
                  <span class="meta">${escapeHtml(formatRelative(h.status.checked_at))}</span>
                </div>
              </div>
            `).join('')}
          </div>
        `;
      }
    }

    // --- Backup-Stats ---
    const bkStats = container.querySelector('#bk-stats');
    if (jobsRes.error) {
      bkStats.innerHTML = `<p class="error">Fehler: ${escapeHtml(jobsRes.error.message)}</p>`;
    } else {
      const jobs = jobsRes.data || [];
      const success = jobs.filter((j) => (j.last_status || '').toLowerCase() === 'success').length;
      const failed = jobs.filter((j) => (j.last_status || '').toLowerCase() === 'failed').length;
      const neverRun = jobs.filter((j) => !j.last_run_at).length;

      bkStats.innerHTML = [
        statCard('Jobs gesamt', String(jobs.length), 'accent'),
        statCard('Erfolgreich', String(success), 'success'),
        statCard('Fehlgeschlagen', String(failed), 'danger'),
        statCard('Ohne Lauf', String(neverRun), neverRun > 0 ? 'warning' : ''),
      ].join('');
    }

    // --- Recent Runs ---
    const bkRecent = container.querySelector('#bk-recent');
    if (runsRes.error) {
      bkRecent.innerHTML = `<p class="error">Fehler: ${escapeHtml(runsRes.error.message)}</p>`;
    } else {
      const runs = runsRes.data || [];
      if (runs.length === 0) {
        bkRecent.innerHTML = '<p class="muted">Noch keine Läufe erfasst.</p>';
      } else {
        bkRecent.innerHTML = `
          <div class="recent-list">
            ${runs.map((r) => `
              <div class="recent-item">
                <div>
                  <div class="label">${escapeHtml(r.job && r.job.name ? r.job.name : 'Unbekannter Job')}</div>
                  <div class="meta mono">${escapeHtml(formatBytes(r.size_bytes))}</div>
                </div>
                <div style="display:flex; align-items:center; gap: var(--sp-3);">
                  ${renderRunStatus(r.status)}
                  <span class="meta">${escapeHtml(formatRelative(r.started_at))}</span>
                </div>
              </div>
            `).join('')}
          </div>
        `;
      }
    }
  };
})();
