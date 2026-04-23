// AdminShell · Shared utilities
// Pure Helper-Funktionen und stateless Renderer:
// Text-Escaping, Datumsformatierung, Icons, CSV-Export.
//
// Stellt window.AdminShell.util bereit. Module importieren via Destructuring:
//   const { escapeHtml, formatRelative, icons } = window.AdminShell.util;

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

  function formatRelative(iso) {
    if (!iso) return '–';
    const then = new Date(iso).getTime();
    const diff = Math.max(0, Date.now() - then);
    const sec = Math.floor(diff / 1000);
    if (sec < 1) return 'gerade eben';
    if (sec < 60) return `vor ${sec}s`;
    const min = Math.floor(sec / 60);
    if (min < 60) return `vor ${min} Min.`;
    const hrs = Math.floor(min / 60);
    if (hrs < 24) return `vor ${hrs} Std.`;
    const days = Math.floor(hrs / 24);
    if (days < 30) return `vor ${days} Tagen`;
    return new Date(iso).toLocaleDateString('de-DE');
  }

  function formatAbsolute(iso, withSeconds) {
    if (!iso) return '–';
    const opts = {
      day: '2-digit', month: '2-digit', year: 'numeric',
      hour: '2-digit', minute: '2-digit'
    };
    if (withSeconds) opts.second = '2-digit';
    return new Date(iso).toLocaleString('de-DE', opts);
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

  function formatDuration(startIso, endIso) {
    if (!startIso || !endIso) return '–';
    const ms = new Date(endIso).getTime() - new Date(startIso).getTime();
    if (ms < 0) return '–';
    const sec = Math.floor(ms / 1000);
    if (sec < 60) return `${sec}s`;
    const min = Math.floor(sec / 60);
    if (min < 60) return `${min} Min.`;
    const hrs = Math.floor(min / 60);
    const mm = min % 60;
    return `${hrs}h ${mm}m`;
  }

  function formatLatency(ms) {
    if (ms === null || ms === undefined || isNaN(Number(ms))) return '–';
    const n = Number(ms);
    if (n < 10) return n.toFixed(1) + ' ms';
    return Math.round(n) + ' ms';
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

  // Explicit ESC-Close für custom <dialog>-Elemente.
  // Native dialog schließt zwar auto auf ESC, aber expliziter Handler
  // macht das Verhalten für Wartende sichtbar und schützt bei Focus-Quirks.
  function bindDialogEscape(dialog) {
    dialog.addEventListener('cancel', (e) => {
      // Nicht preventDefault — wir wollen dass der Browser schließt.
      // Dieser Listener existiert nur damit das Verhalten explizit dokumentiert ist.
    });
  }

  const icons = {
    pencil:   () => `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M11.5 2.5l2 2L5 13H3v-2l8.5-8.5z"/></svg>`,
    trash:    () => `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5a1 1 0 001 .5h4.6a1 1 0 001-.5L12 4"/></svg>`,
    plus:     () => `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M8 3v10M3 8h10"/></svg>`,
    download: () => `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2v9M4.5 7.5L8 11l3.5-3.5M3 13.5h10"/></svg>`,
  };

  window.AdminShell.util = {
    escapeHtml,
    formatRelative,
    formatAbsolute,
    formatBytes,
    formatDuration,
    formatLatency,
    csvCell,
    downloadCsv,
    bindDialogEscape,
    icons,
  };
})();
