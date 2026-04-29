(function () {
  'use strict';

  window.AdminShell = window.AdminShell || { modules: {} };
  const { escapeHtml, icons, csvCell, downloadCsv, bindDialogEscape } = window.AdminShell.util;

  const DEVICE_TYPES = ['Firewall', 'Switch', 'Router', 'Access Point', 'Host', 'Storage', 'Drucker', 'Sonstiges'];
  const STATUSES = ['online', 'offline', 'warning'];

  // Module-level Timer, damit wir ihn beim Modul-Wechsel aufräumen können (#3 aus Audit).
  let searchTimer = null;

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

  async function exportCsv() {
    const db = window.AdminShell.db;
    const { data, error } = await db.from('inventory')
      .select('name, type, hostname, ip_address, mac_address, location, status, notes, created_at')
      .order('name');
    if (error) {
      window.AdminShell.toast('Export fehlgeschlagen: ' + error.message, 'error');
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
    bindDialogEscape(dialog);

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

    const rows = data.map((row) => {
      const isOnline = (row.status || '').toLowerCase() === 'online';
      return `
      <tr data-id="${escapeHtml(row.id)}">
        <td>${escapeHtml(row.name)}</td>
        <td>${escapeHtml(row.type)}</td>
        <td class="mono">${escapeHtml(row.hostname)}</td>
        <td class="mono">${escapeHtml(row.ip_address)}</td>
        <td>${escapeHtml(row.location)}</td>
        <td><button class="btn btn-sm ${isOnline ? 'btn-success' : 'btn-danger'}" data-toggle="${escapeHtml(row.id)}" data-status="${row.status}">${isOnline ? 'Online' : 'Offline'}</button></td>
        <td>
          <span class="row-actions">
            <button class="btn btn-ghost btn-icon" data-edit="${escapeHtml(row.id)}" aria-label="Bearbeiten">${icons.pencil()}</button>
            <button class="btn btn-danger btn-icon" data-delete="${escapeHtml(row.id)}" aria-label="Löschen">${icons.trash()}</button>
          </span>
        </td>
      </tr>
    `}).join('');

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

    // Toggle online/offline
    body.querySelectorAll('[data-toggle]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-toggle');
        const device = data.find((d) => d.id === id);
        const currentStatus = (device?.status || 'online').toLowerCase() === 'online' ? 'offline' : 'online';
        const db = window.AdminShell.db;
        try {
          await db.from('inventory').update({ status: currentStatus }).eq('id', id);
          window.AdminShell.toast(`"${device.name}" jetzt ${currentStatus}`, 'success');
          loadAndRender(container);
        } catch (err) {
          window.AdminShell.toast('Fehler: ' + err.message, 'error');
        }
      });
    });
  }

  window.AdminShell.modules.inventory = async function render(container) {
    // Pending Timer aus vorheriger Inventar-Session aufräumen (#3 aus Audit)
    if (searchTimer) {
      clearTimeout(searchTimer);
      searchTimer = null;
    }

    container.innerHTML = `
      <div class="toolbar">
        <header class="page-header">
          <h1>IT-Inventar</h1>
          <p>Alle Geräte, Lizenzen und Assets an einem Ort.</p>
        </header>
        <div class="toolbar-actions">
          <button class="btn btn-ghost" id="inv-export">${icons.download()} CSV</button>
          <button class="btn btn-primary" id="inv-add">${icons.plus()} Neues Gerät</button>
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
    searchInp.addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        if (!container.isConnected) return;  // #3: nicht mehr feuern wenn Modul weg ist
        state.search = searchInp.value.trim();
        loadAndRender(container);
      }, 250);
    });

    await loadAndRender(container);
  };
})();
