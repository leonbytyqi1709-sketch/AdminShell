# AdminShell - Telegram Bot als Scheduled Task einrichten
# Windows Terminal als ADMIN ausführen

$scriptDir = "$env:USERPROFILE\Desktop\AdminShell\admin-shell\python"
$taskName = "AdminShell-TelegramBot"

# Prüfen ob Task schon existiert
$existing = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if ($existing) {
    Write-Host "[!] Task '$taskName' existiert bereits."
    Write-Host "[i] Zum Entfernen: Unregister-ScheduledTask -TaskName '$taskName' -Confirm:`$false"
    exit
}

# Task erstellen
$action = New-ScheduledTaskAction -Execute "python.exe" -Argument "telegram_bot.py" -WorkingDirectory $scriptDir
$trigger = New-ScheduledTaskTrigger -AtStartup
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopIfGoingOnBatteries:$true -AllowStartOnDemand:$true

Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Description "AdminShell Telegram Bot - Fernbedienung"

Write-Host "[OK] Telegram Bot Task erstellt!"
Write-Host "[i] Der Bot startet automatisch beim PC-Start."