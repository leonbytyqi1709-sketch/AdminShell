-- AdminShell Datenbank-Erweiterungen
-- Führe diese SQLs im Supabase SQL Editor aus

-- 1. Erweiterte Inventory-Felder
ALTER TABLE inventory ADD COLUMN IF NOT EXISTS ping_type TEXT DEFAULT 'icmp';
ALTER TABLE inventory ADD COLUMN IF NOT EXISTS ping_port INT;
ALTER TABLE inventory ADD COLUMN IF NOT EXISTS auto_reboot BOOLEAN DEFAULT false;
ALTER TABLE inventory ADD COLUMN IF NOT EXISTS last_reboot TIMESTAMPTZ;

-- 2. Speedtest-Tabelle
CREATE TABLE IF NOT EXISTS speedtests (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    device_id UUID REFERENCES inventory(id),
    download_mbps FLOAT,
    upload_mbps FLOAT,
    ping_ms FLOAT,
    server TEXT,
    tested_at TIMESTAMPTZ DEFAULT now()
);

-- 3. monitor_status erweitern
ALTER TABLE monitor_status ADD COLUMN IF NOT EXISTS port INT;
ALTER TABLE monitor_status ADD COLUMN IF NOT EXISTS ssl_days_left INT;
ALTER TABLE monitor_status ADD COLUMN IF NOT EXISTS ssl_valid BOOLEAN;

-- 4. Top Talkers Log (optional)
CREATE TABLE IF NOT EXISTS top_talkers_log (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    device_id UUID REFERENCES inventory(id),
    bytes_sent BIGINT DEFAULT 0,
    bytes_recv BIGINT DEFAULT 0,
    connections INT DEFAULT 0,
    logged_at TIMESTAMPTZ DEFAULT now()
);