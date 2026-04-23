"""
AdminShell · Log-Tailer
=======================

Tailt eine Log-Datei (vergleichbar mit `tail -f`), erkennt den Level
anhand von Schlüsselwörtern und schreibt jede neue Zeile in die
`logs`-Tabelle in Supabase.

Beispiele:
    python log_tailer.py --file /var/log/syslog --source syslog --hostname pve01
    python log_tailer.py --file "C:\\ProgramData\\nginx\\logs\\error.log" --source nginx --hostname nas01
    python log_tailer.py --file /var/log/auth.log --source ssh --hostname fw01 --from-start

`--from-start` lädt einmal die komplette Datei und wechselt danach in den
Follow-Modus. Default: nur neue Zeilen ab jetzt.
"""
from __future__ import annotations

import argparse
import os
import re
import sys
import time
from datetime import datetime, timezone
from typing import Iterator, Optional

from dotenv import load_dotenv
from supabase import Client, create_client


LEVEL_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\b(CRITICAL|CRIT|FATAL|EMERGENCY|EMERG|ALERT)\b", re.IGNORECASE), "critical"),
    (re.compile(r"\b(ERROR|ERR|FAIL(ED)?)\b", re.IGNORECASE), "error"),
    (re.compile(r"\b(WARNING|WARN|NOTICE)\b", re.IGNORECASE), "warning"),
    (re.compile(r"\b(DEBUG|TRACE)\b", re.IGNORECASE), "debug"),
    (re.compile(r"\b(INFO|INFORMATION)\b", re.IGNORECASE), "info"),
]


def detect_level(line: str) -> str:
    for pattern, level in LEVEL_PATTERNS:
        if pattern.search(line):
            return level
    return "info"


def iter_new_lines(path: str) -> Iterator[str]:
    """Generator, der wie `tail -f` neue Zeilen liefert."""
    with open(path, "r", encoding="utf-8", errors="replace") as fh:
        fh.seek(0, os.SEEK_END)
        while True:
            line = fh.readline()
            if not line:
                time.sleep(0.5)
                continue
            yield line.rstrip("\n")


def write_log(client: Client, source: str, hostname: Optional[str], line: str) -> None:
    try:
        client.table("logs").insert({
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "level": detect_level(line),
            "source": source,
            "hostname": hostname,
            "message": line[:4000],
        }).execute()
    except Exception as exc:  # noqa: BLE001
        print(f"[warn] Konnte Zeile nicht schreiben: {exc}")


def load_existing(client: Client, path: str, source: str, hostname: Optional[str]) -> int:
    count = 0
    with open(path, "r", encoding="utf-8", errors="replace") as fh:
        for raw in fh:
            line = raw.rstrip("\n")
            if line.strip():
                write_log(client, source, hostname, line)
                count += 1
    return count


def main() -> int:
    parser = argparse.ArgumentParser(description="AdminShell Log-Tailer")
    parser.add_argument("--file", required=True, help="Pfad zur Log-Datei")
    parser.add_argument("--source", required=True, help="Quelle für die logs-Tabelle (z.B. syslog, nginx)")
    parser.add_argument("--hostname", default=None, help="Optionaler Hostname")
    parser.add_argument("--from-start", action="store_true", help="Auch bestehende Zeilen einlesen, danach weiter tailen")
    args = parser.parse_args()

    if not os.path.isfile(args.file):
        print(f"[fatal] Datei nicht gefunden: {args.file}")
        return 1

    script_dir = os.path.dirname(os.path.abspath(__file__))
    load_dotenv(os.path.join(script_dir, ".env"))
    url = os.getenv("SUPABASE_URL")
    key = os.getenv("SUPABASE_KEY")
    if not url or not key:
        print("[fatal] SUPABASE_URL / SUPABASE_KEY fehlen in .env")
        return 1

    client: Client = create_client(url, key)
    print(f"[info] Verbunden mit {url}")
    print(f"[info] Datei: {args.file} · source={args.source} · hostname={args.hostname or '–'}")

    if args.from_start:
        n = load_existing(client, args.file, args.source, args.hostname)
        print(f"[info] {n} bestehende Zeilen geschrieben. Wechsele in Tail-Modus…")

    print("[info] Warte auf neue Zeilen. Strg+C zum Beenden.")
    try:
        for line in iter_new_lines(args.file):
            if line.strip():
                write_log(client, args.source, args.hostname, line)
    except KeyboardInterrupt:
        print("\n[info] Beendet.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
