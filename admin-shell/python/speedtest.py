"""
AdminShell · Speedtest
=================

Führt Speedtest durch und speichert Ergebnisse in der Datenbank.
Verwendet speedtest-cli falls installiert, sonst API-Call.

Ausführung:
    python speedtest.py           # Einzeltest
    python speedtest.py --loop    # Endlosschleife
    python speedtest.py --db     # In DB speichern
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
from datetime import datetime, timezone

from supa import Supa, load_env


class SpeedtestResult:
    def __init__(self, download_mbps: float, upload_mbps: float, ping_ms: float,
                 server: str = '', error: str = None):
        self.download_mbps = download_mbps
        self.upload_mbps = upload_mbps
        self.ping_ms = ping_ms
        self.server = server
        self.error = error


def run_speedtest_cli() -> SpeedtestResult:
    """Führt Speedtest via speedtest-cli aus."""
    try:
        proc = subprocess.run(
            ['speedtest-cli', '--json', '--simple'],
            capture_output=True,
            text=True,
            timeout=60,
        )
        if proc.returncode != 0:
            return SpeedtestResult(0, 0, 0, error=proc.stderr)

        data = json.loads(proc.stdout)
        return SpeedtestResult(
            download_mbps=data.get('download', 0),
            upload_mbps=data.get('upload', 0),
            ping_ms=data.get('ping', 0),
            server=data.get('server', {}).get('name', 'unknown')
        )
    except FileNotFoundError:
        return SpeedtestResult(0, 0, 0, error="speedtest-cli nicht gefunden")
    except subprocess.TimeoutExpired:
        return SpeedtestResult(0, 0, 0, error="timeout")
    except json.JSONDecodeError as e:
        return SpeedtestResult(0, 0, 0, error=f"JSON-Fehler: {e}")
    except Exception as e:
        return SpeedtestResult(0, 0, 0, error=str(e))


def run_speedtest_api() -> SpeedtestResult:
    """Speedtest via fast.com API (Fallback)."""
    try:
        import urllib.request
        url = 'https://api.fast.com/httpspeedtest.json'
        with urllib.request.urlopen(url, timeout=30) as resp:
            data = json.loads(resp.read().decode())
            return SpeedtestResult(
                download_mbps=data.get('download', 0),
                upload_mbps=0,
                ping_ms=data.get('latency', 0),
                server='fast.com'
            )
    except Exception as e:
        return SpeedtestResult(0, 0, 0, error=str(e))


def save_result(supa: Supa, device_id: str, result: SpeedtestResult) -> None:
    """Speichert Ergebnis in DB."""
    supa.insert('speedtests', {
        'device_id': device_id,
        'download_mbps': result.download_mbps,
        'upload_mbps': result.upload_mbps,
        'ping_ms': result.ping_ms,
        'server': result.server,
        'tested_at': datetime.now(timezone.utc).isoformat(),
    })


def get_stats(supa: Supa, limit: int = 30) -> dict:
    """Gibt Speedtest-Stats zurück."""
    rows = supa.select('speedtests', f'order=tested_at.desc&limit={limit}')
    if not rows:
        return {}

    downloads = [r.get('download_mbps', 0) for r in rows if r.get('download_mbps')]
    uploads = [r.get('upload_mbps', 0) for r in rows if r.get('upload_mbps')]
    pings = [r.get('ping_ms', 0) for r in rows if r.get('ping_ms')]

    return {
        'count': len(rows),
        'download_avg': sum(downloads) / len(downloads) if downloads else 0,
        'download_min': min(downloads) if downloads else 0,
        'download_max': max(downloads) if downloads else 0,
        'upload_avg': sum(uploads) / len(uploads) if uploads else 0,
        'ping_avg': sum(pings) / len(pings) if pings else 0,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description='AdminShell Speedtest')
    parser.add_argument('--loop', action='store_true', help='Endlosschleife')
    parser.add_argument('--db', action='store_true', help='In Datenbank speichern')
    parser.add_argument('--stats', action='store_true', help='Stats anzeigen')
    args = parser.parse_args()

    script_dir = os.path.dirname(os.path.abspath(__file__))
    load_env(os.path.join(script_dir, '.env'))

    supa = None
    if args.db or args.stats:
        url = os.getenv('SUPABASE_URL')
        key = os.getenv('SUPABASE_KEY')
        if not url or not key:
            print('[warn] DB-Credits fehlen')
            return 1
        supa = Supa(url, key)

    if args.stats and supa:
        stats = get_stats(supa)
        print('=== Speedtest Stats ===')
        print(f'Tests: {stats.get("count", 0)}')
        print(f'Download: {stats.get("download_min", 0):.1f} / {stats.get("download_avg", 0):.1f} / {stats.get("download_max", 0):.1f} Mbps')
        print(f'Upload: {stats.get("upload_avg", 0):.1f} Mbps Avg')
        print(f'Ping: {stats.get("ping_avg", 0):.1f} ms Avg')
        return 0

    device_id = os.getenv('SPEEDTEST_DEVICE_ID')

    def run_test():
        print('[info] Starte Speedtest…')
        result = run_speedtest_cli()
        if result.error:
            print(f'[error] {result.error}')
            result = run_speedtest_api()
            if result.error:
                print(f'[error] API-Fallback fehlgeschlagen: {result.error}')
                return

        print(f'Download: {result.download_mbps:.1f} Mbps')
        print(f'Upload: {result.upload_mbps:.1f} Mbps')
        print(f'Ping: {result.ping_ms:.1f} ms')
        print(f'Server: {result.server}')

        if args.db and supa and device_id:
            save_result(supa, device_id, result)
            print('[ok] In DB gespeichert')

    if not args.loop:
        run_test()
        return 0

    sleep_sec = int(os.getenv('SLEEP_BETWEEN_SPEEDTESTS_SEC', '3600'))
    print(f'[info] Loop-Modus · Pause {sleep_sec}s zwischen Tests. Strg+C zum Beenden.')
    try:
        while True:
            run_test()
            time.sleep(sleep_sec)
    except KeyboardInterrupt:
        print('\n[info] Beendet.')
    return 0


if __name__ == '__main__':
    sys.exit(main())