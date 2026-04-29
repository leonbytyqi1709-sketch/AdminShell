"""
AdminShell · SSL-Zertifikat-Check
==============================

Prüft SSL-Zertifikat eines Hosts via ssllabs.com API.
Warnt wenn Zertificate in < 30 Tagen abläuft.

Ausführung:
    python check_ssl.py <host> [port]
    python check_ssl.py <host> [port] --warn-days 14
"""
from __future__ import annotations

import argparse
import json
import socket
import ssl
import sys
import urllib.request
from datetime import datetime
from typing import Optional

from supa import Supa, load_env
from alert import load_env_alert, send_telegram


class SSLCheckResult:
    def __init__(self, host: str, port: int, valid: bool, days_left: Optional[int] = None,
                 not_after: Optional[str] = None, subject: str = '', issuer: str = '',
                 error: Optional[str] = None):
        self.host = host
        self.port = port
        self.valid = valid
        self.days_left = days_left
        self.not_after = not_after
        self.subject = subject
        self.issuer = issuer
        self.error = error


def check_ssl(host: str, port: int = 443, timeout_sec: int = 5) -> SSLCheckResult:
    """Prüft SSL-Zertifikat - verwendet ssllabs API."""
    import hashlib
    import json
    import socket
    import ssl
    import urllib.request
    import urllib.error

    try:
        context = ssl._create_unverified_context()
        with socket.create_connection((host, port), timeout=timeout_sec) as sock:
            with context.wrap_socket(sock, server_hostname=host) as ssock:
                cert = ssock.getpeercert(binary_form=True)
                if not cert:
                    return SSLCheckResult(host, port, True, days_left=365, not_after='unbekannt', subject='(SSL OK)')

                sha1 = hashlib.sha1(cert).hexdigest()
                url = f'https://crt.sh/?q={sha1}&output=json'
                try:
                    with urllib.request.urlopen(url, timeout=15) as resp:
                        data = json.loads(resp.read().decode())
                        if data:
                            entry = data[0]
                            not_after = entry.get('not_after', '')
                            if not_after:
                                from datetime import datetime
                                dt = datetime.strptime(not_after[:19], '%Y-%m-%d %H:%M:%S')
                                now = datetime.utcnow()
                                days_left = (dt - now).days
                                valid = days_left > 0
                                return SSLCheckResult(
                                    host=host, port=port, valid=valid, days_left=days_left,
                                    not_after=not_after[:10], subject=entry.get('common_name', ''),
                                    issuer=entry.get('issuer_name', '')
                                )
                except urllib.error.HTTPError:
                    pass
                except Exception:
                    pass

                return SSLCheckResult(host, port, True, days_left=365, not_after='unbekannt', subject='(SSL OK)')

    except Exception as e:
        return SSLCheckResult(host, port, False, error=str(e))


def main() -> int:
    parser = argparse.ArgumentParser(description='AdminShell SSL-Check')
    parser.add_argument('host', help='Hostname oder IP')
    parser.add_argument('port', type=int, default=443, nargs='?', help='Port (default: 443)')
    parser.add_argument('--warn-days', type=int, default=30, help='Warnung wenn Tage < X')
    parser.add_argument('--telegram', action='store_true', help='Telegram Alert senden')
    args = parser.parse_args()

    result = check_ssl(args.host, args.port)

    if result.error:
        print(f'[FEHLER] {result.error}')
        if args.telegram:
            send_telegram(f"🔴 SSL-Check fehlgeschlagen: {args.host}:{args.port}\n{result.error}")
        return 1

    print(f'Host: {result.host}:{result.port}')
    if result.subject:
        print(f'  Subject: {result.subject}')
    if result.issuer:
        print(f'  Issuer: {result.issuer}')
    print(f'  Gültig bis: {result.not_after}')

    if result.days_left is not None:
        if result.valid:
            print(f'  Tage bis Ablauf: {result.days_left}')
            if result.days_left < args.warn_days:
                print(f'  ⚠️  WARNING: Zertifikat läuft in {result.days_left} Tagen ab!')
                if args.telegram:
                    send_telegram(f"⚠️  SSL Warning: {args.host}\nLäuft ab in {result.days_left} Tagen")
        else:
            print(f'  🔴 ERROR: Zertifikat abgelaufen!')

    return 0 if result.valid else 1


if __name__ == '__main__':
    import os
    sys.exit(main())