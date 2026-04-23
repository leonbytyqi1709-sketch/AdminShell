(function () {
  'use strict';

  window.AdminShell = window.AdminShell || { modules: {} };

  const LEVELS = ['debug', 'info', 'warning', 'error', 'critical'];
  const PAGE_SIZE = 100;

  function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatAbsolute(iso) {
    if (!iso) return '–';
    const d = new Date(iso);
    return d.toLocaleString('de-DE', {
      day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit'
    });
  }

  function formatRelative(iso) {
    if (!iso) return '–';
    const diff = Date.now() - new Date(iso).getTime();
    const sec = Math.floor(diff / 1000);
    if (sec < 60) return `vor ${sec}s`;
    const min = Math.floor(sec / 60);
    if (min < 60) return `vor ${min} Min.`;
    const hrs = Math.floor(min / 60);
    if (hrs < 24) return `vor ${hrs} Std.`;
    const days = Math.floor(hrs / 24);
    return `vor ${days} Tagen`;
  }

  function iconPlus() {
    return `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M8 3v10M3 8h10"/></svg>`;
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

  async function exportCsv() {
    const db = window.AdminShell.db;
    let query = db.from('logs')
      .select('timestamp, level, source, hostname, message')
      .order('timestamp', { ascending: false })
      .limit(5000);
    if (state.level) query = query.eq('level', state.level);
    if (state.source) query = query.eq('source', state.source);
    if (state.search) query = query.ilike('message', `%${state.search}%`);

    const { data, error } = await query;
    if (error) {
      window.alert('Export fehlgeschlagen: ' + error.message);
      return;
    }
    const headers = ['Zeitpunkt', 'Level', 'Quelle', 'Host', 'Meldung'];
    const lines = [headers.map(csvCell).join(',')];
    for (const r of data || []) {
      lines.push([
        csvCell(r.timestamp),
        csvCell(r.level),
        csvCell(r.source),
        csvCell(r.hostname),
        csvCell(r.message),
      ].join(','));
    }
    const stamp = new Date().toISOString().slice(0, 10);
    downloadCsv(`logs-${stamp}.csv`, lines.join('\n'));
  }

  function levelPill(level) {
    const l = (level || '').toLowerCase();
    const cls = LEVELS.includes(l) ? l : 'debug';
    return `<span class="level-pill ${cls}">${escapeHtml(level || 'debug')}</span>`;
  }

  const RANGES = {
    '1h':  60 * 60 * 1000,
    '24h': 24 * 60 * 60 * 1000,
    '7d':  7 * 24 * 60 * 60 * 1000,
    'all': null,
  };

  const state = {
    level: '',
    source: '',
    search: '',
    range: '24h',
    sortKey: 'timestamp',
    sortDir: 'desc',
  };

  function sortIcon(key) {
    if (state.sortKey !== key) return '<span class="sort-indicator">⇅</span>';
    return `<span class="sort-indicator active">${state.sortDir === 'asc' ? '↑' : '↓'}</span>`;
  }

  function buildEntryDialog() {
    return `
      <dialog class="dialog" id="log-dialog">
        <form id="log-form">
          <div class="dialog-header">
            <h2>Neuer Log-Eintrag</h2>
            <button type="button" class="btn btn-ghost btn-icon" data-action="close" aria-label="Schließen">×</button>
          </div>
          <div class="dialog-body">
            <div class="form-grid">
              <div class="form-field">
                <label class="form-label" for="l-level">Level</label>
                <select class="form-select" id="l-level" name="level" required>
                  ${LEVELS.map((l) => `<option value="${l}" ${l === 'info' ? 'selected' : ''}>${l}</option>`).join('')}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label" for="l-source">Quelle</label>
                <input class="form-input mono" id="l-source" name="source" type="text" placeholder="z.B. systemd" />
              </div>
              <div class="form-field full">
                <label class="form-label" for="l-hostname">Hostname</label>
                <input class="form-input mono" id="l-hostname" name="hostname" type="text" />
              </div>
              <div class="form-field full">
                <label class="form-label" for="l-message">Meldung</label>
                <textarea class="form-textarea" id="l-message" name="message" required></textarea>
              </div>
            </div>
            <p class="error" id="log-error" style="display:none; margin-top: var(--sp-3);"></p>
          </div>
          <div class="dialog-footer">
            <button type="button" class="btn btn-ghost" data-action="close">Abbrechen</button>
            <button type="submit" class="btn btn-primary">Anlegen</button>
          </div>
        </form>
      </dialog>
    `;
  }

  function openEntryDialog(container, onDone) {
    const existing = document.getElementById('log-dialog');
    if (existing) existing.remove();
    container.insertAdjacentHTML('beforeend', buildEntryDialog());
    const dialog = document.getElementById('log-dialog');
    const form = dialog.querySelector('#log-form');
    const errEl = dialog.querySelector('#log-error');

    dialog.querySelectorAll('[data-action="close"]').forEach((el) => {
      el.addEventListener('click', () => dialog.close());
    });
    dialog.addEventListener('close', () => dialog.remove());

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      errEl.style.display = 'none';
      const fd = new FormData(form);
      const payload = {
        level: fd.get('level') || 'info',
        source: (fd.get('source') || '').trim() || null,
        hostname: (fd.get('hostname') || '').trim() || null,
        message: (fd.get('message') || '').trim(),
      };
      if (!payload.message) {
        errEl.textContent = 'Meldung ist Pflicht.';
        errEl.style.display = 'block';
        return;
      }
      const db = window.AdminShell.db;
      try {
        const { error } = await db.from('logs').insert(payload);
        if (error) throw error;
        window.AdminShell.toast('Log-Eintrag angelegt', 'success');
        dialog.close();
        onDone();
      } catch (err) {
        errEl.textContent = 'Speichern fehlgeschlagen: ' + (err.message || err);
        errEl.style.display = 'block';
      }
    });

    dialog.showModal();
  }

  async function loadAndRender(container) {
    const body = container.querySelector('#log-body');
    body.innerHTML = window.AdminShell.skeletonTable(6, 5);

    const db = window.AdminShell && window.AdminShell.db;
    if (!db) {
      body.innerHTML = '<p class="error">Supabase-Client nicht verbunden.</p>';
      return;
    }

    let query = db
      .from('logs')
      .select('id, timestamp, level, source, hostname, message')
      .order(state.sortKey, { ascending: state.sortDir === 'asc' })
      .limit(PAGE_SIZE);

    if (state.level) query = query.eq('level', state.level);
    if (state.source) query = query.eq('source', state.source);
    if (state.search) query = query.ilike('message', `%${state.search}%`);
    if (state.range && state.range !== 'all' && RANGES[state.range]) {
      const since = new Date(Date.now() - RANGES[state.range]).toISOString();
      query = query.gte('timestamp', since);
    }

    const { data, error } = await query;

    if (error) {
      body.innerHTML = `<p class="error">Fehler: ${escapeHtml(error.message)}</p>`;
      return;
    }
    if (!data || data.length === 0) {
      const hasFilters = state.level || state.source || state.search;
      if (hasFilters) {
        body.innerHTML = '<p class="muted">Keine Logs für die aktiven Filter.</p>';
      } else {
        body.innerHTML = `
          <div class="empty-state">
            <p>Noch keine Log-Einträge.</p>
            <p class="meta">Trag manuell über <strong>+ Neuer Eintrag</strong> einen Log an, oder stream echte Logs mit <code>python log_tailer.py --file … --source …</code> aus <code>admin-shell/python</code>.</p>
          </div>
        `;
      }
      return;
    }

    body.innerHTML = `
      <table class="data-table">
        <thead>
          <tr>
            <th class="sortable" data-sort="timestamp" style="width: 160px;">Zeitpunkt ${sortIcon('timestamp')}</th>
            <th class="sortable" data-sort="level" style="width: 90px;">Level ${sortIcon('level')}</th>
            <th class="sortable" data-sort="source" style="width: 140px;">Quelle ${sortIcon('source')}</th>
            <th class="sortable" data-sort="hostname" style="width: 120px;">Host ${sortIcon('hostname')}</th>
            <th>Meldung</th>
          </tr>
        </thead>
        <tbody>
          ${data.map((l) => `
            <tr>
              <td class="mono" title="${escapeHtml(l.timestamp)}">${escapeHtml(formatAbsolute(l.timestamp))}<br/><span class="meta" style="color: var(--text-tertiary); font-size: 11px;">${escapeHtml(formatRelative(l.timestamp))}</span></td>
              <td>${levelPill(l.level)}</td>
              <td class="mono">${escapeHtml(l.source || '–')}</td>
              <td class="mono">${escapeHtml(l.hostname || '–')}</td>
              <td><div class="log-message">${escapeHtml(l.message)}</div></td>
            </tr>
          `).join('')}
        </tbody>
      </table>
      <p class="table-footer mono">${data.length} Einträge${data.length === PAGE_SIZE ? ' (Limit erreicht, ältere filtern)' : ''}</p>
    `;

    body.querySelectorAll('th[data-sort]').forEach((th) => {
      th.addEventListener('click', () => {
        const k = th.getAttribute('data-sort');
        if (state.sortKey === k) {
          state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
        } else {
          state.sortKey = k;
          state.sortDir = k === 'timestamp' ? 'desc' : 'asc';
        }
        loadAndRender(container);
      });
    });
  }

  async function populateSourceFilter(select) {
    const db = window.AdminShell.db;
    const { data } = await db.from('logs').select('source').not('source', 'is', null);
    const unique = Array.from(new Set((data || []).map((r) => r.source).filter(Boolean))).sort();
    select.innerHTML = '<option value="">Alle Quellen</option>' +
      unique.map((s) => `<option value="${escapeHtml(s)}" ${state.source === s ? 'selected' : ''}>${escapeHtml(s)}</option>`).join('');
  }

  window.AdminShell.modules.logs = async function render(container) {
    container.innerHTML = `
      <div class="toolbar">
        <header class="page-header">
          <h1>Log-Analyse</h1>
          <p>Zentrale Auswertung deiner System-Logs.</p>
        </header>
        <div class="toolbar-actions">
          <button class="btn btn-ghost" id="log-export">${iconDownload()} CSV</button>
          <button class="btn btn-primary" id="log-add">${iconPlus()} Neuer Eintrag</button>
        </div>
      </div>

      <section class="card">
        <div class="filters">
          <span class="filters-label">Zeitraum</span>
          <div class="range-selector" id="f-range">
            ${Object.keys(RANGES).map((k) => `<button data-range="${k}" class="${state.range === k ? 'active' : ''}">${k === 'all' ? 'Alle' : k}</button>`).join('')}
          </div>
          <span class="filters-label">Level</span>
          <select class="form-select" id="f-level">
            <option value="">Alle</option>
            ${LEVELS.map((l) => `<option value="${l}" ${state.level === l ? 'selected' : ''}>${l}</option>`).join('')}
          </select>
          <span class="filters-label">Quelle</span>
          <select class="form-select" id="f-source">
            <option value="">Alle Quellen</option>
          </select>
          <input class="form-input" id="f-search" type="text" placeholder="In Meldung suchen…" value="${escapeHtml(state.search)}" />
        </div>
        <div id="log-body"></div>
      </section>
    `;

    const levelSel = container.querySelector('#f-level');
    const sourceSel = container.querySelector('#f-source');
    const searchInp = container.querySelector('#f-search');
    const rangeDiv = container.querySelector('#f-range');

    await populateSourceFilter(sourceSel);

    rangeDiv.querySelectorAll('button').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.range = btn.getAttribute('data-range');
        rangeDiv.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn));
        loadAndRender(container);
      });
    });

    levelSel.addEventListener('change', () => {
      state.level = levelSel.value;
      loadAndRender(container);
    });
    sourceSel.addEventListener('change', () => {
      state.source = sourceSel.value;
      loadAndRender(container);
    });

    let searchTimer = null;
    searchInp.addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        state.search = searchInp.value.trim();
        loadAndRender(container);
      }, 300);
    });

    container.querySelector('#log-add').addEventListener('click', () => {
      openEntryDialog(container, () => {
        populateSourceFilter(sourceSel);
        loadAndRender(container);
      });
    });
    container.querySelector('#log-export').addEventListener('click', exportCsv);

    await loadAndRender(container);
  };
})();
