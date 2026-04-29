"""
AdminShell · Top Talkers
======================

Zeigt Geräte mit meisten Netzwerk-Verbindungen/Traffic.
Liest ARP-Cache aus oder nutzt Router-API falls konfiguriert.

Ausführung:
    python top_talkers.py              # ARP-Cache auslesen
    python top_talkers.py --router     # Via Router-API
    python top_talkers.py --db         # In DB speichern
"""
from __future__ import annotations

import argparse
import os
import platform
import re
import subprocess
import sys
from datetime import datetime, timezone

from supa import Supa, load_env


class DeviceTraffic:
    def __init__(self, ip: str, mac: str = '', bytes_sent: int = 0,
                 bytes_recv: int = 0, connections: int = 0):
        self.ip = ip
        self.mac = mac
        self.bytes_sent = bytes_sent
        self.bytes_recv = bytes_recv
        self.connections = connections


def get_arp_cache() -> list[DeviceTraffic]:
    """Liest ARP-Cache aus (Windows/Linux)."""
    devices = []
    is_windows = platform.system().lower().startswith('win')

    try:
        if is_windows:
            proc = subprocess.run(['arp', '-a'], capture_output=True, text=True, timeout=10)
        else:
            proc = subprocess.run(['arp', '-a'], capture_output=True, text=True, timeout=10)

        for line in proc.stdout.splitlines():
            line = line.strip()
            if not line:
                continue

            match = re.search(r'([0-9]+\.[0-9]+\.[0-9]+\.[0-9]+)\s+([0-9a-fA-F-]{17})', line)
            if match:
                ip = match.group(1)
                mac = match.group(2).replace('-', ':').lower()
                if mac != 'ff:ff:ff:ff:ff:ff' and mac != '00:00:00:00:00:00':
                    devices.append(DeviceTraffic(ip=ip, mac=mac))

    except FileNotFoundError:
        print('[warn] arp-Befehl nicht gefunden')
    except Exception as e:
        print(f'[warn] ARP-Fehler: {e}')

    return devices


def get_netstat_connections() -> list[DeviceTraffic]:
    """Liest aktive Verbindungen via netstat."""
    connections = []
    try:
        proc = subprocess.run(['netstat', '-ano'], capture_output=True, text=True, timeout=15)
        for line in proc.stdout.splitlines():
            line = line.strip()
            if 'ESTABLISHED' in line or 'TIME_WAIT' in line:
                parts = line.split()
                if len(parts) >= 4:
                    local_addr = parts[1]
                    remote_addr = parts[2]
                    if '.' in remote_addr:
                        remote_ip = remote_addr.split(':')[0]
                        if not remote_ip.startswith('127.'):
                            connections.append(remote_ip)
    except Exception as e:
        print(f'[warn] netstat-Fehler: {e}')

    ip_counts = {}
    for ip in connections:
        ip_counts[ip] = ip_counts.get(ip, 0) + 1

    devices = []
    for ip, count in ip_counts.items():
        devices.append(DeviceTraffic(ip=ip, connections=count))

    return devices


def get_router_top(router_ip: str, api_key: str) -> list[DeviceTraffic]:
    """Top Talkers via Router-API (z.B. FritzBox, UniFi)."""
    devices = []

    try:
        import urllib.request

        if 'fritz' in router_ip.lower():
            url = f'http://{router_ip}:49000/topology Güncel/active'
            req = urllib.request.Request(url)
            req.add_header('Authorization', f'Basic {api_key}')
            with urllib.request.urlopen(req, timeout=10) as resp:
                data = resp.read().decode()
                # PARSE XML/JSON je nach Router
                print('[info] FritzBox API nicht vollständig implementiert')
    except Exception as e:
        print(f'[warn] Router-API Fehler: {e}')

    return devices


def save_to_db(supa: Supa, devices: list[DeviceTraffic]) -> None:
    """Speichert Top Talkers in DB."""
    for dev in devices:
        if dev.ip:
            inv = supa.select('inventory', f'ip_address=eq.{dev.ip}&limit=1')
            device_id = inv[0]['id'] if inv else None
            if device_id:
                supa.insert('top_talkers_log', {
                    'device_id': device_id,
                    'bytes_sent': dev.bytes_sent,
                    'bytes_recv': dev.bytes_recv,
                    'connections': dev.connections,
                    'logged_at': datetime.now(timezone.utc).isoformat(),
                })


def main() -> int:
    parser = argparse.ArgumentParser(description='AdminShell Top Talkers')
    parser.add_argument('--router', action='store_true', help='Via Router-API')
    parser.add_argument('--db', action='store_true', help='In Datenbank speichern')
    parser.add_argument('--limit', type=int, default=10, help='Anzahl Geräte')
    args = parser.parse_args()

    script_dir = os.path.dirname(os.path.abspath(__file__))
    load_env(os.path.join(script_dir, '.env'))

    devices: list[DeviceTraffic] = []

    if args.router:
        router_ip = os.getenv('ROUTER_IP', '192.168.178.1')
        api_key = os.getenv('ROUTER_API_KEY', '')
        devices = get_router_top(router_ip, api_key)
    else:
        devices = get_netstat_connections()
        if not devices:
            devices = get_arp_cache()

    devices.sort(key=lambda x: x.connections, reverse=True)
    devices = devices[:args.limit]

    print('=== Top Talkers ===')
    for i, dev in enumerate(devices, 1):
        print(f'{i}. {dev.ip:<16} {dev.connections:>4} Conn')

    if args.db and devices:
        url = os.getenv('SUPABASE_URL')
        key = os.getenv('SUPABASE_KEY')
        if url and key:
            supa = Supa(url, key)
            save_to_db(supa, devices)
            print('[ok] In DB gespeichert')

    return 0


if __name__ == '__main__':
    sys.exit(main())