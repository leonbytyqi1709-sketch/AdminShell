"""
AdminShell · System-Status
=======================
Sammelt CPU/RAM/Disk-Stats vom PC und speichert in Supabase.

Ausführung:
    python system_stats.py
    python system_stats.py --loop
"""
from __future__ import annotations

import os
import sys
import platform
import time
import psutil
from datetime import datetime, timezone

from supa import Supa, SupaError, load_env


def get_system_stats() -> dict:
    """Sammelt System-Stats."""
    cpu = psutil.cpu_percent(interval=1)
    mem = psutil.virtual_memory()
    disk = psutil.disk_usage('/')

    return {
        'hostname': platform.node(),
        'cpu_percent': cpu,
        'cpu_cores': psutil.cpu_count(),
        'memory_total_gb': round(mem.total / (1024**3), 1),
        'memory_used_gb': round(mem.used / (1024**3), 1),
        'memory_percent': mem.percent,
        'disk_total_gb': round(disk.total / (1024**3), 1),
        'disk_used_gb': round(disk.used / (1024**3), 1),
        'disk_percent': disk.percent,
        'collected_at': datetime.now(timezone.utc).isoformat(),
    }


def write_stats(supa: Supa, stats: dict) -> None:
    """Schreibt Stats in Supabase."""
    supa.insert('system_stats', stats)


def run_once(supa: Supa) -> None:
    stats = get_system_stats()
    print(f"[info] CPU: {stats['cpu_percent']}% | RAM: {stats['memory_percent']}% | Disk: {stats['disk_percent']}%")
    try:
        write_stats(supa, stats)
    except SupaError as exc:
        print(f"[warn] Konnte nicht schreiben: {exc}")


def main() -> int:
    import argparse
    parser = argparse.ArgumentParser(description='AdminShell System-Stats')
    parser.add_argument('--loop', action='store_true')
    args = parser.parse_args()

    script_dir = os.path.dirname(os.path.abspath(__file__))
    load_env(os.path.join(script_dir, '.env'))

    url = os.getenv('SUPABASE_URL')
    key = os.getenv('SUPABASE_KEY')
    if not url or not key:
        print('[fatal] SUPABASE_URL / SUPABASE_KEY fehlen')
        return 1

    try:
        supa = Supa(url, key)
    except SupaError as exc:
        print(f'[fatal] {exc}')
        return 1

    sleep_sec = int(os.getenv('SLEEP_BETWEEN_ROUNDS_SEC', '30'))

    if not args.loop:
        run_once(supa)
        return 0

    print(f'[info] Loop-Modus · {sleep_sec}s Intervall. Strg+C zum Beenden.')
    try:
        while True:
            run_once(supa)
            time.sleep(sleep_sec)
    except KeyboardInterrupt:
        print('\n[info] Beendet.')
    return 0


if __name__ == '__main__':
    sys.exit(main())