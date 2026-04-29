"""
AdminShell · Telegram Alert-Modul
=================================
Sendet Nachrichten via Telegram-Bot wenn Anomalien erkannt werden.

Benutzung:
    from alert import send_telegram, setup_alert_config
    
    # Token und Chat-ID setzen (einmalig)
    setup_alert_config("TOKEN", "CHAT_ID")
    
    # Nachricht senden
    send_telegram("Server ist offline!")
"""
from __future__ import annotations

import json
import os
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from datetime import datetime, timezone, timedelta
from typing import Optional

from supa import Supa, SupaError, load_env


@dataclass
class AlertConfig:
    token: str
    chat_id: str


_config: Optional[AlertConfig] = None


def load_env_alert(path: str) -> None:
    """Lädt Telegram-Config aus .env (TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID)."""
    global _config
    load_env(path)
    token = os.getenv('TELEGRAM_BOT_TOKEN')
    chat_id = os.getenv('TELEGRAM_CHAT_ID')
    if token and chat_id:
        _config = AlertConfig(token=token, chat_id=chat_id)
        print(f'[alert] Telegram konfiguriert: Chat {chat_id}')


def setup_alert_config(token: str, chat_id: str) -> None:
    """Setzt die Telegram-Config programmatisch."""
    global _config
    _config = AlertConfig(token=token, chat_id=chat_id)


def send_telegram(message: str, parse_mode: str = 'Markdown') -> bool:
    """
    Sendet eine Nachricht via Telegram-Bot.
    Returns True wenn erfolgreich, False bei Fehler.
    """
    global _config
    if not _config:
        print('[alert] Telegram nicht konfiguriert. Token/Chat-ID fehlen.')
        return False

    url = f'https://api.telegram.org/bot{_config.token}/sendMessage'
    data = {
        'chat_id': _config.chat_id,
        'text': message,
        'parse_mode': parse_mode,
    }

    try:
        req = urllib.request.Request(
            url,
            data=json.dumps(data).encode('utf-8'),
            headers={
                'Content-Type': 'application/json',
                'User-Agent': 'AdminShell/1.0',
            },
            method='POST'
        )
        with urllib.request.urlopen(req, timeout=10) as resp:
            result = json.loads(resp.read().decode('utf-8'))
            if result.get('ok'):
                print(f'[alert] Gesendet: {message[:50]}...')
                return True
            else:
                print(f'[alert] Fehler: {result.get("description")}')
                return False
    except Exception as e:
        print(f'[alert] Senden fehlgeschlagen: {e}')
        return False


def format_anomaly_alert(inventory_name: str, anomaly_type: str, severity: str, message: str, count: int = 1) -> str:
    """Formatiert eine Anomalie als Telegram-Nachricht."""
    emoji = '🔴' if severity == 'critical' else '⚠️'
    type_label = {
        'offline': 'Nicht erreichbar',
        'high_latency': 'Hohe Latenz',
        'stale': 'Kein Check mehr',
        'flapping': 'Instabil',
    }.get(anomaly_type, anomaly_type)

    return f"""
{emoji} *Anomalie erkannt*

*Gerät:* {inventory_name}
*Typ:* {type_label}
*Severity:* {severity.upper()}
*Nachricht:* {message}
*Vorgekommen:* {count}x
*Zeit:* {datetime.now(timezone.utc).strftime('%H:%M:%S')} UTC
""".strip()


def send_alert_if_needed(supa: Supa, inventory_id: str, inventory_name: str, anomaly_type: str, severity: str, message: str, count: int = 1) -> bool:
    """
    Sendet Alert nur wenn in den letzten 24h noch keiner gesendet wurde.
    Returns True wenn Alert gesendet wurde.
    """
    if not _config:
        return False

    # Check ob heute schon Alert gesendet wurde (verhindert Spam)
    from datetime import timedelta
    cutoff = (datetime.now(timezone.utc) - timedelta(hours=24)).isoformat()

    existing = supa.select('alert_logs',
                         f'alert_id=not.is.null&anomaly_id=not.is.null&sent_at=gte.{cutoff}&order=sent_at.desc&limit=1')

    if existing:
        print(f'[alert] Bereits Alert heute gesendet, überspringen.')
        return False

    # Alert senden
    text = format_anomaly_alert(inventory_name, anomaly_type, severity, message, count)
    success = send_telegram(text)

    # Loggen
    try:
        # Hole anomaly_id
        ano = supa.select('monitor_anomalies',
                        f'id&inventory_id=eq.{inventory_id}&type=eq.{anomaly_type}&acknowledged=eq.f&limit=1')
        if ano:
            supa.insert('alert_logs', {
                'anomaly_id':ano[0]['id'],
                'status': 'sent' if success else 'failed',
                'response': text[:200] if success else 'failed to send',
            })
    except Exception as e:
        print(f'[alert] Loggen fehlgeschlagen: {e}')

    return success


if __name__ == '__main__':
    # Test: Config aus .env laden und Testnachricht senden
    import sys
    script_dir = os.path.dirname(os.path.abspath(__file__))
    load_env_alert(os.path.join(script_dir, '.env'))

    if _config:
        print('[alert] Sende Testnachricht...')
        send_telegram('🔔 *AdminShell Alert* aktiviert!\n\nDu wirst benachrichtigt wenn Geräte offline gehen.')
    else:
        print('[alert] FEHLER: Bitte TELEGRAM_BOT_TOKEN und TELEGRAM_CHAT_ID in .env eintragen')
        sys.exit(1)