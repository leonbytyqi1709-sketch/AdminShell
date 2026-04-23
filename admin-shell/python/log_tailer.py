"""
AdminShell · Log-Tailer
=======================

Tailt eine Log-Datei (wie `tail -f`), erkennt den Level und schreibt
jede neue Zeile in die `logs`-Tabelle.

Keine externen Python-Abhängigkeiten — pure Standardbibliothek.

Beispiele:
    python log_tailer.py --file /var/log/syslog --source syslog --hostname pve01
    python log_tailer.py --file "C:\\ProgramData\\nginx\\logs\\error.log" --source nginx --hostname nas01
    python log_tailer.py --file /var/log/auth.log --source ssh --hostname fw01 --from-start
"""
from __future__ import annotations

import argparse
import os
import re
import sys
import time
from datetime import datetime, timezone
from typing import Iterator, Optional

from supa import Supa, SupaError, load_env


LEVEL_PATTERNS = [
    (re.compile(r'\b(CRITICAL|CRIT|FATAL|EMERGENCY|EMERG|ALERT)\b', re.IGNORECASE), 'critical'),
    (re.compile(r'\b(ERROR|ERR|FAIL(ED)?)\b', re.IGNORECASE), 'error'),
    (re.compile(r'\b(WARNING|WARN|NOTICE)\b', re.IGNORECASE), 'warning'),
    (re.compile(r'\b(DEBUG|TRACE)\b', re.IGNORECASE), 'debug'),
    (re.compile(r'\b(INFO|INFORMATION)\b', re.IGNORECASE), 'info'),
]


def detect_level(line: str) -> str:
    for pattern, level in LEVEL_PATTERNS:
        if pattern.search(line):
            return level
    return 'info'


def iter_new_lines(path: str) -> Iterator[str]:
    with open(path, 'r', encoding='utf-8', errors='replace') as fh:
        fh.seek(0, os.SEEK_END)
        while True:
            line = fh.readline()
            if not line:
                time.sleep(0.5)
                continue
            yield line.rstrip('\n')


def write_log(supa: Supa, source: str, hostname: Optional[str], line: str) -> None:
    try:
        supa.insert('logs', {
            'timestamp': datetime.now(timezone.utc).isoformat(),
            'level': detect_level(line),
            'source': source,
            'hostname': hostname,
            'message': line[:4000],
        })
    except SupaError as exc:
        print(f'[warn] Konnte Zeile nicht schreiben: {exc}')


def load_existing(supa: Supa, path: str, source: str, hostname: Optional[str]) -> int:
    count = 0
    with open(path, 'r', encoding='utf-8', errors='replace') as fh:
        for raw in fh:
            line = raw.rstrip('\n')
            if line.strip():
                write_log(supa, source, hostname, line)
                count += 1
    return count


def main() -> int:
    parser = argparse.ArgumentParser(description='AdminShell Log-Tailer')
    parser.add_argument('--file', required=True, help='Pfad zur Log-Datei')
    parser.add_argument('--source', required=True, help='Quelle für logs.source')
    parser.add_argument('--hostname', default=None)
    parser.add_argument('--from-start', action='store_true')
    args = parser.parse_args()

    if not os.path.isfile(args.file):
        print(f'[fatal] Datei nicht gefunden: {args.file}')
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
    print(f'[info] Verbunden mit {url}')
    print(f'[info] Datei: {args.file} · source={args.source} · hostname={args.hostname or "–"}')

    if args.from_start:
        n = load_existing(supa, args.file, args.source, args.hostname)
        print(f'[info] {n} bestehende Zeilen geschrieben. Wechsele in Tail-Modus…')

    print('[info] Warte auf neue Zeilen. Strg+C zum Beenden.')
    try:
        for line in iter_new_lines(args.file):
            if line.strip():
                write_log(supa, args.source, args.hostname, line)
    except KeyboardInterrupt:
        print('\n[info] Beendet.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
