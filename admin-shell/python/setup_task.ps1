# AdminShell - Monitor als Windows Scheduled Task einrichten
# Öffne Windows Terminal / PowerShell als ADMIN (Rechtsklick > Als Administrator ausführen)

$scriptDir = "$env:USERPROFILE\Desktop\AdminShell\admin-shell\python"
$exePath = "python.exe"
$scriptPath = "monitor.py"
$taskName = "AdminShell-Monitor"

# Prüfen ob Task schon existiert
$existing = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if ($existing) {
    Write-Host "[!] Task '$taskName' existiert bereits."
    Write-Host "[i] Zum Entfernen: Unregister-ScheduledTask -TaskName '$taskName' -Confirm:`$false"
    exit
}

# Task erstellen
$action = New-ScheduledTaskAction -Execute $exePath -Argument "--loop" -WorkingDirectory $scriptPath
$trigger = New-ScheduledTaskTrigger -AtStartup
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -RunOnlyIfNetworkAvailable:$false -DontStopIfGoingOnBatteries:$true

Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Description "AdminShell Netzwerk-Monitor - läuft beim PC-Start"

Write-Host "[OK] Task '$taskName' erstellt!"
Write-Host "[i] Der Monitor startet jetzt automatisch beim PC-Start."
Write-Host "[i] Zum Testen: Start-ScheduledTask -TaskName '$taskName'"
Write-Host "[i] Zum Stoppen: Stop-ScheduledTask -TaskName '$taskName'"