"""
AdminShell · Mini-Supabase-Client auf Basis der Python-Standardbibliothek.

Vermeidet pip-Installationen, dadurch keine Probleme mit fehlenden C-Compilern
oder zu neuen Python-Versionen.

Benutzung:
    from supa import Supa, load_env

    load_env('.env')
    supa = Supa(os.environ['SUPABASE_URL'], os.environ['SUPABASE_KEY'])

    rows = supa.select('inventory', 'select=id,name&ip_address=not.is.null')
    supa.insert('monitor_status', {'inventory_id': ..., 'is_up': True})
    supa.update('backup_jobs', {'id': ...}, {'last_status': 'success'})
"""
from __future__ import annotations

import json
import os
import urllib.error
import urllib.parse
import urllib.request


def load_env(path: str) -> None:
    """Trivialer .env-Parser — setzt os.environ, falls Key noch nicht gesetzt."""
    if not os.path.isfile(path):
        return
    with open(path, 'r', encoding='utf-8') as fh:
        for raw in fh:
            line = raw.strip()
            if not line or line.startswith('#') or '=' not in line:
                continue
            k, _, v = line.partition('=')
            k = k.strip()
            v = v.strip().strip('"').strip("'")
            if k and k not in os.environ:
                os.environ[k] = v


class SupaError(Exception):
    pass


class Supa:
    """Minimaler REST-Client für PostgREST (Supabase) — keine externen Deps."""

    def __init__(self, url: str, key: str, timeout: int = 15) -> None:
        if not url or not key:
            raise SupaError('SUPABASE_URL und SUPABASE_KEY müssen gesetzt sein.')
        self.url = url.rstrip('/')
        self.key = key
        self.timeout = timeout

    # ---------- HTTP-Grundlage ----------
    def _headers(self, extra: dict | None = None) -> dict:
        h = {
            'apikey': self.key,
            'Authorization': f'Bearer {self.key}',
            'Content-Type': 'application/json',
            'Accept': 'application/json',
        }
        if extra:
            h.update(extra)
        return h

    def _request(self, method: str, path: str, query: str = '', body: dict | list | None = None,
                 prefer_return: str = 'minimal'):
        url = f'{self.url}{path}'
        if query:
            url += '?' + query
        data = None
        if body is not None:
            data = json.dumps(body).encode('utf-8')
        extra = {'Prefer': f'return={prefer_return}'} if method in ('POST', 'PATCH', 'DELETE') else None
        req = urllib.request.Request(url, data=data, headers=self._headers(extra), method=method)
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                raw = resp.read().decode('utf-8')
                return json.loads(raw) if raw else None
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode('utf-8', errors='replace')
            raise SupaError(f'HTTP {exc.code} {method} {path}: {detail}') from exc
        except urllib.error.URLError as exc:
            raise SupaError(f'URL-Fehler bei {method} {path}: {exc}') from exc

    # ---------- Public API ----------
    def select(self, table: str, query: str = '') -> list[dict]:
        res = self._request('GET', f'/rest/v1/{table}', query=query, prefer_return='representation')
        return res if isinstance(res, list) else []

    def insert(self, table: str, row: dict, returning: bool = False) -> list[dict] | None:
        pref = 'representation' if returning else 'minimal'
        return self._request('POST', f'/rest/v1/{table}', body=row, prefer_return=pref)

    def update(self, table: str, match: dict, patch: dict) -> None:
        query = '&'.join(f'{k}=eq.{urllib.parse.quote(str(v))}' for k, v in match.items())
        self._request('PATCH', f'/rest/v1/{table}', query=query, body=patch, prefer_return='minimal')

    def delete(self, table: str, match: dict) -> None:
        query = '&'.join(f'{k}=eq.{urllib.parse.quote(str(v))}' for k, v in match.items())
        self._request('DELETE', f'/rest/v1/{table}', query=query, prefer_return='minimal')
