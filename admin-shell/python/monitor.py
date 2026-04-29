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

import socket
import ssl
from email.utils import parsedate_to_datetime

from supa import Supa, SupaError, load_env
from alert import setup_alert_config, send_telegram, send_alert_if_needed

# Schwellenwerte für Anomalie-Erkennung
OFFLINE_THRESHOLD = 3  # 3x offline = critical
HIGH_LATENCY_MS = 100  # >100ms = warning
STALE_SEC = 180  # >3min ohne Check = stale
FLAP_THRESHOLD = 3  # 3x up/down in Folge = flapping

# Letzte X Status für jeden Host speichern (für Anomalie-Erkennung)
last_checks: dict[str, list[dict]] = {}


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


def check_port(host: str, port: int, timeout_sec: int = 3) -> PingResult:
    """Prüft ob Port offen ist."""
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.settimeout(timeout_sec)
    start = datetime.now(timezone.utc)

    try:
        result = sock.connect_ex((host, port))
        sock.close()

        if result == 0:
            latency = (datetime.now(timezone.utc) - start).total_seconds() * 1000
            return PingResult(is_up=True, latency_ms=latency, error=None)
        else:
            return PingResult(is_up=False, latency_ms=None, error=f"port {port} closed")

    except socket.timeout:
        return PingResult(is_up=False, latency_ms=None, error="timeout")
    except Exception as e:
        return PingResult(is_up=False, latency_ms=None, error=str(e))


def check_ssl(host: str, port: int = 443, timeout_sec: int = 5) -> tuple[bool, dict | None]:
    """Prüft SSL-Zertifikat. Gibt (is_valid, info) zurück."""
    context = ssl.create_default_context()
    context.check_hostname = False
    context.verify_mode = ssl.CERT_NONE

    try:
        with socket.create_connection((host, port), timeout=timeout_sec) as sock:
            with context.wrap_socket(sock, server_hostname=host) as ssock:
                cert = ssock.getpeercert()
                not_after = cert.get('notAfter', '')

                days_left = None
                valid = False
                if not_after:
                    try:
                        exp_date = parsedate_to_datetime(not_after)
                        now = datetime.now(timezone.utc)
                        if exp_date.tzinfo is None:
                            exp_date = exp_date.replace(tzinfo=timezone.utc)
                        days_left = (exp_date - now).days
                        valid = days_left > 0
                    except Exception:
                        pass

                return valid, {'days_left': days_left, 'not_after': not_after}

    except Exception as e:
        return False, {'error': str(e)}


def load_inventory(supa: Supa) -> list[dict]:
    user_id = os.getenv('USER_ID', '').strip()
    query = 'select=id,name,ip_address,ping_type,ping_port,user_id&ip_address=not.is.null'
    if user_id:
        query += f'&user_id=eq.{user_id}'
    return supa.select('inventory', query)


def load_last_checks(supa: Supa, inventory_id: str, limit: int = 10) -> list[dict]:
    """Lädt die letzten X Checks für ein Gerät."""
    return supa.select('monitor_status',
                   f'select=id,is_up,latency_ms,checked_at&inventory_id=eq.{inventory_id}&order=checked_at.desc&limit={limit}')


def get_or_create_anomaly(supa: Supa, inventory_id: str, anomaly_type: str) -> dict | None:
    """Findet existierende nicht-acknowledgte Anomalie oder gibt None zurück."""
    # Check ob bereits existiert
    existing = supa.select('monitor_anomalies',
                          f'select=id,count&inventory_id=eq.{inventory_id}&type=eq.{anomaly_type}&acknowledged=eq.f&order=last_seen.desc&limit=1')
    return existing[0] if existing else None


def update_anomaly(supa: Supa, inventory_id: str, anomaly_type: str, severity: str, message: str) -> None:
    """Erstellt oder aktualisiert eine Anomalie."""
    existing = get_or_create_anomaly(supa, inventory_id, anomaly_type)
    now = datetime.now(timezone.utc).isoformat()

    if existing:
        # Update existierende
        supa.update('monitor_anomalies',
                   {'id': existing['id']},
                   {'last_seen': now, 'count': existing.get('count', 1) + 1})
    else:
        # Neue Anomalie
        supa.insert('monitor_anomalies', {
            'inventory_id': inventory_id,
            'type': anomaly_type,
            'severity': severity,
            'message': message,
            'first_seen': now,
            'last_seen': now,
            'count': 1
        })


def clear_anomaly_if_resolved(supa: Supa, inventory_id: str, anomaly_type: str) -> None:
    """Löscht oder acknowledged eine Anomalie wenn das Problem behoben ist."""
    existing = get_or_create_anomaly(supa, inventory_id, anomaly_type)
    if existing:
        supa.update('monitor_anomalies',
                   {'id': existing['id']},
                   {'acknowledged': True, 'acknowledged_at': datetime.now(timezone.utc).isoformat()})


def check_anomalies(supa: Supa, device: dict, result: PingResult, check_history: list[dict]) -> list[dict]:
    """Prüft auf Anomalien und gibt Liste der gefundenen Probleme zurück."""
    anomalies_found = []
    now = datetime.now(timezone.utc)

    # 1. Offline-Check: Wie oft offline in den letzten X Checks?
    recent_checks = check_history[:OFFLINE_THRESHOLD]
    offline_count = sum(1 for c in recent_checks if not c.get('is_up', True))

    if offline_count >= OFFLINE_THRESHOLD:
        msg = f"{OFFLINE_THRESHOLD}x offline in最近的 {len(recent_checks)} checks"
        update_anomaly(supa, device['id'], 'offline', 'critical', msg)
        anomalies_found.append(('critical', 'offline', msg))
    else:
        clear_anomaly_if_resolved(supa, device['id'], 'offline')

    # 2. Hohe Latenz
    if result.latency_ms and result.latency_ms > HIGH_LATENCY_MS:
        msg = f"Latenz {result.latency_ms:.0f}ms > {HIGH_LATENCY_MS}ms"
        update_anomaly(supa, device['id'], 'high_latency', 'warning', msg)
        anomalies_found.append(('warning', 'high_latency', msg))

    # 3. Stale (kein Check seit X Sekunden)
    if check_history:
        last_check = check_history[0]
        last_time = datetime.fromisoformat(last_check['checked_at'].replace('Z', '+00:00'))
        sec_ago = (now - last_time).total_seconds()
        if sec_ago > STALE_SEC:
            msg = f"Seit {int(sec_ago)}s kein Check mehr"
            update_anomaly(supa, device['id'], 'stale', 'warning', msg)

    # 4. Flapping (oft up/down)
    if len(check_history) >= FLAP_THRESHOLD:
        statuses = [c.get('is_up', True) for c in check_history[:FLAP_THRESHOLD]]
        if statuses != [statuses[0]] * len(statuses):
            msg = f"Status wechselt oft: {statuses}"
            update_anomaly(supa, device['id'], 'flapping', 'warning', msg)
            anomalies_found.append(('warning', 'flapping', msg))

    return anomalies_found


def write_status(supa: Supa, inventory_id: str, host: str, result: PingResult, user_id: Optional[str] = None) -> None:
    payload = {
        'inventory_id': inventory_id,
        'host_identifier': host,
        'is_up': result.is_up,
        'latency_ms': result.latency_ms,
        'error': result.error,
        'checked_at': datetime.now(timezone.utc).isoformat(),
    }
    if user_id:
        payload['user_id'] = user_id
        
    supa.insert('monitor_status', payload)

    # Inventory Status updaten (online/offline)
    try:
        status = 'online' if result.is_up else 'offline'
        supa.update('inventory', {'id': inventory_id}, {'status': status})
    except Exception as e:
        print(f'[warn] Konnte Inventory nicht updaten: {e}')


def run_round(supa: Supa, timeout_sec: int, user_id: Optional[str] = None) -> None:
    devices = load_inventory(supa)
    if not devices:
        print('[info] Keine Geräte mit IP-Adresse im Inventar.')
        return

    print(f'[info] Prüfe {len(devices)} Hosts…')
    for dev in devices:
        host = (dev.get('ip_address') or '').strip()
        if not host:
            continue

        ping_type = dev.get('ping_type', 'icmp')
        ping_port = dev.get('ping_port', 80)

        if ping_type == 'icmp':
            result = ping(host, timeout_sec=timeout_sec)
        elif ping_type == 'port':
            result = check_port(host, ping_port, timeout_sec=timeout_sec)
        elif ping_type == 'ssl':
            result = check_port(host, ping_port, timeout_sec=timeout_sec)
            if result.is_up:
                is_valid, ssl_info = check_ssl(host, ping_port)
                if not is_valid:
                    days = ssl_info.get('days_left', 0)
                    result = PingResult(is_up=False, latency_ms=result.latency_ms,
                                     error=f"SSL invalid/expiert in {days} days")
        else:
            result = ping(host, timeout_sec=timeout_sec)

        status = 'UP' if result.is_up else 'DOWN'
        latency = f'{result.latency_ms:.1f}ms' if result.latency_ms is not None else '–'
        tag = f'[{status}]'.ljust(7)
        err_txt = f'   err: {result.error}' if result.error else ''
        print(f'  {tag} {dev["name"]:<28} {host:<16} {latency}{err_txt}')
        try:
            write_status(supa, dev['id'], host, result, user_id=user_id)

            # Anomalien prüfen (nach dem Schreiben!)
            check_history = load_last_checks(supa, dev['id'], limit=10)
            anomalies = check_anomalies(supa, dev, result, check_history)
            for sev, atype, msg in anomalies:
                print(f'       [!] {sev.upper()}: {atype} - {msg}')
                # Telegram Alert senden
                from alert import send_telegram
                send_telegram(f"🔔 Anomalie: {dev['name']}\n{sev.upper()}: {atype}\n{msg}")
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

    # Monitor Status setzen
    MONITOR_NAME = 'System-Monitor'
    try:
        # Check ob Monitor-Eintrag existiert
        existing = supa.select('inventory', f'name=eq.{MONITOR_NAME}')
        if existing:
            supa.update('inventory', {'id': existing[0]['id']}, {'status': 'online'})
            print(f'[info] Monitor läuft')
        else:
            #Neu anlegen
            supa.insert('inventory', {
                'name': MONITOR_NAME,
                'type': 'System',
                'status': 'online',
                'hostname': platform.node(),
                'notes': 'AdminShell Monitoring Script'
            })
            print(f'[info] Monitor gestartet')
    except Exception as e:
        print(f'[warn] Monitor-Status: {e}')

    # Telegram Alert starten
    from alert import load_env_alert, setup_alert_config
    script_dir = os.path.dirname(os.path.abspath(__file__))
    load_env_alert(os.path.join(script_dir, '.env'))

    if not args.loop:
        run_round(supa, timeout_sec)
        return 0

    print(f'[info] Loop-Modus · Pause {sleep_sec}s zwischen Runden. Strg+C zum Beenden.')
    try:
        while True:
            run_round(supa, timeout_sec)
            time.sleep(sleep_sec)
    except KeyboardInterrupt:
        # Monitor offline setzen beim Beenden
        try:
            existing = supa.select('inventory', f'name=eq.{MONITOR_NAME}')
            if existing:
                supa.update('inventory', {'id': existing[0]['id']}, {'status': 'offline'})
                print(f'[info] Monitor gestoppt - Status auf offline')
        except:
            pass
        print('\n[info] Beendet.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
