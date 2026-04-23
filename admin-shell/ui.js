// AdminShell · UI-Primitives (Toast, Confirm, Command-Palette, Skeleton)
// Stellt global window.AdminShell.{toast, confirm, openPalette, skeleton, skeletonTable} bereit.

(function () {
  'use strict';

  window.AdminShell = window.AdminShell || { modules: {} };

  function escapeHtml(v) {
    if (v === null || v === undefined) return '';
    return String(v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // ---------- Toast ----------
  let toastContainer = null;
  function ensureToastContainer() {
    if (!toastContainer || !toastContainer.isConnected) {
      toastContainer = document.createElement('div');
      toastContainer.className = 'toast-container';
      document.body.appendChild(toastContainer);
    }
    return toastContainer;
  }

  function toast(message, type) {
    type = type || 'info';
    const el = document.createElement('div');
    el.className = 'toast toast-' + type;
    el.innerHTML = `<span class="toast-message">${escapeHtml(message)}</span>`;
    ensureToastContainer().appendChild(el);

    requestAnimationFrame(() => el.classList.add('show'));

    const timeout = type === 'error' ? 5000 : 3000;
    setTimeout(() => {
      el.classList.remove('show');
      setTimeout(() => el.remove(), 200);
    }, timeout);
  }

  // ---------- Confirm ----------
  function confirm(message, options) {
    options = options || {};
    return new Promise((resolve) => {
      const dlg = document.createElement('dialog');
      dlg.className = 'dialog dialog-confirm';
      dlg.innerHTML = `
        <div class="dialog-header">
          <h2>${escapeHtml(options.title || 'Bestätigen')}</h2>
        </div>
        <div class="dialog-body">
          <p>${escapeHtml(message)}</p>
        </div>
        <div class="dialog-footer">
          <button type="button" class="btn btn-ghost" data-role="cancel">${escapeHtml(options.cancelLabel || 'Abbrechen')}</button>
          <button type="button" class="btn ${options.danger ? 'btn-danger' : 'btn-primary'}" data-role="confirm">${escapeHtml(options.confirmLabel || 'Bestätigen')}</button>
        </div>
      `;
      document.body.appendChild(dlg);

      dlg.querySelector('[data-role="cancel"]').addEventListener('click', () => dlg.close('cancel'));
      dlg.querySelector('[data-role="confirm"]').addEventListener('click', () => dlg.close('confirm'));

      dlg.addEventListener('close', () => {
        resolve(dlg.returnValue === 'confirm');
        setTimeout(() => dlg.remove(), 150);
      });

      dlg.showModal();
      const confirmBtn = dlg.querySelector('[data-role="confirm"]');
      confirmBtn.focus();
    });
  }

  // ---------- Command Palette ----------
  const PALETTE_ACTIONS = [
    { label: 'Dashboard',        hint: 'Überblick',           hash: '#/dashboard', shortcut: '1' },
    { label: 'Netzwerk-Monitor', hint: 'Live-Status + Ping',  hash: '#/monitor',   shortcut: '2' },
    { label: 'IT-Inventar',      hint: 'Geräte verwalten',    hash: '#/inventory', shortcut: '3' },
    { label: 'Log-Analyse',      hint: 'System-Logs filtern', hash: '#/logs',      shortcut: '4' },
    { label: 'Backups',          hint: 'Jobs + Verlauf',      hash: '#/backups',   shortcut: '5' },
  ];

  let paletteOpen = false;

  function openPalette() {
    if (paletteOpen) return;
    paletteOpen = true;

    const dlg = document.createElement('dialog');
    dlg.className = 'dialog dialog-palette';
    dlg.innerHTML = `
      <div class="palette">
        <input type="text" class="palette-input" placeholder="Wohin? (ESC zum Abbrechen)" />
        <div class="palette-list"></div>
        <div class="palette-footer">
          <span><kbd>↑</kbd><kbd>↓</kbd> Navigation</span>
          <span><kbd>⏎</kbd> Öffnen</span>
          <span><kbd>1</kbd>–<kbd>5</kbd> Direkt</span>
        </div>
      </div>
    `;
    document.body.appendChild(dlg);

    const input = dlg.querySelector('.palette-input');
    const list = dlg.querySelector('.palette-list');
    let selectedIdx = 0;
    let filtered = PALETTE_ACTIONS.slice();

    function render() {
      if (filtered.length === 0) {
        list.innerHTML = '<div class="palette-empty">Keine Treffer</div>';
        return;
      }
      list.innerHTML = filtered.map((a, i) => `
        <div class="palette-item ${i === selectedIdx ? 'active' : ''}" data-idx="${i}">
          <span class="palette-label">${escapeHtml(a.label)}</span>
          <span class="palette-hint">${escapeHtml(a.hint)}</span>
          <span class="palette-shortcut mono">${escapeHtml(a.shortcut)}</span>
        </div>
      `).join('');
      list.querySelectorAll('.palette-item').forEach((el) => {
        el.addEventListener('mouseenter', () => {
          selectedIdx = Number(el.dataset.idx);
          render();
        });
        el.addEventListener('click', execute);
      });
    }

    function filter(q) {
      const n = q.toLowerCase().trim();
      filtered = !n ? PALETTE_ACTIONS.slice() : PALETTE_ACTIONS.filter(a =>
        a.label.toLowerCase().includes(n) || a.hint.toLowerCase().includes(n));
      selectedIdx = 0;
      render();
    }

    function execute() {
      const action = filtered[selectedIdx];
      if (action) {
        window.location.hash = action.hash;
        dlg.close();
      }
    }

    input.addEventListener('input', (e) => filter(e.target.value));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        selectedIdx = Math.min(selectedIdx + 1, filtered.length - 1);
        render();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        selectedIdx = Math.max(selectedIdx - 1, 0);
        render();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        execute();
      }
    });

    dlg.addEventListener('close', () => {
      paletteOpen = false;
      setTimeout(() => dlg.remove(), 100);
    });

    dlg.showModal();
    input.focus();
    render();
  }

  // ---------- Keyboard Shortcuts ----------
  document.addEventListener('keydown', (e) => {
    // Strg+K / Cmd+K öffnet Palette
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openPalette();
      return;
    }

    // Nur ausserhalb von Eingabefeldern
    const a = document.activeElement;
    const typing = a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable);
    if (typing) return;

    // Ziffern 1-5 → direkte Navigation
    const quick = {
      '1': '#/dashboard',
      '2': '#/monitor',
      '3': '#/inventory',
      '4': '#/logs',
      '5': '#/backups',
    };
    if (quick[e.key]) {
      e.preventDefault();
      window.location.hash = quick[e.key];
    }
  });

  // ---------- Skeleton ----------
  function skeletonTable(rows, cols) {
    rows = rows || 5;
    cols = cols || 5;
    const headerCells = Array.from({ length: cols }).map(() =>
      '<th><div class="skeleton skeleton-cell skeleton-header"></div></th>').join('');
    const bodyRows = Array.from({ length: rows }).map(() => {
      const cells = Array.from({ length: cols }).map(() =>
        '<td><div class="skeleton skeleton-cell"></div></td>').join('');
      return '<tr>' + cells + '</tr>';
    }).join('');
    return `
      <table class="data-table">
        <thead><tr>${headerCells}</tr></thead>
        <tbody>${bodyRows}</tbody>
      </table>
    `;
  }

  function skeletonCards(n) {
    n = n || 4;
    return `<div class="stat-grid">${
      Array.from({ length: n }).map(() => `
        <div class="stat-card">
          <div class="skeleton skeleton-line" style="width: 60%; height: 10px;"></div>
          <div class="skeleton skeleton-line" style="width: 40%; height: 28px; margin-top: 8px;"></div>
        </div>
      `).join('')
    }</div>`;
  }

  // ---------- Export ----------
  window.AdminShell.toast = toast;
  window.AdminShell.confirm = confirm;
  window.AdminShell.openPalette = openPalette;
  window.AdminShell.skeletonTable = skeletonTable;
  window.AdminShell.skeletonCards = skeletonCards;
})();
