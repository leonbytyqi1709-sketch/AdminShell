(function () {
  'use strict';

  window.AdminShell = window.AdminShell || { modules: {} };

  const DEVICE_TYPES = ['Firewall', 'Switch', 'Router', 'Access Point', 'Host', 'Storage', 'Drucker', 'Sonstiges'];
  const STATUSES = ['online', 'offline', 'warning'];

  function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function renderStatus(status) {
    const normalized = (status || '').toLowerCase();
    const label = status ? escapeHtml(status) : 'unbekannt';
    const cls = STATUSES.includes(normalized) ? normalized : 'unknown';
    return `
      <span class="status">
        <span class="status-dot ${cls}" aria-hidden="true"></span>
        ${label}
      </span>
    `;
  }

  function iconPencil() {
    return `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M11.5 2.5l2 2L5 13H3v-2l8.5-8.5z"/></svg>`;
  }

  function iconTrash() {
    return `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5a1 1 0 001 .5h4.6a1 1 0 001-.5L12 4"/></svg>`;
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
    const { data, error } = await db.from('inventory')
      .select('name, type, hostname, ip_address, mac_address, location, status, notes, created_at')
      .order('name');
    if (error) {
      window.alert('Export fehlgeschlagen: ' + error.message);
      return;
    }
    const headers = ['Name', 'Typ', 'Hostname', 'IP-Adresse', 'MAC-Adresse', 'Standort', 'Status', 'Notizen', 'Angelegt am'];
    const lines = [headers.map(csvCell).join(',')];
    for (const r of data || []) {
      lines.push([
        csvCell(r.name),
        csvCell(r.type),
        csvCell(r.hostname),
        csvCell(r.ip_address),
        csvCell(r.mac_address),
        csvCell(r.location),
        csvCell(r.status),
        csvCell(r.notes),
        csvCell(r.created_at),
      ].join(','));
    }
    const stamp = new Date().toISOString().slice(0, 10);
    downloadCsv(`inventar-${stamp}.csv`, lines.join('\n'));
  }

  function buildDialog(device) {
    const isEdit = !!device;
    const d = device || {};

    const typeOptions = DEVICE_TYPES
      .map((t) => `<option value="${escapeHtml(t)}" ${d.type === t ? 'selected' : ''}>${escapeHtml(t)}</option>`)
      .join('');

    const statusOptions = STATUSES
      .map((s) => `<option value="${s}" ${d.status === s ? 'selected' : ''}>${s}</option>`)
      .join('');

    return `
      <dialog class="dialog" id="device-dialog">
        <form id="device-form">
          <div class="dialog-header">
            <h2>${isEdit ? 'Gerät bearbeiten' : 'Neues Gerät'}</h2>
            <button type="button" class="btn btn-ghost btn-icon" data-action="close" aria-label="Schließen">×</button>
          </div>
          <div class="dialog-body">
            <div class="form-grid">
              <div class="form-field full">
                <label class="form-label" for="f-name">Name</label>
                <input class="form-input" id="f-name" name="name" type="text" required value="${escapeHtml(d.name)}" autofocus />
              </div>
              <div class="form-field">
                <label class="form-label" for="f-type">Typ</label>
                <select class="form-select" id="f-type" name="type">
                  <option value="">–</option>
                  ${typeOptions}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label" for="f-status">Status</label>
                <select class="form-select" id="f-status" name="status">
                  ${statusOptions}
                </select>
              </div>
              <div class="form-field">
                <label class="form-label" for="f-hostname">Hostname</label>
                <input class="form-input mono" id="f-hostname" name="hostname" type="text" value="${escapeHtml(d.hostname)}" />
              </div>
              <div class="form-field">
                <label class="form-label" for="f-ip">IP-Adresse</label>
                <input class="form-input mono" id="f-ip" name="ip_address" type="text" value="${escapeHtml(d.ip_address)}" />
              </div>
              <div class="form-field">
                <label class="form-label" for="f-mac">MAC-Adresse</label>
                <input class="form-input mono" id="f-mac" name="mac_address" type="text" value="${escapeHtml(d.mac_address)}" />
              </div>
              <div class="form-field">
                <label class="form-label" for="f-location">Standort</label>
                <input class="form-input" id="f-location" name="location" type="text" value="${escapeHtml(d.location)}" />
              </div>
              <div class="form-field full">
                <label class="form-label" for="f-notes">Notizen</label>
                <textarea class="form-textarea" id="f-notes" name="notes">${escapeHtml(d.notes)}</textarea>
              </div>
            </div>
            <p class="error" id="form-error" style="display:none; margin-top: var(--sp-3);"></p>
          </div>
          <div class="dialog-footer">
            <button type="button" class="btn btn-ghost" data-action="close">Abbrechen</button>
            <button type="submit" class="btn btn-primary">${isEdit ? 'Speichern' : 'Anlegen'}</button>
          </div>
        </form>
      </dialog>
    `;
  }

  async function openDialog(container, device, onDone) {
    const existing = document.getElementById('device-dialog');
    if (existing) existing.remove();

    container.insertAdjacentHTML('beforeend', buildDialog(device));
    const dialog = document.getElementById('device-dialog');
    const form = dialog.querySelector('#device-form');
    const errEl = dialog.querySelector('#form-error');

    dialog.querySelectorAll('[data-action="close"]').forEach((el) => {
      el.addEventListener('click', () => dialog.close());
    });

    dialog.addEventListener('close', () => dialog.remove());

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      errEl.style.display = 'none';

      const fd = new FormData(form);
      const payload = {
        name: (fd.get('name') || '').trim(),
        type: (fd.get('type') || '').trim() || null,
        hostname: (fd.get('hostname') || '').trim() || null,
        ip_address: (fd.get('ip_address') || '').trim() || null,
        mac_address: (fd.get('mac_address') || '').trim() || null,
        location: (fd.get('location') || '').trim() || null,
        status: (fd.get('status') || '').trim() || 'online',
        notes: (fd.get('notes') || '').trim() || null,
      };

      if (!payload.name) {
        errEl.textContent = 'Name ist Pflicht.';
        errEl.style.display = 'block';
        return;
      }

      const db = window.AdminShell.db;
      try {
        if (device && device.id) {
          payload.updated_at = new Date().toISOString();
          const { error } = await db.from('inventory').update(payload).eq('id', device.id);
          if (error) throw error;
          window.AdminShell.toast(`"${payload.name}" aktualisiert`, 'success');
        } else {
          const { error } = await db.from('inventory').insert(payload);
          if (error) throw error;
          window.AdminShell.toast(`"${payload.name}" angelegt`, 'success');
        }
        dialog.close();
        onDone();
      } catch (err) {
        errEl.textContent = 'Speichern fehlgeschlagen: ' + (err.message || err);
        errEl.style.display = 'block';
      }
    });

    dialog.showModal();
  }

  const state = {
    search: '',
    sortKey: 'name',
    sortDir: 'asc',
  };

  function sortIcon(key) {
    if (state.sortKey !== key) return '<span class="sort-indicator">⇅</span>';
    return `<span class="sort-indicator active">${state.sortDir === 'asc' ? '↑' : '↓'}</span>`;
  }

  async function deleteDevice(id, name) {
    const ok = await window.AdminShell.confirm(
      `"${name}" wirklich löschen?`,
      { title: 'Gerät löschen', confirmLabel: 'Löschen', danger: true }
    );
    if (!ok) return false;
    const db = window.AdminShell.db;
    const { error } = await db.from('inventory').delete().eq('id', id);
    if (error) {
      window.AdminShell.toast('Löschen fehlgeschlagen: ' + error.message, 'error');
      return false;
    }
    window.AdminShell.toast(`"${name}" gelöscht`, 'success');
    return true;
  }

  async function loadAndRender(container) {
    const body = container.querySelector('#inv-body');
    body.innerHTML = window.AdminShell.skeletonTable(5, 7);

    const db = window.AdminShell && window.AdminShell.db;
    if (!db) {
      body.innerHTML = '<p class="error">Supabase-Client nicht verbunden. Prüfe <code>supabase.js</code>.</p>';
      return;
    }

    let query = db
      .from('inventory')
      .select('id, name, type, hostname, ip_address, mac_address, location, status, notes')
      .order(state.sortKey, { ascending: state.sortDir === 'asc' });

    if (state.search) {
      const q = state.search.replace(/[%,]/g, '');
      query = query.or(
        `name.ilike.%${q}%,hostname.ilike.%${q}%,ip_address.ilike.%${q}%,location.ilike.%${q}%,type.ilike.%${q}%`
      );
    }

    const { data, error } = await query;

    if (error) {
      body.innerHTML = `<p class="error">Fehler beim Laden: ${escapeHtml(error.message)}</p>`;
      return;
    }

    if (!data || data.length === 0) {
      if (state.search) {
        body.innerHTML = `<div class="empty-state"><p>Keine Treffer für "<strong>${escapeHtml(state.search)}</strong>".</p></div>`;
      } else {
        body.innerHTML = `
          <div class="empty-state">
            <p>Noch keine Geräte erfasst.</p>
            <p class="meta">Leg oben rechts dein erstes Gerät an. Sobald Geräte eine IP-Adresse haben, tauchen sie im <a href="#/monitor">Netzwerk-Monitor</a> auf.</p>
          </div>
        `;
      }
      return;
    }

    const rows = data.map((row) => `
      <tr data-id="${escapeHtml(row.id)}">
        <td>${escapeHtml(row.name)}</td>
        <td>${escapeHtml(row.type)}</td>
        <td class="mono">${escapeHtml(row.hostname)}</td>
        <td class="mono">${escapeHtml(row.ip_address)}</td>
        <td>${escapeHtml(row.location)}</td>
        <td>${renderStatus(row.status)}</td>
        <td>
          <span class="row-actions">
            <button class="btn btn-ghost btn-icon" data-edit="${escapeHtml(row.id)}" aria-label="Bearbeiten">${iconPencil()}</button>
            <button class="btn btn-danger btn-icon" data-delete="${escapeHtml(row.id)}" aria-label="Löschen">${iconTrash()}</button>
          </span>
        </td>
      </tr>
    `).join('');

    body.innerHTML = `
      <table class="data-table">
        <thead>
          <tr>
            <th class="sortable" data-sort="name">Name ${sortIcon('name')}</th>
            <th class="sortable" data-sort="type">Typ ${sortIcon('type')}</th>
            <th class="sortable" data-sort="hostname">Hostname ${sortIcon('hostname')}</th>
            <th class="sortable" data-sort="ip_address">IP-Adresse ${sortIcon('ip_address')}</th>
            <th class="sortable" data-sort="location">Standort ${sortIcon('location')}</th>
            <th class="sortable" data-sort="status">Status ${sortIcon('status')}</th>
            <th style="width: 80px"></th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
      <p class="table-footer mono">${data.length} Einträge</p>
    `;

    body.querySelectorAll('th[data-sort]').forEach((th) => {
      th.addEventListener('click', () => {
        const k = th.getAttribute('data-sort');
        if (state.sortKey === k) {
          state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
        } else {
          state.sortKey = k;
          state.sortDir = 'asc';
        }
        loadAndRender(container);
      });
    });

    // Event-Handler für Edit/Delete
    body.querySelectorAll('[data-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-edit');
        const device = data.find((d) => d.id === id);
        openDialog(container, device, () => loadAndRender(container));
      });
    });

    body.querySelectorAll('[data-delete]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-delete');
        const device = data.find((d) => d.id === id);
        const ok = await deleteDevice(id, device ? device.name : 'Eintrag');
        if (ok) loadAndRender(container);
      });
    });
  }

  window.AdminShell.modules.inventory = async function render(container) {
    container.innerHTML = `
      <div class="toolbar">
        <header class="page-header">
          <h1>IT-Inventar</h1>
          <p>Alle Geräte, Lizenzen und Assets an einem Ort.</p>
        </header>
        <div class="toolbar-actions">
          <button class="btn btn-ghost" id="inv-export">${iconDownload()} CSV</button>
          <button class="btn btn-primary" id="inv-add">${iconPlus()} Neues Gerät</button>
        </div>
      </div>
      <section class="card">
        <div class="filters">
          <input class="form-input" id="inv-search" type="text" placeholder="Suche in Name, Hostname, IP, Standort, Typ…" value="${escapeHtml(state.search)}" />
        </div>
        <div id="inv-body"></div>
      </section>
    `;

    container.querySelector('#inv-add').addEventListener('click', () => {
      openDialog(container, null, () => loadAndRender(container));
    });
    container.querySelector('#inv-export').addEventListener('click', exportCsv);

    const searchInp = container.querySelector('#inv-search');
    let searchTimer = null;
    searchInp.addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        state.search = searchInp.value.trim();
        loadAndRender(container);
      }, 250);
    });

    await loadAndRender(container);
  };
})();
