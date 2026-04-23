"""
AdminShell · Netzwerk-Monitor
=============================

Liest alle Geräte aus der `inventory`-Tabelle, pingt jedes mit gesetzter
IP-Adresse und schreibt das Ergebnis in `monitor_status`.

Keine externen Python-Abhängigkeiten — läuft mit purer Standardbibliothek.

Ausführung:
    python monitor.py           # Einmal durchlaufen
    python monitor.py --loop    # Endlosschleife mit Pause laut SLEEP_BETWEEN_ROUNDS_SEC

Vor dem Start:
    `.env.example` nach `.env` kopieren und SUPABASE_URL / SUPABASE_KEY eintragen
"""
from __future__ import annotations

import argparse
import os
import platform
import re
import subprocess
import sys
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Optional

from supa import Supa, SupaError, load_env


@dataclass
class PingResult:
    is_up: bool
    latency_ms: Optional[float]
    error: Optional[str]


def ping(host: str, timeout_sec: int = 2) -> PingResult:
    """Plattform-neutrales Ping via System-ping-Binary."""
    is_windows = platform.system().lower().startswith('win')

    if is_windows:
        cmd = ['ping', '-n', '1', '-w', str(timeout_sec * 1000), host]
    else:
        timeout_flag = '-t' if platform.system() == 'Darwin' else '-W'
        cmd = ['ping', '-c', '1', timeout_flag, str(timeout_sec), host]

    try:
        proc = subprocess.run(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=timeout_sec + 2,
            text=True,
            errors='replace',  # robust gegen cp1252/cp850-Konflikte (deutsches Windows)
        )
    except subprocess.TimeoutExpired:
        return PingResult(is_up=False, latency_ms=None, error='timeout')
    except FileNotFoundError:
        return PingResult(is_up=False, latency_ms=None, error='ping-Binary nicht gefunden')

    stdout_text = proc.stdout or ''
    stderr_text = proc.stderr or ''

    if proc.returncode != 0:
        err = (stderr_text or stdout_text).strip().splitlines()
        return PingResult(
            is_up=False,
            latency_ms=None,
            error=err[-1] if err else f'returncode={proc.returncode}',
        )

    match = re.search(r'(?:time|Zeit)[=<]\s*([\d.,]+)\s*ms', stdout_text, re.IGNORECASE)
    latency: Optional[float] = None
    if match:
        try:
            latency = float(match.group(1).replace(',', '.'))
        except ValueError:
            latency = None

    return PingResult(is_up=True, latency_ms=latency, error=None)


def load_inventory(supa: Supa) -> list[dict]:
    return supa.select('inventory', 'select=id,name,ip_address&ip_address=not.is.null')


def write_status(supa: Supa, inventory_id: str, host: str, result: PingResult) -> None:
    payload = {
        'inventory_id': inventory_id,
        'host_identifier': host,
        'is_up': result.is_up,
        'latency_ms': result.latency_ms,
        'error': result.error,
        'checked_at': datetime.now(timezone.utc).isoformat(),
    }
    supa.insert('monitor_status', payload)


def run_round(supa: Supa, timeout_sec: int) -> None:
    devices = load_inventory(supa)
    if not devices:
        print('[info] Keine Geräte mit IP-Adresse im Inventar.')
        return

    print(f'[info] Prüfe {len(devices)} Hosts…')
    for dev in devices:
        host = (dev.get('ip_address') or '').strip()
        if not host:
            continue
        result = ping(host, timeout_sec=timeout_sec)
        status = 'UP' if result.is_up else 'DOWN'
        latency = f'{result.latency_ms:.1f}ms' if result.latency_ms is not None else '–'
        tag = f'[{status}]'.ljust(7)
        err_txt = f'   err: {result.error}' if result.error else ''
        print(f'  {tag} {dev["name"]:<28} {host:<16} {latency}{err_txt}')
        try:
            write_status(supa, dev['id'], host, result)
        except SupaError as exc:
            print(f'  [warn] Konnte Status nicht schreiben: {exc}')


def main() -> int:
    parser = argparse.ArgumentParser(description='AdminShell Netzwerk-Monitor')
    parser.add_argument('--loop', action='store_true', help='Endlosschleife statt einmaligem Lauf')
    args = parser.parse_args()

    script_dir = os.path.dirname(os.path.abspath(__file__))
    load_env(os.path.join(script_dir, '.env'))

    url = os.getenv('SUPABASE_URL')
    key = os.getenv('SUPABASE_KEY')
    if not url or not key:
        print('[fatal] SUPABASE_URL / SUPABASE_KEY fehlen. Lege eine .env an (siehe .env.example).')
        return 1

    timeout_sec = int(os.getenv('PING_TIMEOUT_SEC', '2'))
    sleep_sec = int(os.getenv('SLEEP_BETWEEN_ROUNDS_SEC', '30'))

    try:
        supa = Supa(url, key)
    except SupaError as exc:
        print(f'[fatal] {exc}')
        return 1
    print(f'[info] Verbunden mit {url}')

    if not args.loop:
        run_round(supa, timeout_sec)
        return 0

    print(f'[info] Loop-Modus · Pause {sleep_sec}s zwischen Runden. Strg+C zum Beenden.')
    try:
        while True:
            run_round(supa, timeout_sec)
            time.sleep(sleep_sec)
    except KeyboardInterrupt:
        print('\n[info] Beendet.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
