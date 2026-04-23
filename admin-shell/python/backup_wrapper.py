"""
AdminShell · Backup-Wrapper
===========================

Führt einen Shell-Befehl aus, misst Dauer + Exit-Code und schreibt
einen Eintrag in `backup_runs`. Aktualisiert die denormalisierten
Felder am Job (last_run_at, last_status, last_size_bytes).

Keine externen Python-Abhängigkeiten — pure Standardbibliothek.

Beispiele:
    python backup_wrapper.py --job-id <uuid> --cmd "rsync -a /data/ /backup/"
    python backup_wrapper.py --job-id <uuid> --cmd "borg create ..." --size-dir /backup --shell
    python backup_wrapper.py --job-name "Proxmox VMs" --cmd "vzdump --all --dumpdir /backup"
"""
from __future__ import annotations

import argparse
import os
import subprocess
import sys
import time
from datetime import datetime, timezone
from typing import Optional

from supa import Supa, SupaError, load_env


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def dir_size(path: str) -> Optional[int]:
    if not os.path.isdir(path):
        return None
    total = 0
    for root, _dirs, files in os.walk(path):
        for name in files:
            try:
                total += os.path.getsize(os.path.join(root, name))
            except OSError:
                pass
    return total


def resolve_job_id(supa: Supa, job_id: Optional[str], job_name: Optional[str]) -> Optional[str]:
    if job_id:
        return job_id
    if not job_name:
        return None
    import urllib.parse
    query = f'select=id&name=eq.{urllib.parse.quote(job_name)}&limit=1'
    rows = supa.select('backup_jobs', query)
    return rows[0]['id'] if rows else None


def run_command(cmd: str, shell: bool) -> tuple[int, str, str]:
    try:
        if shell:
            proc = subprocess.run(cmd, shell=True, capture_output=True, text=True, errors='replace')
        else:
            proc = subprocess.run(cmd.split(), capture_output=True, text=True, errors='replace')
        return proc.returncode, proc.stdout or '', proc.stderr or ''
    except FileNotFoundError as exc:
        return -1, '', f'command not found: {exc}'
    except Exception as exc:  # noqa: BLE001
        return -1, '', f'execution failed: {exc}'


def build_message(rc: int, duration_sec: float, stdout: str, stderr: str) -> str:
    parts = [f'rc={rc} · dauer={duration_sec:.0f}s']
    if stderr.strip():
        parts.append('stderr:\n' + stderr.strip()[-1500:])
    elif stdout.strip():
        parts.append('stdout:\n' + stdout.strip()[-1500:])
    return '\n'.join(parts)


def main() -> int:
    parser = argparse.ArgumentParser(description='AdminShell Backup-Wrapper')
    parser.add_argument('--job-id', help='UUID des Backup-Jobs in backup_jobs')
    parser.add_argument('--job-name', help='Alternativ: Name des Jobs (exakt)')
    parser.add_argument('--cmd', required=True, help='Auszuführender Befehl')
    parser.add_argument('--shell', action='store_true', help='Befehl über Shell ausführen')
    parser.add_argument('--size-dir', help='Optional: Ordner für size_bytes')
    args = parser.parse_args()

    if not args.job_id and not args.job_name:
        print('[fatal] Entweder --job-id oder --job-name angeben.')
        return 1

    script_dir = os.path.dirname(os.path.abspath(__file__))
    load_env(os.path.join(script_dir, '.env'))
    url = os.getenv('SUPABASE_URL')
    key = os.getenv('SUPABASE_KEY')
    if not url or not key:
        print('[fatal] SUPABASE_URL / SUPABASE_KEY fehlen in .env')
        return 1

    try:
        supa = Supa(url, key)
    except SupaError as exc:
        print(f'[fatal] {exc}')
        return 1

    job_id = resolve_job_id(supa, args.job_id, args.job_name)
    if not job_id:
        print(f'[fatal] Job nicht gefunden (job_id={args.job_id} job_name={args.job_name})')
        return 1

    started_at = now_iso()
    t0 = time.time()
    print(f'[info] Starte: {args.cmd}')
    rc, stdout, stderr = run_command(args.cmd, args.shell)
    duration = time.time() - t0
    finished_at = now_iso()
    status = 'success' if rc == 0 else 'failed'

    size_bytes = dir_size(args.size_dir) if args.size_dir else None
    message = build_message(rc, duration, stdout, stderr)

    try:
        supa.insert('backup_runs', {
            'job_id': job_id,
            'started_at': started_at,
            'finished_at': finished_at,
            'status': status,
            'size_bytes': size_bytes,
            'message': message,
        })
        supa.update('backup_jobs', {'id': job_id}, {
            'last_run_at': started_at,
            'last_status': status,
            'last_size_bytes': size_bytes,
            'updated_at': now_iso(),
        })
    except SupaError as exc:
        print(f'[fatal] Supabase-Fehler: {exc}')
        return 2

    marker = '[OK]' if status == 'success' else '[FAIL]'
    size_txt = f'{size_bytes} B' if size_bytes is not None else '–'
    print(f'{marker} status={status} · dauer={duration:.0f}s · size={size_txt}')
    return 0 if status == 'success' else 1


if __name__ == '__main__':
    sys.exit(main())
