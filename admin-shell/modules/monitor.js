(function () {
  'use strict';

  window.AdminShell = window.AdminShell || { modules: {} };

  const REFRESH_MS = 10000;
  const DEFAULT_RANGE = '24h';
  const RANGES = {
    '1h':  { ms: 60 * 60 * 1000,            label: '1 Stunde' },
    '6h':  { ms: 6 * 60 * 60 * 1000,        label: '6 Stunden' },
    '24h': { ms: 24 * 60 * 60 * 1000,       label: '24 Stunden' },
    '7d':  { ms: 7 * 24 * 60 * 60 * 1000,   label: '7 Tage' },
  };

  let refreshTimer = null;
  let currentRange = DEFAULT_RANGE;

  const listState = {
    sortKey: null,          // null = default priority sort (offline first)
    sortDir: 'asc',
  };

  function sortIcon(key) {
    if (listState.sortKey !== key) return '<span class="sort-indicator">⇅</span>';
    return `<span class="sort-indicator active">${listState.sortDir === 'asc' ? '↑' : '↓'}</span>`;
  }

  // ---------- Helpers ----------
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
    if (!iso) return 'nie';
    const diff = Date.now() - new Date(iso).getTime();
    const sec = Math.floor(diff / 1000);
    if (sec < 60) return `vor ${sec}s`;
    const min = Math.floor(sec / 60);
    if (min < 60) return `vor ${min} Min.`;
    const hrs = Math.floor(min / 60);
    if (hrs < 24) return `vor ${hrs} Std.`;
    return `vor ${Math.floor(hrs / 24)} Tagen`;
  }

  function formatLatency(ms) {
    if (ms === null || ms === undefined || isNaN(Number(ms))) return '–';
    const n = Number(ms);
    if (n < 10) return n.toFixed(1) + ' ms';
    return Math.round(n) + ' ms';
  }

  function formatTime(iso) {
    return new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  }

  function formatDateTime(iso) {
    return new Date(iso).toLocaleString('de-DE', {
      day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'
    });
  }

  function statusDot(isUp, staleSec) {
    if (isUp === null || isUp === undefined) {
      return `<span class="status"><span class="status-dot"></span>unbekannt</span>`;
    }
    if (!isUp) return `<span class="status"><span class="status-dot failed"></span>offline</span>`;
    if (staleSec > 120) return `<span class="status"><span class="status-dot warning"></span>stale</span>`;
    return `<span class="status"><span class="status-dot success"></span>online</span>`;
  }

  function statCard(label, value, variant) {
    return `
      <div class="stat-card">
        <span class="stat-label">${escapeHtml(label)}</span>
        <span class="stat-value ${variant || ''}">${escapeHtml(value)}</span>
      </div>
    `;
  }

  function parseInventoryIdFromHash() {
    const hash = window.location.hash.replace(/^#\/?/, '');
    const parts = hash.split('/');
    return parts[1] || null;
  }

  function iconDownload() {
    return `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2v9M4.5 7.5L8 11l3.5-3.5M3 13.5h10"/></svg>`;
  }

  function csvCell(v) {
    if (v === null || v === undefined) return '';
    const s = String(v);
    if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function downloadCsv(filename, csv) {
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function exportHistoryCsv(history, hostName) {
    const headers = ['Zeitpunkt', 'Up', 'Latenz (ms)', 'Fehler'];
    const lines = [headers.map(csvCell).join(',')];
    for (const h of history || []) {
      lines.push([
        csvCell(h.checked_at),
        csvCell(h.is_up ? 'true' : 'false'),
        csvCell(h.latency_ms),
        csvCell(h.error),
      ].join(','));
    }
    const stamp = new Date().toISOString().slice(0, 10);
    const safe = (hostName || 'host').replace(/[^\w\-]+/g, '_').toLowerCase();
    downloadCsv(`monitor-${safe}-${stamp}.csv`, lines.join('\n'));
  }

  function clearRefresh() {
    if (refreshTimer) {
      clearInterval(refreshTimer);
      refreshTimer = null;
    }
  }

  // ---------- Chart ----------
  function renderLatencyChart(points) {
    if (!points || points.length === 0) {
      return '<p class="muted">Keine Daten im gewählten Zeitraum.</p>';
    }

    const width = 800;
    const height = 220;
    const padL = 44, padR = 12, padT = 16, padB = 28;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    const times = points.map((p) => new Date(p.t).getTime());
    const tMin = Math.min(...times);
    const tMax = Math.max(...times);
    const tRange = Math.max(1, tMax - tMin);

    const latencies = points
      .filter((p) => p.up && p.latency !== null && p.latency !== undefined)
      .map((p) => Number(p.latency));
    const yMax = Math.max(50, latencies.length ? Math.max(...latencies) * 1.15 : 100);

    const xFor = (t) => padL + ((t - tMin) / tRange) * plotW;
    const yFor = (lat) => padT + plotH - (lat / yMax) * plotH;

    // Linien-Segmente zusammenstellen — Offline-Checks unterbrechen die Linie
    const segments = [];
    let current = [];
    for (const p of points) {
      if (p.up && p.latency !== null && p.latency !== undefined) {
        current.push({ x: xFor(new Date(p.t).getTime()), y: yFor(Number(p.latency)) });
      } else if (current.length) {
        segments.push(current);
        current = [];
      }
    }
    if (current.length) segments.push(current);

    // Line path + Fill path (Linie + gefüllte Fläche unterhalb)
    const linePath = segments
      .map((seg) => 'M ' + seg.map((p, i) => `${i ? 'L' : ''} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' '))
      .join(' ');

    const fillPath = segments
      .map((seg) => {
        if (seg.length < 2) return '';
        const baseline = padT + plotH;
        const first = seg[0];
        const last = seg[seg.length - 1];
        return `M ${first.x.toFixed(1)} ${baseline} ` +
               seg.map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ') +
               ` L ${last.x.toFixed(1)} ${baseline} Z`;
      })
      .join(' ');

    // Offline-Dots unten
    const downMarkers = points
      .filter((p) => !p.up)
      .map((p) => {
        const x = xFor(new Date(p.t).getTime());
        return `<circle class="chart-down" cx="${x.toFixed(1)}" cy="${(padT + plotH - 2).toFixed(1)}" r="2.5"/>`;
      })
      .join('');

    // Grid + Y-Labels (25, 50, 75, 100 %)
    const grid = [0.25, 0.5, 0.75, 1].map((f) => {
      const y = padT + plotH - f * plotH;
      const labelVal = Math.round(yMax * f);
      return `
        <line x1="${padL}" y1="${y.toFixed(1)}" x2="${width - padR}" y2="${y.toFixed(1)}"/>
        <text class="chart-label" x="${padL - 6}" y="${(y + 3).toFixed(1)}" text-anchor="end">${labelVal} ms</text>
      `;
    }).join('');

    // X-Labels (Start · Mitte · Ende)
    const fmtTick = (t) => {
      const d = new Date(t);
      const diffH = (tMax - tMin) / 3600000;
      if (diffH <= 24) return d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
      return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
    };
    const tMid = (tMin + tMax) / 2;

    const xLabels = `
      <text class="chart-label" x="${padL}" y="${height - 8}" text-anchor="start">${escapeHtml(fmtTick(tMin))}</text>
      <text class="chart-label" x="${width / 2}" y="${height - 8}" text-anchor="middle">${escapeHtml(fmtTick(tMid))}</text>
      <text class="chart-label" x="${width - padR}" y="${height - 8}" text-anchor="end">${escapeHtml(fmtTick(tMax))}</text>
    `;

    return `
      <svg class="latency-chart" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none">
        <g class="chart-grid">${grid}</g>
        <path class="chart-fill" d="${fillPath}"/>
        <path class="chart-line" d="${linePath}"/>
        ${downMarkers}
        <line class="chart-axis" x1="${padL}" y1="${padT + plotH}" x2="${width - padR}" y2="${padT + plotH}"/>
        ${xLabels}
      </svg>
    `;
  }

  // ---------- List view ----------
  async function renderList(container) {
    clearRefresh();

    container.innerHTML = `
      <header class="page-header">
        <h1>Netzwerk-Monitor</h1>
        <p>Live-Status aller Hosts. Klick auf eine Zeile für Verlauf.</p>
      </header>
      <div class="stat-grid" id="mon-stats"></div>
      <section class="card" id="mon-body">${window.AdminShell.skeletonTable(4, 7)}</section>
    `;

    await loadList(container);

    refreshTimer = setInterval(async () => {
      if (!container.isConnected || parseInventoryIdFromHash()) {
        clearRefresh();
        return;
      }
      try { await loadList(container); } catch (_) {}
    }, REFRESH_MS);
  }

  async function loadList(container) {
    const db = window.AdminShell && window.AdminShell.db;
    if (!db) {
      container.querySelector('#mon-body').innerHTML = '<p class="error">Supabase-Client nicht verbunden.</p>';
      return;
    }

    const invRes = await db.from('inventory')
      .select('id, name, type, hostname, ip_address, location')
      .not('ip_address', 'is', null)
      .order('name', { ascending: true });

    if (invRes.error) {
      container.querySelector('#mon-body').innerHTML = `<p class="error">Fehler: ${escapeHtml(invRes.error.message)}</p>`;
      return;
    }
    const devices = invRes.data || [];

    if (devices.length === 0) {
      container.querySelector('#mon-body').innerHTML = `
        <div class="empty-state">
          <p>Keine Geräte mit IP-Adresse im Inventar.</p>
          <p class="meta">Trag unter <a href="#/inventory">IT-Inventar</a> deine Geräte ein und setze für jedes eine IP-Adresse. Sobald das erledigt ist, pingt das Python-Script sie automatisch.</p>
        </div>
      `;
      container.querySelector('#mon-stats').innerHTML = '';
      return;
    }

    const statusRes = await db.from('monitor_status')
      .select('inventory_id, is_up, latency_ms, checked_at')
      .order('checked_at', { ascending: false })
      .limit(500);

    if (statusRes.error) {
      container.querySelector('#mon-body').innerHTML = `<p class="error">Fehler beim Status: ${escapeHtml(statusRes.error.message)}</p>`;
      return;
    }

    const latest = new Map();
    for (const row of statusRes.data || []) {
      if (row.inventory_id && !latest.has(row.inventory_id)) latest.set(row.inventory_id, row);
    }

    let up = 0, down = 0, unknown = 0;
    for (const d of devices) {
      const s = latest.get(d.id);
      if (!s) unknown += 1;
      else if (s.is_up) up += 1;
      else down += 1;
    }

    container.querySelector('#mon-stats').innerHTML = [
      statCard('Hosts', String(devices.length), 'accent'),
      statCard('Online', String(up), 'success'),
      statCard('Offline', String(down), 'danger'),
      statCard('Unbekannt', String(unknown), unknown > 0 ? 'warning' : ''),
    ].join('');

    const enriched = devices.map((d) => {
      const s = latest.get(d.id);
      return {
        ...d,
        status: s || null,
        priority: !s ? 1 : (s.is_up ? 2 : 0),
      };
    });

    if (listState.sortKey) {
      const key = listState.sortKey;
      const asc = listState.sortDir === 'asc';
      enriched.sort((a, b) => {
        const va = (a[key] ?? '').toString().toLowerCase();
        const vb = (b[key] ?? '').toString().toLowerCase();
        return (va < vb ? -1 : va > vb ? 1 : 0) * (asc ? 1 : -1);
      });
    } else {
      enriched.sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name));
    }

    const rows = enriched.map((d) => {
      const s = d.status;
      const stale = s ? (Date.now() - new Date(s.checked_at).getTime()) / 1000 : 999999;
      return `
        <tr class="clickable-row" data-id="${escapeHtml(d.id)}">
          <td>${escapeHtml(d.name)}</td>
          <td>${escapeHtml(d.type || '–')}</td>
          <td class="mono">${escapeHtml(d.hostname || '–')}</td>
          <td class="mono">${escapeHtml(d.ip_address)}</td>
          <td>${statusDot(s ? s.is_up : null, stale)}</td>
          <td class="mono">${escapeHtml(s ? formatLatency(s.latency_ms) : '–')}</td>
          <td class="mono">${escapeHtml(s ? formatRelative(s.checked_at) : 'nie')}</td>
        </tr>
      `;
    }).join('');

    const allUnknown = unknown === devices.length;
    const hint = allUnknown ? `
      <div class="empty-state" style="padding: var(--sp-4); margin-bottom: var(--sp-3); border: 0.5px dashed var(--border); border-radius: var(--radius-sm);">
        <p>Noch keine Ping-Daten für diese Hosts.</p>
        <p class="meta">Starte einmalig <code>python monitor.py</code> im Ordner <code>admin-shell/python</code>, oder für Dauerbetrieb <code>python monitor.py --loop</code>.</p>
      </div>
    ` : '';

    container.querySelector('#mon-body').innerHTML = `
      ${hint}
      <table class="data-table">
        <thead>
          <tr>
            <th class="sortable" data-sort="name">Name ${sortIcon('name')}</th>
            <th class="sortable" data-sort="type">Typ ${sortIcon('type')}</th>
            <th class="sortable" data-sort="hostname">Hostname ${sortIcon('hostname')}</th>
            <th class="sortable" data-sort="ip_address">IP-Adresse ${sortIcon('ip_address')}</th>
            <th>Status</th>
            <th>Latenz</th>
            <th>Letzter Check</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
      <p class="table-footer mono">${devices.length} Hosts · Auto-Refresh ${REFRESH_MS / 1000}s · <a href="#" id="reset-sort" style="color: var(--text-tertiary); border-bottom: 0.5px dotted;">Default-Sort</a></p>
    `;

    container.querySelectorAll('tr[data-id]').forEach((tr) => {
      tr.addEventListener('click', () => {
        window.location.hash = `#/monitor/${tr.dataset.id}`;
      });
    });

    container.querySelectorAll('th[data-sort]').forEach((th) => {
      th.addEventListener('click', () => {
        const k = th.getAttribute('data-sort');
        if (listState.sortKey === k) {
          listState.sortDir = listState.sortDir === 'asc' ? 'desc' : 'asc';
        } else {
          listState.sortKey = k;
          listState.sortDir = 'asc';
        }
        loadList(container);
      });
    });

    const resetLink = container.querySelector('#reset-sort');
    if (resetLink) {
      resetLink.addEventListener('click', (e) => {
        e.preventDefault();
        listState.sortKey = null;
        loadList(container);
      });
    }
  }

  // ---------- Detail view ----------
  async function renderDetail(container, inventoryId) {
    clearRefresh();

    container.innerHTML = `
      <a class="detail-back" href="#/monitor">← Zurück zur Übersicht</a>
      <div id="mon-detail-body"><p class="muted">Lade…</p></div>
    `;

    await loadDetail(container, inventoryId);

    // Auto-Refresh auch im Detail
    refreshTimer = setInterval(async () => {
      const stillDetail = parseInventoryIdFromHash() === inventoryId;
      if (!container.isConnected || !stillDetail) {
        clearRefresh();
        return;
      }
      try { await loadDetail(container, inventoryId); } catch (_) {}
    }, REFRESH_MS);
  }

  async function loadDetail(container, inventoryId) {
    const body = container.querySelector('#mon-detail-body');
    const db = window.AdminShell && window.AdminShell.db;
    if (!db) {
      body.innerHTML = '<p class="error">Supabase-Client nicht verbunden.</p>';
      return;
    }

    const range = RANGES[currentRange] || RANGES[DEFAULT_RANGE];
    const since = new Date(Date.now() - range.ms).toISOString();

    const [invRes, historyRes] = await Promise.all([
      db.from('inventory').select('id, name, type, hostname, ip_address, location').eq('id', inventoryId).maybeSingle(),
      db.from('monitor_status')
        .select('is_up, latency_ms, error, checked_at')
        .eq('inventory_id', inventoryId)
        .gte('checked_at', since)
        .order('checked_at', { ascending: true })
        .limit(1000),
    ]);

    if (invRes.error || !invRes.data) {
      body.innerHTML = `<p class="error">Gerät nicht gefunden${invRes.error ? `: ${escapeHtml(invRes.error.message)}` : ''}</p>`;
      return;
    }

    const device = invRes.data;
    const history = historyRes.data || [];

    // Stats berechnen
    const total = history.length;
    const upCount = history.filter((h) => h.is_up).length;
    const uptimePct = total > 0 ? (upCount / total) * 100 : null;
    const latencies = history.filter((h) => h.is_up && h.latency_ms != null).map((h) => Number(h.latency_ms));
    const avgLatency = latencies.length ? latencies.reduce((a, b) => a + b, 0) / latencies.length : null;
    const maxLatency = latencies.length ? Math.max(...latencies) : null;
    const latest = history.length ? history[history.length - 1] : null;
    const stale = latest ? (Date.now() - new Date(latest.checked_at).getTime()) / 1000 : 999999;

    // Chart-Punkte
    const chartPoints = history.map((h) => ({
      t: h.checked_at,
      up: h.is_up,
      latency: h.latency_ms,
    }));

    const rangeButtons = Object.keys(RANGES).map((k) => `
      <button data-range="${k}" class="${k === currentRange ? 'active' : ''}">${k}</button>
    `).join('');

    body.innerHTML = `
      <div class="toolbar">
        <header class="page-header">
          <h1>${escapeHtml(device.name)}</h1>
          <p>${escapeHtml(device.type || '–')} · ${escapeHtml(device.location || 'kein Standort')}</p>
        </header>
        <div class="toolbar-actions">
          <button class="btn btn-ghost" id="mon-export">${iconDownload()} CSV</button>
          <div class="range-selector" id="range-sel">${rangeButtons}</div>
        </div>
      </div>

      <section class="card">
        <div class="detail-grid">
          <div class="detail-field">
            <span class="form-label">Hostname</span>
            <span class="value mono">${escapeHtml(device.hostname || '–')}</span>
          </div>
          <div class="detail-field">
            <span class="form-label">IP-Adresse</span>
            <span class="value mono">${escapeHtml(device.ip_address || '–')}</span>
          </div>
          <div class="detail-field">
            <span class="form-label">Aktueller Status</span>
            <span class="value">${statusDot(latest ? latest.is_up : null, stale)}</span>
          </div>
          <div class="detail-field">
            <span class="form-label">Letzter Check</span>
            <span class="value mono">${escapeHtml(latest ? formatRelative(latest.checked_at) : 'nie')}</span>
          </div>
        </div>
      </section>

      <div class="stat-grid" style="margin-top: var(--sp-4);">
        ${statCard(`Uptime · ${range.label}`, uptimePct === null ? '–' : uptimePct.toFixed(1) + ' %', uptimePct === null ? '' : (uptimePct >= 99 ? 'success' : uptimePct >= 95 ? 'warning' : 'danger'))}
        ${statCard('Ø Latenz', avgLatency === null ? '–' : formatLatency(avgLatency), 'accent')}
        ${statCard('Max Latenz', maxLatency === null ? '–' : formatLatency(maxLatency), '')}
        ${statCard('Checks', String(total), '')}
      </div>

      <div class="section-heading" style="margin-top: var(--sp-6);">
        <h2>Latenz-Verlauf</h2>
      </div>
      <section class="card">
        ${renderLatencyChart(chartPoints)}
      </section>

      <div class="section-heading">
        <h2>Letzte Checks</h2>
      </div>
      <section class="card">
        ${history.length === 0
          ? '<p class="muted">Noch keine Checks im gewählten Zeitraum.</p>'
          : `<table class="data-table">
              <thead>
                <tr>
                  <th>Zeitpunkt</th>
                  <th>Status</th>
                  <th>Latenz</th>
                  <th>Fehler</th>
                </tr>
              </thead>
              <tbody>
                ${history.slice().reverse().slice(0, 20).map((h) => `
                  <tr>
                    <td class="mono">${escapeHtml(formatDateTime(h.checked_at))}</td>
                    <td>${statusDot(h.is_up, 0)}</td>
                    <td class="mono">${escapeHtml(formatLatency(h.latency_ms))}</td>
                    <td class="mono">${escapeHtml(h.error || '')}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
            <p class="table-footer mono">Zeige ${Math.min(20, history.length)} von ${history.length} Checks</p>`
        }
      </section>
    `;

    // Range-Buttons
    body.querySelectorAll('#range-sel button').forEach((btn) => {
      btn.addEventListener('click', () => {
        const r = btn.getAttribute('data-range');
        if (r && RANGES[r] && r !== currentRange) {
          currentRange = r;
          loadDetail(container, inventoryId);
        }
      });
    });

    // CSV-Export
    const exportBtn = body.querySelector('#mon-export');
    if (exportBtn) {
      exportBtn.addEventListener('click', () => exportHistoryCsv(history, device.name));
    }
  }

  // ---------- Entry ----------
  window.AdminShell.modules.monitor = async function render(container) {
    clearRefresh();
    const id = parseInventoryIdFromHash();
    if (id) await renderDetail(container, id);
    else await renderList(container);
  };
})();
