"""
AdminShell · Telegram Bot Command Handler
===================================
Verarbeitet Befehle von Telegram und führt Aktionen aus.

Befehle:
/list     - Alle Geräte auflisten
/status   - Status aller Geräte
/on [name] - Gerät auf online setzen
/off [name] - Gerät auf offline setzen
/help     - Diese Hilfe
"""
from __future__ import annotations

import os
import sys
import json
import threading
import urllib.request
import time
from datetime import datetime, timezone
from supa import Supa, SupaError, load_env


# Bot-Config
def load_config(path: str) -> tuple[str, str]:
    load_env(path)
    token = os.getenv('TELEGRAM_BOT_TOKEN')
    chat_id = os.getenv('TELEGRAM_CHAT_ID')
    return token, chat_id


def send_message(token: str, chat_id: str, text: str) -> bool:
    """Sendet Nachricht an Benutzer."""
    url = f'https://api.telegram.org/bot{token}/sendMessage'
    data = {'chat_id': chat_id, 'text': text, 'parse_mode': 'Markdown'}
    try:
        req = urllib.request.Request(url, data=json.dumps(data).encode('utf-8'),
                            headers={'Content-Type': 'application/json'}, method='POST')
        with urllib.request.urlopen(req, timeout=10) as resp:
            return json.loads(resp.read().decode('utf-8')).get('ok', False)
    except Exception as e:
        print(f'[bot] Fehler: {e}')
        return False


def get_updates(token: str, offset: int = 0) -> list:
    """Holt Updates vom Bot."""
    url = f'https://api.telegram.org/bot{token}/getUpdates?timeout=30'
    if offset > 0:
        url += f'&offset={offset}'
    try:
        req = urllib.request.Request(url)
        with urllib.request.urlopen(req, timeout=35) as resp:
            data = json.loads(resp.read().decode('utf-8'))
            return data.get('result', [])
    except Exception as e:
        print(f'[bot] Update-Fehler: {e}')
        return []


def process_command(supa: Supa, token: str, chat_id: str, text: str, msg_id: int) -> str:
    """Verarbeitet einen Befehl und gibt Antwort zurück."""
    parts = text.strip().split()
    cmd = parts[0].lower() if parts else ''

    # /help
    if cmd == '/help':
        return """*Verfügbare Befehle:*

/list      - Alle Geräte
/status    - Status aller Geräte
/on [Name]  - Gerät auf online setzen
/off [Name] - Gerät auf offline setzen
/help      - Diese Hilfe"""

    # /list
    if cmd == '/list':
        try:
            devices = supa.select('inventory', 'select=id,name,type,ip_address,status&order=name')
            if not devices:
                return "Keine Geräte gefunden."
            lines = ["*Geräte:*"]
            for d in devices:
                status = d.get('status', 'online')
                emoji = '🟢' if status == 'online' else ('🔴' if status == 'offline' else '⚠️')
                lines.append(f"{emoji} {d.get('name','?')} ({d.get('type','-')})")
            return '\n'.join(lines)
        except Exception as e:
            return f"Fehler: {e}"

    # /status
    if cmd == '/status':
        try:
            # Hole Monitor-Status
            devices = supa.select('inventory', 'select=id,name&ip_address=not.is.null')
            if not devices:
                return "Keine überwachten Geräte."
            lines = ["*Monitor-Status:*"]
            for d in devices:
                latest = supa.select('monitor_status',
                                 f'is_up&inventory_id=eq.{d["id"]}&order=checked_at.desc&limit=1')
                if latest:
                    is_up = latest[0].get('is_up', False)
                    lat = latest[0].get('latency_ms')
                    emoji = '🟢' if is_up else '🔴'
                    lat_str = f" ({lat:.0f}ms)" if lat else ""
                    lines.append(f"{emoji} {d.get('name','?')}{lat_str}")
                else:
                    lines.append(f"⚪ {d.get('name','?')} (unbekannt)")
            return '\n'.join(lines)
        except Exception as e:
            return f"Fehler: {e}"

    # /on [name]
    if cmd == '/on' and len(parts) > 1:
        name = ' '.join(parts[1:])
        try:
            dev = supa.select('inventory', f'name=eq.{name}')
            if not dev:
                return f"Gerät '{name}' nicht gefunden."
            supa.update('inventory', {'id': dev[0]['id']}, {'status': 'online'})
            return f"✅ Gerät '{name}' auf online gesetzt."
        except Exception as e:
            return f"Fehler: {e}"

    # /off [name]
    if cmd == '/off' and len(parts) > 1:
        name = ' '.join(parts[1:])
        try:
            dev = supa.select('inventory', f'name=eq.{name}')
            if not dev:
                return f"Gerät '{name}' nicht gefunden."
            supa.update('inventory', {'id': dev[0]['id']}, {'status': 'offline'})
            return f"🔴 Gerät '{name}' auf offline gesetzt."
        except Exception as e:
            return f"Fehler: {e}"

    # Unbekannt
    return f"Unbekannter Befehl: {cmd}\n/help für Hilfe"


def poll_messages(token: str, chat_id: str):
    """Polling-Loop für Nachrichten."""
    print('[bot] Polling gestartet...')
    supa = None
    offset = 0

    while True:
        try:
            # Erstmal Supabase verbinden wenn nötig
            if not supa:
                url = os.getenv('SUPABASE_URL')
                key = os.getenv('SUPABASE_KEY')
                if url and key:
                    supa = Supa(url, key)
                    print('[bot] Supabase verbunden')

            updates = get_updates(token, offset)
            for upd in updates:
                msg = upd.get('message', {})
                text = msg.get('text', '')
                from_id = str(msg.get('from', {}).get('id', ''))

                # Nur von unserem Chat!
                if from_id == chat_id and text.startswith('/'):
                    print(f'[bot] Befehl: {text}')
                    if not supa:
                        send_message(token, chat_id, "⚠️ Supabase nicht verbunden!")
                        continue

                    result = process_command(supa, token, chat_id, text, msg.get('message_id', 0))
                    send_message(token, chat_id, result)

                offset = upd.get('update_id', 0) + 1

        except Exception as e:
            print(f'[bot] Fehler: {e}')

        time.sleep(2)


def main():
    script_dir = os.path.dirname(os.path.abspath(__file__))
    token, chat_id = load_config(os.path.join(script_dir, '.env'))

    if not token or not chat_id:
        print('[bot] FEHLER: Telegram-Config fehlt in .env')
        return 1

    # Init Supabase
    load_env(os.path.join(script_dir, '.env'))
    url = os.getenv('SUPABASE_URL')
    key = os.getenv('SUPABASE_KEY')
    if not url or not key:
        print('[bot] FEHLER: Supabase-Config fehlt')
        return 1

    supa = Supa(url, key)
    print(f'[bot] Bot bereit!')

    # Sende Willkommensnachricht
    send_message(token, chat_id, """🤖 *AdminShell Bot aktiv!*

Befehle:
/list      - Alle Geräte
/status    - Monitor-Status
/on [Name]  - Gerät online setzen
/off [Name] - Gerät offline setzen
/help     - Hilfe

Probier /list!""")

    # Starte Polling
    poll_messages(token, chat_id)
    return 0


if __name__ == '__main__':
    sys.exit(main())