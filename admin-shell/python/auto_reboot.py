"""
AdminShell · Auto-Reboot
=====================

Automatischer Router/Gateway Reboot bei Offline.
Prüft ob Gateway X-mal offline war und löst Reboot aus.

Ausführung:
    python auto_reboot.py --check          # Nur prüfen
    python auto_reboot.py --reboot        # Reboot auslösen
    python auto_reboot.py --dry-run       # Simulation
"""
from __future__ import annotations

import argparse
import os
import subprocess
import sys
from datetime import datetime, timezone
from typing import Optional

from supa import Supa, load_env
from alert import send_telegram


OFFLINE_THRESHOLD = 3
REBOOT_COOLDOWN_SEC = 300


def get_gateway() -> Optional[str]:
    """Ermittelt Gateway-IP."""
    try:
        proc = subprocess.run(['ipconfig'], capture_output=True, text=True, timeout=5)
        for line in proc.stdout.splitlines():
            line = line.strip()
            if 'Standardgateway' in line or 'Default Gateway' in line:
                parts = line.split(':')
                if len(parts) >= 2:
                    ip = parts[1].strip()
                    if ip and ip != '' and '.' in ip:
                        return ip
    except Exception:
        pass
    return os.getenv('GATEWAY_IP', '192.168.178.1')


def get_offline_count(supa: Supa, device_id: str) -> int:
    """Zählt offline-Checks in den letzten X Minuten."""
    from datetime import timedelta
    since = datetime.now(timezone.utc) - timedelta(minutes=10)
    since_str = since.strftime('%Y-%m-%dT%H:%M:%SZ')
    rows = supa.select('monitor_status',
                      f'inventory_id=eq.{device_id}&is_up=eq.f&checked_at=gte.{since_str}')
    return len(rows)


def should_reboot(supa: Supa, device_id: str) -> bool:
    """Prüft ob Reboot nötig ist."""
    offline_count = get_offline_count(supa, device_id)

    if offline_count >= OFFLINE_THRESHOLD:
        last_reboot = supa.select('inventory', f'id=eq.{device_id}&select=last_reboot')
        if last_reboot and last_reboot[0].get('last_reboot'):
            last = datetime.fromisoformat(last_reboot[0]['last_reboot'].replace('Z', '+00:00'))
            if (datetime.now(timezone.utc) - last).total_seconds() < REBOOT_COOLDOWN_SEC:
                return False
        return True
    return False


def reboot_via_api(router_ip: str, username: str, password: str) -> bool:
    """Reboot via Router-API (z.B. FritzBox)."""
    try:
        import urllib.request
        import base64

        auth = base64.b64encode(f'{username}:{password}'.encode()).decode()

        url = f'http://{router_ip}:49000/system/reboot'
        req = urllib.request.Request(url, data=b'reboot=1')
        req.add_header('Authorization', f'Basic {auth}')
        req.add_header('Content-Type', 'application/x-www-form-urlencoded')

        with urllib.request.urlopen(req, timeout=30) as resp:
            return resp.status == 200
    except Exception as e:
        print(f'[warn] Router-API Fehler: {e}')
        return False


def reboot_via_ping(router_ip: str) -> bool:
    """Reboot via cURL/WGET an Webinterface."""
    try:
        proc = subprocess.run(
            ['curl', '-s', '-o', '/dev/null', '-w', '%{http_code}',
             f'http://{router_ip}/reboot'],
            capture_output=True,
            timeout=10,
        )
        return proc.returncode == 0
    except Exception:
        return False


def perform_reboot(supa: Supa, device_id: str, dry_run: bool = False) -> bool:
    """Führt Reboot durch oder simuliert."""
    gateway = get_gateway()
    print(f'[info] Gateway: {gateway}')

    if dry_run:
        print('[dry-run] Würde Reboot durchführen')
        return True

    router_ip = os.getenv('ROUTER_IP', gateway)
    username = os.getenv('ROUTER_USERNAME', 'admin')
    password = os.getenv('ROUTER_PASSWORD', '')

    success = False
    if password:
        success = reboot_via_api(router_ip, username, password)

    if not success:
        success = reboot_via_ping(router_ip)

    if success:
        supa.update('inventory', {'id': device_id},
                    {'last_reboot': datetime.now(timezone.utc).isoformat()})
        send_telegram(f"🔄 Router {router_ip} wurde neuugestartet")
        print(f'[ok] Reboot ausgelöst')
    else:
        send_telegram(f"⚠️ Reboot fehlgeschlagen für {router_ip}")
        print(f'[error] Reboot fehlgeschlagen')

    return success


def main() -> int:
    parser = argparse.ArgumentParser(description='AdminShell Auto-Reboot')
    parser.add_argument('--check', action='store_true', help='Nur prüfen')
    parser.add_argument('--reboot', action='store_true', help='Reboot auslösen')
    parser.add_argument('--dry-run', action='store_true', help='Simulation')
    args = parser.parse_args()

    script_dir = os.path.dirname(os.path.abspath(__file__))
    load_env(os.path.join(script_dir, '.env'))

    url = os.getenv('SUPABASE_URL')
    key = os.getenv('SUPABASE_KEY')
    if not url or not key:
        print('[fatal] DB-Credits fehlen')
        return 1

    supa = Supa(url, key)
    gateway = get_gateway()
    print(f'[info] Gateway: {gateway}')

    devices = supa.select('inventory', f'ip_address=eq.{gateway}&auto_reboot=eq.true&limit=1')
    if not devices:
        devices = supa.select('inventory', f'ip_address=eq.{gateway}&limit=1')
        if not devices:
            print('[warn] Gateway nicht im Inventar')
            return 1
        supa.update('inventory', {'id': devices[0]['id']}, {'auto_reboot': True})
        print('[info] Auto-Reboot aktiviert')

    device = devices[0]
    device_id = device['id']
    print(f'[info] Device: {device["name"]} (ID: {device_id})')

    if args.reboot or args.dry_run:
        return 0 if perform_reboot(supa, device_id, args.dry_run) else 1

    if should_reboot(supa, device_id):
        print('[info] Reboot wird empfohlen')
        return 0 if perform_reboot(supa, device_id, args.dry_run) else 1
    else:
        print('[info] Kein Reboot nötig')
        return 0


if __name__ == '__main__':
    sys.exit(main())