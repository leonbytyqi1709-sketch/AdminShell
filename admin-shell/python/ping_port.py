"""
AdminShell · Port-Check
======================

Prüft ob bestimmte Ports auf einem Host offen sind.
Unterstützt TCP-Connect auf angegebenen Port.

Ausführung:
    python ping_port.py <host> <port>
    python ping_port.py <host> <port> --ssl
    python ping_port.py <host> <port> --timeout 5
"""
from __future__ import annotations

import argparse
import socket
import sys
from datetime import datetime, timezone
from typing import Optional

from supa import Supa, Supa, load_env
from alert import load_env_alert, setup_alert_config, send_alert_if_needed


class PortResult:
    def __init__(self, host: str, port: int, is_open: bool, latency_ms: Optional[float] = None,
                 ssl_info: Optional[dict] = None, error: Optional[str] = None):
        self.host = host
        self.port = port
        self.is_open = is_open
        self.latency_ms = latency_ms
        self.ssl_info = ssl_info
        self.error = error


def check_port(host: str, port: int, timeout_sec: int = 3, use_ssl: bool = False) -> PortResult:
    """Prüft ob Port offen ist und gibt ggf. SSL-Info zurück."""
    start = datetime.now(timezone.utc)
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.settimeout(timeout_sec)

    try:
        result = sock.connect_ex((host, port))
        sock.close()

        if result == 0:
            latency = (datetime.now(timezone.utc) - start).total_seconds() * 1000
            return PortResult(host, port, True, latency)
        else:
            return PortResult(host, port, False, error=f"connect返回 {result}")

    except socket.timeout:
        return PortResult(host, port, False, error="timeout")
    except socket.gaierror as e:
        return PortResult(host, port, False, error=f"DNS-Fehler: {e}")
    except Exception as e:
        return PortResult(host, port, False, error=str(e))


def check_ssl_cert(host: str, port: int, timeout_sec: int = 5) -> dict | None:
    """Ruft SSL-Zertifikat ab und gibt Info zurück."""
    import ssl
    context = ssl.create_default_context()
    context.check_hostname = False
    context.verify_mode = ssl.CERT_NONE

    try:
        with socket.create_connection((host, port), timeout=timeout_sec) as sock:
            with context.wrap_socket(sock, server_hostname=host) as ssock:
                cert = ssock.getpeercert()
                not_before = cert.get('notBefore', '')
                not_after = cert.get('notAfter', '')

                from email.utils import parsedate_to_datetime
                exp_date = None
                if not_after:
                    try:
                        exp_date = parsedate_to_datetime(not_after)
                    except Exception:
                        exp_date = None

                days_left = None
                if exp_date:
                    now = datetime.now(timezone.utc)
                    delta = exp_date.replace(tzinfo=timezone.utc) - now
                    days_left = delta.days

                return {
                    'subject': cert.get('subject', []),
                    'issuer': cert.get('issuer', []),
                    'not_before': not_before,
                    'not_after': not_after,
                    'days_left': days_left,
                    'valid': days_left is not None and days_left > 0
                }
    except Exception as e:
        return {'error': str(e)}


def write_port_status(supa: Supa, inventory_id: str, host: str, port: int, result: PortResult) -> None:
    """Schreibt Port-Check-Ergebnis in monitor_status (erweitert)."""
    payload = {
        'inventory_id': inventory_id,
        'host_identifier': f"{host}:{port}",
        'is_up': result.is_open,
        'latency_ms': result.latency_ms,
        'port': port,
        'checked_at': datetime.now(timezone.utc).isoformat(),
    }
    supa.insert('monitor_status', payload)


def main() -> int:
    parser = argparse.ArgumentParser(description='AdminShell Port-Check')
    parser.add_argument('host', help='Hostname oder IP')
    parser.add_argument('port', type=int, help='Port-Nummer')
    parser.add_argument('--ssl', action='store_true', help='SSL-Zertifikat abrufen')
    parser.add_argument('--timeout', type=int, default=3, help='Timeout in Sekunden')
    parser.add_argument('--db', action='store_true', help='In Datenbank schreiben')
    args = parser.parse_args()

    script_dir = __import__('os').path.dirname(__import__('os').path.abspath(__file__))
    load_env(os.path.join(script_dir, '.env'))

    result = check_port(args.host, args.port, args.timeout)

    status = 'OFFEN' if result.is_open else 'ZU'
    latency = f'{result.latency_ms:.1f}ms' if result.latency_ms is not None else '–'
    print(f'[{status}] {args.host}:{args.port}  Latenz: {latency}')

    if result.error:
        print(f'  Fehler: {result.error}')

    if args.ssl and result.is_open:
        ssl_info = check_ssl_cert(args.host, args.port)
        if ssl_info:
            print(f'  SSL:')
            if 'error' in ssl_info:
                print(f'    Fehler: {ssl_info["error"]}')
            else:
                print(f'  Gültig bis: {ssl_info.get("not_after", "unbekannt")}')
                if ssl_info.get('days_left') is not None:
                    print(f'  Tage bis Ablauf: {ssl_info["days_left"]}')
                    if ssl_info['days_left'] < 30:
                        print(f'  ⚠️  SSL läuft in <30 Tagen ab!')

    if args.db:
        url = os.getenv('SUPABASE_URL')
        key = os.getenv('SUPABASE_KEY')
        if not url or not key:
            print('[warn] DB-Credits fehlen')
            return 1

        try:
            supa = Supa(url, key)
            devices = supa.select('inventory', f'ip_address=eq.{args.host}')
            if devices:
                write_port_status(supa, devices[0]['id'], args.host, args.port, result)
                print('[ok] In DB geschrieben')
        except Exception as e:
            print(f'[warn] DB-Fehler: {e}')

    return 0 if result.is_open else 1


if __name__ == '__main__':
    import os
    sys.exit(main())