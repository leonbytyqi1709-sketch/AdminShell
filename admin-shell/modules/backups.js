(function () {
  'use strict';

  window.AdminShell = window.AdminShell || { modules: {} };
  const {
    escapeHtml, formatRelative, formatAbsolute, formatBytes, formatDuration,
    csvCell, downloadCsv, icons, bindDialogEscape,
  } = window.AdminShell.util;

  const RUN_STATUSES = ['success', 'failed', 'running'];

  function renderStatus(status) {
    const normalized = (status || '').toLowerCase();
    const label = status ? escapeHtml(status) : '–';
    const cls = RUN_STATUSES.includes(normalized) ? normalized : 'unknown';
    return `
      <span class="status">
        <span class="status-dot ${cls}" aria-hidden="true"></span>
        ${label}
      </span>
    `;
  }

  function renderBackupChart(runs) {
    if (!runs || runs.length < 2) {
      return '';
    }

    // Gruppiere nach Tagen
    const byDay = {};
    for (const r of runs) {
      const day = (r.started_at || '').slice(0, 10);
      if (!byDay[day]) {
        byDay[day] = { success: 0, failed: 0, total: 0 };
      }
      const status = (r.status || '').toLowerCase();
      if (status === 'success') byDay[day].success++;
      else if (status === 'failed') byDay[day].failed++;
      byDay[day].total++;
    }

    const days = Object.keys(byDay).sort().slice(-14); // Letzte 14 Tage
    if (days.length === 0) return '';

    const width = 600;
    const height = 120;
    const padL = 40, padR = 10, padT = 10, padB = 20;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    const maxVal = Math.max(...days.map((d) => byDay[d].total), 1);

    // Bars
    const barW = plotW / days.length;
    const bars = days.map((day, i) => {
      const h = byDay[day];
      const successH = (h.success / maxVal) * plotH;
      const failedH = (h.failed / maxVal) * plotH;
      const x = padL + i * barW;
      return `
        <rect x="${x + 2}" y="${padT + plotH - successH}" width="${barW - 4}" height="${successH}" class="bar-success" fill="var(--success)" opacity="0.8"/>
        <rect x="${x + 2}" y="${padT}" width="${barW - 4}" height="${Math.max(failedH, 2)}" fill="var(--danger)" opacity="0.8"/>
      `;
    }).join('');

    // X-Achse Labels (nur einige)
    const labels = days.filter((_, i) => i % Math.ceil(days.length / 7) === 0).map((day, i) => {
      const x = padL + i * barW * Math.ceil(days.length / 7);
      return `<text x="${x}" y="${height - 4}" class="chart-label" font-size="10">${day.slice(5)}</text>`;
    }).join('');

    // Legende
    const legend = `
      <text x="${padL}" y="${padT - 2}" font-size="10" fill="var(--text-tertiary)">Letzte ${days.length} Tage</text>
      <rect x="${width - 80}" y="${padT - 8}" width="10" height="10" fill="var(--success)" opacity="0.8"/>
      <text x="${width - 66}" y="${padT}" font-size="10">OK</text>
      <rect x="${width - 40}" y="${padT - 8}" width="10" height="10" fill="var(--danger)" opacity="0.8"/>
      <text x="${width - 26}" y="${padT}" font-size="10">Fail</text>
    `;

    return `
      <svg class="backup-chart" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none">
        ${legend}
        ${bars}
        <line x1="${padL}" y1="${padT + plotH}" x2="${width - padR}" y2="${padT + plotH}" stroke="var(--border)"/>
      </svg>
    `;
  }

  const listState = {
    sortKey: 'name',
    sortDir: 'asc',
  };

  function sortIcon(key) {
    if (listState.sortKey !== key) return '<span class="sort-indicator">⇅</span>';
    return `<span class="sort-indicator active">${listState.sortDir === 'asc' ? '↑' : '↓'}</span>`;
  }

  async function exportJobsCsv() {
    const db = window.AdminShell.db;
    const { data, error } = await db.from('backup_jobs')
      .select('name, source, destination, schedule, last_run_at, last_status, last_size_bytes, enabled, notes')
      .order('name');
    if (error) {
      window.AdminShell.toast('Export fehlgeschlagen: ' + error.message, 'error');
      return;
    }
    const headers = ['Name', 'Quelle', 'Ziel', 'Zeitplan', 'Letzter Lauf', 'Status', 'Größe (Bytes)', 'Aktiv', 'Notizen'];
    const lines = [headers.map(csvCell).join(',')];
    for (const r of data || []) {
      lines.push([
        csvCell(r.name), csvCell(r.source), csvCell(r.destination), csvCell(r.schedule),
        csvCell(r.last_run_at), csvCell(r.last_status), csvCell(r.last_size_bytes),
        csvCell(r.enabled), csvCell(r.notes),
      ].join(','));
    }
    const stamp = new Date().toISOString().slice(0, 10);
    downloadCsv(`backup-jobs-${stamp}.csv`, lines.join('\n'));
  }

  async function exportRunsCsv(jobId, jobName) {
    const db = window.AdminShell.db;
    const { data, error } = await db.from('backup_runs')
      .select('started_at, finished_at, status, size_bytes, message')
      .eq('job_id', jobId)
      .order('started_at', { ascending: false });
    if (error) {
      window.AdminShell.toast('Export fehlgeschlagen: ' + error.message, 'error');
      return;
    }
    const headers = ['Start', 'Ende', 'Status', 'Größe (Bytes)', 'Meldung'];
    const lines = [headers.map(csvCell).join(',')];
    for (const r of data || []) {
      lines.push([csvCell(r.started_at), csvCell(r.finished_at), csvCell(r.status), csvCell(r.size_bytes), csvCell(r.message)].join(','));
    }
    const stamp = new Date().toISOString().slice(0, 10);
    const safe = (jobName || 'job').replace(/[^\w\-]+/g, '_').toLowerCase();
    downloadCsv(`backup-runs-${safe}-${stamp}.csv`, lines.join('\n'));
  }

  function parseJobIdFromHash() {
    const hash = window.location.hash.replace(/^#\/?/, '');
    const parts = hash.split('/');
    return parts[1] || null;
  }

  // ---------- Dialogs ----------
  function buildJobDialog(job) {
    const isEdit = !!job;
    const j = job || {};

    return `
      <dialog class="dialog" id="backup-dialog">
        <form id="job-form">
          <div class="dialog-header">
            <h2>${isEdit ? 'Job bearbeiten' : 'Neuer Job'}</h2>
            <button type="button" class="btn btn-ghost btn-icon" data-action="close" aria-label="Schließen">×</button>
          </div>
          <div class="dialog-body">
            <div class="form-grid">
              <div class="form-field full">
                <label class="form-label" for="j-name">Name</label>
                <input class="form-input" id="j-name" name="name" type="text" required value="${escapeHtml(j.name)}" autofocus />
              </div>
              <div class="form-field">
                <label class="form-label" for="j-source">Quelle</label>
                <input class="form-input mono" id="j-source" name="source" type="text" value="${escapeHtml(j.source)}" />
              </div>
              <div class="form-field">
                <label class="form-label" for="j-dest">Ziel</label>
                <input class="form-input mono" id="j-dest" name="destination" type="text" value="${escapeHtml(j.destination)}" />
              </div>
              <div class="form-field full">
                <label class="form-label" for="j-schedule">Zeitplan</label>
                <input class="form-input" id="j-schedule" name="schedule" type="text" placeholder="z.B. Täglich 02:00" value="${escapeHtml(j.schedule)}" />
              </div>
              <div class="form-field full">
                <label class="form-label" for="j-notes">Notizen</label>
                <textarea class="form-textarea" id="j-notes" name="notes">${escapeHtml(j.notes)}</textarea>
              </div>
            </div>
            <p class="error" id="job-error" style="display:none; margin-top: var(--sp-3);"></p>
          </div>
          <div class="dialog-footer">
            <button type="button" class="btn btn-ghost" data-action="close">Abbrechen</button>
            <button type="submit" class="btn btn-primary">${isEdit ? 'Speichern' : 'Anlegen'}</button>
          </div>
        </form>
      </dialog>
    `;
  }

  function openJobDialog(container, job, onDone) {
    const existing = document.getElementById('backup-dialog');
    if (existing) existing.remove();
    container.insertAdjacentHTML('beforeend', buildJobDialog(job));
    const dialog = document.getElementById('backup-dialog');
    const form = dialog.querySelector('#job-form');
    const errEl = dialog.querySelector('#job-error');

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
        source: (fd.get('source') || '').trim() || null,
        destination: (fd.get('destination') || '').trim() || null,
        schedule: (fd.get('schedule') || '').trim() || null,
        notes: (fd.get('notes') || '').trim() || null,
      };
      if (!payload.name) {
        errEl.textContent = 'Name ist Pflicht.';
        errEl.style.display = 'block';
        return;
      }
      const db = window.AdminShell.db;
      try {
        if (job && job.id) {
          payload.updated_at = new Date().toISOString();
          const { error } = await db.from('backup_jobs').update(payload).eq('id', job.id);
          if (error) throw error;
          window.AdminShell.toast(`Job "${payload.name}" aktualisiert`, 'success');
        } else {
          const { error } = await db.from('backup_jobs').insert(payload);
          if (error) throw error;
          window.AdminShell.toast(`Job "${payload.name}" angelegt`, 'success');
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

  function buildRunDialog() {
    const now = new Date();
    const toLocal = (d) => {
      const pad = (n) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    };
    const localNow = toLocal(now);
    return `
      <dialog class="dialog" id="run-dialog">
        <form id="run-form">
          <div class="dialog-header">
            <h2>Lauf eintragen</h2>
            <button type="button" class="btn btn-ghost btn-icon" data-action="close" aria-label="Schließen">×</button>
          </div>
          <div class="dialog-body">
            <div class="form-grid">
              <div class="form-field">
                <label class="form-label" for="r-start">Start</label>
                <input class="form-input mono" id="r-start" name="started_at" type="datetime-local" value="${localNow}" required />
              </div>
              <div class="form-field">
                <label class="form-label" for="r-end">Ende</label>
                <input class="form-input mono" id="r-end" name="finished_at" type="datetime-local" value="${localNow}" />
              </div>
              <div class="form-field">
                <label class="form-label" for="r-status">Status</label>
                <select class="form-select" id="r-status" name="status" required>
                  <option value="success" selected>success</option>
                  <option value="failed">failed</option>
                  <option value="running">running</option>
                </select>
              </div>
              <div class="form-field">
                <label class="form-label" for="r-size">Größe (Bytes)</label>
                <input class="form-input mono" id="r-size" name="size_bytes" type="number" min="0" step="1" />
              </div>
              <div class="form-field full">
                <label class="form-label" for="r-msg">Meldung</label>
                <textarea class="form-textarea" id="r-msg" name="message" placeholder="Optional · z.B. Fehlertext oder Dateizahl"></textarea>
              </div>
            </div>
            <p class="error" id="run-error" style="display:none; margin-top: var(--sp-3);"></p>
          </div>
          <div class="dialog-footer">
            <button type="button" class="btn btn-ghost" data-action="close">Abbrechen</button>
            <button type="submit" class="btn btn-primary">Eintragen</button>
          </div>
        </form>
      </dialog>
    `;
  }

  function openRunDialog(container, jobId, onDone) {
    const existing = document.getElementById('run-dialog');
    if (existing) existing.remove();
    container.insertAdjacentHTML('beforeend', buildRunDialog());
    const dialog = document.getElementById('run-dialog');
    const form = dialog.querySelector('#run-form');
    const errEl = dialog.querySelector('#run-error');

    dialog.querySelectorAll('[data-action="close"]').forEach((el) => {
      el.addEventListener('click', () => dialog.close());
    });
    dialog.addEventListener('close', () => dialog.remove());
    bindDialogEscape(dialog);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      errEl.style.display = 'none';
      const fd = new FormData(form);
      const start = fd.get('started_at');
      const end = fd.get('finished_at');
      const size = fd.get('size_bytes');
      const status = (fd.get('status') || 'success').trim();

      const runPayload = {
        job_id: jobId,
        started_at: start ? new Date(start).toISOString() : new Date().toISOString(),
        finished_at: end ? new Date(end).toISOString() : null,
        status,
        size_bytes: size ? Number(size) : null,
        message: (fd.get('message') || '').trim() || null,
      };

      const db = window.AdminShell.db;
      try {
        const { error: runErr } = await db.from('backup_runs').insert(runPayload);
        if (runErr) throw runErr;

        // Denormalisierte Felder am Job aktualisieren, wenn dieser Lauf der neueste ist
        const { error: jobErr } = await db.from('backup_jobs').update({
          last_run_at: runPayload.started_at,
          last_status: runPayload.status,
          last_size_bytes: runPayload.size_bytes,
          updated_at: new Date().toISOString(),
        }).eq('id', jobId);
        if (jobErr) throw jobErr;

        window.AdminShell.toast(`Lauf eingetragen · ${runPayload.status}`, runPayload.status === 'success' ? 'success' : 'info');
        dialog.close();
        onDone();
      } catch (err) {
        errEl.textContent = 'Eintragen fehlgeschlagen: ' + (err.message || err);
        errEl.style.display = 'block';
      }
    });

    dialog.showModal();
  }

  async function deleteJob(id, name) {
    const ok = await window.AdminShell.confirm(
      `Job "${name}" und alle zugehörigen Läufe werden gelöscht. Das kann nicht rückgängig gemacht werden.`,
      { title: 'Backup-Job löschen', confirmLabel: 'Löschen', danger: true }
    );
    if (!ok) return false;
    const db = window.AdminShell.db;
    const { error } = await db.from('backup_jobs').delete().eq('id', id);
    if (error) {
      window.AdminShell.toast('Löschen fehlgeschlagen: ' + error.message, 'error');
      return false;
    }
    window.AdminShell.toast(`Job "${name}" gelöscht`, 'success');
    return true;
  }

  // ---------- List view ----------
  async function renderList(container) {
    container.innerHTML = `
      <div class="toolbar">
        <header class="page-header">
          <h1>Backups</h1>
          <p>Status und Verlauf aller Sicherungen.</p>
        </header>
        <div class="toolbar-actions">
          <button class="btn btn-ghost" id="backup-export">${icons.download()} CSV</button>
          <button class="btn btn-primary" id="backup-add">${icons.plus()} Neuer Job</button>
        </div>
      </div>
      <section class="card" id="backup-body"></section>
    `;

    container.querySelector('#backup-add').addEventListener('click', () => {
      openJobDialog(container, null, () => renderList(container));
    });
    container.querySelector('#backup-export').addEventListener('click', exportJobsCsv);

    const body = container.querySelector('#backup-body');
    const db = window.AdminShell && window.AdminShell.db;
    if (!db) {
      body.innerHTML = '<p class="error">Supabase-Client nicht verbunden.</p>';
      return;
    }

    body.innerHTML = window.AdminShell.skeletonTable(4, 7);

    const [jobsRes, runsRes] = await Promise.all([
      db
        .from('backup_jobs')
        .select('id, name, source, destination, schedule, last_run_at, last_status, last_size_bytes, enabled')
        .order(listState.sortKey, { ascending: listState.sortDir === 'asc', nullsFirst: false }),
      db.from('backup_runs').select('started_at, status').order('started_at', { ascending: false }).limit(100),
    ]);

    const data = jobsRes.data || [];
    const error = jobsRes.error;

    if (error) {
      body.innerHTML = `<p class="error">Fehler beim Laden: ${escapeHtml(error.message)}</p>`;
      return;
    }
    if (!data || data.length === 0) {
      body.innerHTML = `
        <div class="empty-state">
          <p>Noch keine Backup-Jobs angelegt.</p>
          <p class="meta">Leg oben rechts einen Job an, dann läuft er entweder manuell per <strong>+ Lauf eintragen</strong> oder automatisch über <code>python backup_wrapper.py</code> in einer Cron-Zeile.</p>
        </div>
      `;
      return;
    }

    // Chart für alle Runs
    const allRuns = runsRes.data || [];
    const chartHtml = renderBackupChart(allRuns);

    const rows = data.map((j) => `
      <tr class="clickable-row" data-id="${escapeHtml(j.id)}">
        <td>${escapeHtml(j.name)}</td>
        <td class="mono">${escapeHtml(j.source || '–')} → ${escapeHtml(j.destination || '–')}</td>
        <td>${escapeHtml(j.schedule || '–')}</td>
        <td class="mono">${escapeHtml(formatRelative(j.last_run_at))}</td>
        <td>${renderStatus(j.last_status)}</td>
        <td class="mono">${escapeHtml(formatBytes(j.last_size_bytes))}</td>
        <td>
          <span class="row-actions">
            <button class="btn btn-ghost btn-icon" data-edit="${escapeHtml(j.id)}" aria-label="Bearbeiten">${icons.pencil()}</button>
            <button class="btn btn-danger btn-icon" data-delete="${escapeHtml(j.id)}" aria-label="Löschen">${icons.trash()}</button>
          </span>
        </td>
      </tr>
    `).join('');

    body.innerHTML = `
      ${chartHtml ? `<div class="section-heading" style="margin-top:0"><h2>Backup-Verlauf (14 Tage)</h2></div><section class="card" style="margin-bottom:var(--sp-4);padding:var(--sp-3)">${chartHtml}</section>` : ''}
      <table class="data-table">
        <thead>
          <tr>
            <th class="sortable" data-sort="name">Name ${sortIcon('name')}</th>
            <th>Quelle → Ziel</th>
            <th class="sortable" data-sort="schedule">Zeitplan ${sortIcon('schedule')}</th>
            <th class="sortable" data-sort="last_run_at">Letzter Lauf ${sortIcon('last_run_at')}</th>
            <th class="sortable" data-sort="last_status">Status ${sortIcon('last_status')}</th>
            <th class="sortable" data-sort="last_size_bytes">Größe ${sortIcon('last_size_bytes')}</th>
            <th style="width: 80px"></th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
      <p class="table-footer mono">${data.length} Jobs</p>
    `;

    body.querySelectorAll('th[data-sort]').forEach((th) => {
      th.addEventListener('click', (e) => {
        // Verhindert, dass es als Row-Click interpretiert wird
        e.stopPropagation();
        const k = th.getAttribute('data-sort');
        if (listState.sortKey === k) {
          listState.sortDir = listState.sortDir === 'asc' ? 'desc' : 'asc';
        } else {
          listState.sortKey = k;
          listState.sortDir = 'asc';
        }
        renderList(container);
      });
    });

    // Zeilen-Klick → Detail
    body.querySelectorAll('tr[data-id]').forEach((tr) => {
      tr.addEventListener('click', (e) => {
        if (e.target.closest('[data-edit], [data-delete]')) return;
        window.location.hash = `#/backups/${tr.dataset.id}`;
      });
    });

    // Edit
    body.querySelectorAll('[data-edit]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = btn.getAttribute('data-edit');
        const job = data.find((d) => d.id === id);
        openJobDialog(container, job, () => renderList(container));
      });
    });

    // Delete
    body.querySelectorAll('[data-delete]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const id = btn.getAttribute('data-delete');
        const job = data.find((d) => d.id === id);
        const ok = await deleteJob(id, job ? job.name : 'Job');
        if (ok) renderList(container);
      });
    });
  }

  // ---------- Detail view ----------
  async function renderDetail(container, jobId) {
    container.innerHTML = `
      <a class="detail-back" href="#/backups">← Zurück zur Übersicht</a>
      <div id="detail-body"><p class="muted">Lade Job-Details…</p></div>
    `;

    const detailBody = container.querySelector('#detail-body');
    const db = window.AdminShell && window.AdminShell.db;
    if (!db) {
      detailBody.innerHTML = '<p class="error">Supabase-Client nicht verbunden.</p>';
      return;
    }

    const [jobRes, runsRes] = await Promise.all([
      db.from('backup_jobs').select('*').eq('id', jobId).maybeSingle(),
      db.from('backup_runs').select('*').eq('job_id', jobId).order('started_at', { ascending: false }).limit(50),
    ]);

    if (jobRes.error) {
      detailBody.innerHTML = `<p class="error">Fehler: ${escapeHtml(jobRes.error.message)}</p>`;
      return;
    }
    const job = jobRes.data;
    if (!job) {
      detailBody.innerHTML = '<p class="error">Job nicht gefunden.</p>';
      return;
    }
    const runs = runsRes.data || [];

    detailBody.innerHTML = `
      <div class="toolbar">
        <header class="page-header">
          <h1>${escapeHtml(job.name)}</h1>
          <p>${escapeHtml(job.notes || 'Keine Notizen.')}</p>
        </header>
        <div style="display:flex; gap: var(--sp-2);">
          <button class="btn btn-ghost" id="job-edit">${icons.pencil()} Bearbeiten</button>
          <button class="btn btn-danger" id="job-delete">${icons.trash()} Löschen</button>
        </div>
      </div>

      <section class="card">
        <div class="detail-grid">
          <div class="detail-field">
            <span class="form-label">Quelle</span>
            <span class="value mono">${escapeHtml(job.source || '–')}</span>
          </div>
          <div class="detail-field">
            <span class="form-label">Ziel</span>
            <span class="value mono">${escapeHtml(job.destination || '–')}</span>
          </div>
          <div class="detail-field">
            <span class="form-label">Zeitplan</span>
            <span class="value">${escapeHtml(job.schedule || '–')}</span>
          </div>
          <div class="detail-field">
            <span class="form-label">Letzter Lauf</span>
            <span class="value mono">${escapeHtml(formatAbsolute(job.last_run_at))}</span>
          </div>
          <div class="detail-field">
            <span class="form-label">Letzter Status</span>
            <span class="value">${renderStatus(job.last_status)}</span>
          </div>
          <div class="detail-field">
            <span class="form-label">Letzte Größe</span>
            <span class="value mono">${escapeHtml(formatBytes(job.last_size_bytes))}</span>
          </div>
        </div>
      </section>

      <div class="section-heading">
        <h2>Verlauf</h2>
        <div class="toolbar-actions">
          <button class="btn btn-ghost" id="runs-export">${icons.download()} CSV</button>
          <button class="btn btn-primary" id="run-add">${icons.plus()} Lauf eintragen</button>
        </div>
      </div>

      <section class="card" id="runs-card">
        ${runs.length === 0
          ? '<p class="muted">Noch keine Läufe erfasst.</p>'
          : `<table class="data-table">
              <thead>
                <tr>
                  <th>Start</th>
                  <th>Dauer</th>
                  <th>Status</th>
                  <th>Größe</th>
                  <th>Meldung</th>
                </tr>
              </thead>
              <tbody>
                ${runs.map((r) => `
                  <tr>
                    <td class="mono">${escapeHtml(formatAbsolute(r.started_at))}</td>
                    <td class="mono">${escapeHtml(formatDuration(r.started_at, r.finished_at))}</td>
                    <td>${renderStatus(r.status)}</td>
                    <td class="mono">${escapeHtml(formatBytes(r.size_bytes))}</td>
                    <td class="mono">${escapeHtml(r.message || '')}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
            <p class="table-footer mono">${runs.length} Läufe</p>`
        }
      </section>
    `;

    document.getElementById('job-edit').addEventListener('click', () => {
      openJobDialog(container, job, () => renderDetail(container, jobId));
    });

    document.getElementById('job-delete').addEventListener('click', async () => {
      const ok = await deleteJob(job.id, job.name);
      if (ok) window.location.hash = '#/backups';
    });

    document.getElementById('run-add').addEventListener('click', () => {
      openRunDialog(container, jobId, () => renderDetail(container, jobId));
    });
    document.getElementById('runs-export').addEventListener('click', () => {
      exportRunsCsv(jobId, job.name);
    });
  }

  // ---------- Entry ----------
  window.AdminShell.modules.backups = async function render(container) {
    const jobId = parseJobIdFromHash();
    if (jobId) {
      await renderDetail(container, jobId);
    } else {
      await renderList(container);
    }
  };
})();
