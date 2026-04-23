# AdminShell · Python Scripts

Dieser Ordner enthält Helper-Scripts, die im Hintergrund laufen und Daten nach
Supabase schreiben, die das Frontend dann live anzeigt.

## `monitor.py` — Netzwerk-Monitor

Pingt alle Geräte aus der `inventory`-Tabelle (die eine `ip_address` haben) und
schreibt das Ergebnis in `monitor_status`. Das Modul **Netzwerk-Monitor** im
Frontend lädt automatisch die jüngsten Werte und zeigt Online/Offline/Latenz.

### Setup (einmalig)

```bash
cd admin-shell/python

# 1) Abhängigkeiten installieren
pip install -r requirements.txt

# 2) .env anlegen
cp .env.example .env    # oder unter Windows manuell kopieren
# Dann SUPABASE_URL + SUPABASE_KEY in .env eintragen.
```

### Einmaliger Durchlauf

```bash
python monitor.py
```

Output sieht so aus:

```
[info] Verbunden mit https://xxx.supabase.co
[info] Prüfe 4 Hosts…
  [UP]   Firewall OPNsense            10.0.0.1         0.8ms
  [UP]   Switch Core                  10.0.0.2         1.2ms
  [UP]   NAS Synology                 10.0.0.10        3.4ms
  [DOWN] Server Proxmox               10.0.0.20        –   err: timeout
```

### Endlosschleife (Hintergrund-Monitoring)

```bash
python monitor.py --loop
```

Pausiert zwischen den Runden `SLEEP_BETWEEN_ROUNDS_SEC` Sekunden (Default 30s).
Mit **Strg+C** beenden.

### Automatisch starten

**Windows (Taskplaner):**
Neue Aufgabe → Trigger: Bei Anmeldung → Aktion: Programm starten →
`python.exe` mit Argument `C:\Users\<du>\AdminShell\admin-shell\python\monitor.py --loop`.

**Linux (systemd user unit):**
`~/.config/systemd/user/adminshell-monitor.service`:

```ini
[Unit]
Description=AdminShell network monitor

[Service]
Type=simple
ExecStart=/usr/bin/python3 /home/<du>/adminshell/admin-shell/python/monitor.py --loop
Restart=on-failure

[Install]
WantedBy=default.target
```

Dann:

```bash
systemctl --user enable --now adminshell-monitor.service
journalctl --user -u adminshell-monitor.service -f
```

### Wie das Modul die Daten liest

Das Modul lädt beim Öffnen **die letzten 500 Status-Einträge** und dedupliziert
im Browser auf "jüngster Status pro Gerät". Dadurch funktioniert das Frontend
auch ohne zusätzlichen View/Function in Supabase. Wenn die History-Tabelle sehr
groß wird, können wir später einen SQL-View für den neuesten Status anlegen.

---

## `backup_wrapper.py` — Backup-Lauf-Logger

Wrapt einen beliebigen Shell-Befehl (rsync, borg, vzdump, robocopy, …), misst
Dauer und Exit-Code und schreibt das Ergebnis als Eintrag in `backup_runs`.
Aktualisiert auch die denormalisierten Felder am Job, sodass die Übersicht
im Frontend sofort stimmt.

### Verwendung

```bash
# Per Job-UUID (am saubersten, z.B. in Cron/Taskplaner)
python backup_wrapper.py \
  --job-id 2c0a83a4-xxxx-xxxx-xxxx-xxxxxxxxxxxx \
  --cmd "rsync -a --delete /data/ /backup/data/" \
  --size-dir /backup/data

# Per Job-Name (praktisch beim manuellen Testen)
python backup_wrapper.py --job-name "Proxmox VMs" --cmd "vzdump --all --dumpdir /backup" --shell
```

### Optionen

| Flag | Bedeutung |
|---|---|
| `--job-id UUID` | Eindeutige Referenz auf `backup_jobs.id`. Bevorzugt. |
| `--job-name TEXT` | Alternative: Lookup per Job-Name (exakt). |
| `--cmd "…"` | Auszuführender Befehl. Pflicht. |
| `--shell` | Ausführung über Shell (Pipes, Umleitungen, `&&`). |
| `--size-dir PATH` | Ordner, dessen Gesamtgröße nach Lauf ermittelt wird. Geht in `size_bytes`. |

### Cron-Beispiel (Linux)

```cron
# Täglich um 02:00 die Daten sichern und den Status nach Supabase schreiben
0 2 * * * /usr/bin/python3 /opt/adminshell/python/backup_wrapper.py \
  --job-id 2c0a83a4-xxxx --cmd "rsync -a /data/ /backup/" --size-dir /backup
```

### Taskplaner-Beispiel (Windows)

- Programm: `python.exe`
- Argumente:
  `C:\Users\du\AdminShell\admin-shell\python\backup_wrapper.py --job-id 2c0a83a4-... --cmd "robocopy C:\Data D:\Backup /MIR"`

---

## `log_tailer.py` — Log-Dateien nach Supabase streamen

Tailt eine Datei wie `tail -f`, erkennt Level (CRITICAL/ERROR/WARNING/INFO/DEBUG)
anhand Schlüsselwörtern und schreibt jede neue Zeile in die `logs`-Tabelle.

### Verwendung

```bash
# Nur neue Zeilen ab jetzt
python log_tailer.py --file /var/log/syslog --source syslog --hostname pve01

# Zusätzlich bestehende Zeilen einlesen (einmalige Migration)
python log_tailer.py --file /var/log/nginx/error.log --source nginx --hostname pve01 --from-start
```

### Optionen

| Flag | Bedeutung |
|---|---|
| `--file PATH` | Pfad zur Log-Datei. Pflicht. |
| `--source TEXT` | Wert für `logs.source` (z.B. `syslog`, `nginx`). Pflicht. |
| `--hostname TEXT` | Optionaler Host-Identifier. |
| `--from-start` | Erst bestehende Zeilen komplett laden, dann weiter tailen. |

### Hinweise

- **Level-Erkennung** ist heuristisch (Regex auf Schlüsselwörter). Falls nichts
  matched, wird `info` gesetzt.
- **Mehrere Dateien** → mehrere Terminal-Sessions / systemd-Units, jeweils
  mit eigener `--source`.
- Für Windows Event Log gibt's keinen Tailer — dafür braucht's ein separates
  Script (später).

