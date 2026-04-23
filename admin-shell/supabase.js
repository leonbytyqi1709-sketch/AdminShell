// Supabase-Client für AdminShell.
// Das SDK wird in index.html via CDN geladen und stellt window.supabase bereit.
// Unser eigener Client liegt unter window.AdminShell.db, um Namens-Kollisionen zu vermeiden.

(function () {
  const SUPABASE_URL = 'https://kyqexoepwsuetkirebup.supabase.co';
  const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imt5cWV4b2Vwd3N1ZXRraXJlYnVwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY5MzE2NjYsImV4cCI6MjA5MjUwNzY2Nn0.T9Xpo3KrGESbng8fyqGLfFJ9dH2ix289hWJ9lBRPzEQ';

  if (!window.supabase || typeof window.supabase.createClient !== 'function') {
    console.error('[AdminShell] Supabase SDK nicht geladen. Prüfe CDN-Script-Tag in index.html.');
    return;
  }

  const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

  window.AdminShell = window.AdminShell || { modules: {} };
  window.AdminShell.db = client;

  console.info('[AdminShell] Supabase-Client verbunden mit', SUPABASE_URL);
})();
