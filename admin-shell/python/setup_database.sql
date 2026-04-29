-- AdminShell Database Setup
-- Führe dieses Script im Supabase SQL Editor aus

-- ============================================
-- 1. monitor_anomalies: Erkannte Anomalien speichern
-- ============================================
CREATE TABLE IF NOT EXISTS monitor_anomalies (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  inventory_id UUID NOT NULL REFERENCES inventory(id),
  type TEXT NOT NULL,  -- 'offline', 'high_latency', 'stale', 'flapping'
  severity TEXT NOT NULL,  -- 'warning', 'critical'
  message TEXT,
  first_seen TIMESTAMPTZ DEFAULT now(),
  last_seen TIMESTAMPTZ DEFAULT now(),
  count INT DEFAULT 1,
  acknowledged BOOLEAN DEFAULT false,
  acknowledged_by TEXT,
  acknowledged_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- ============================================
-- 2. alerts: Alert-Konfiguration (Telegram/Email)
-- ============================================
CREATE TABLE IF NOT EXISTS alerts (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL,  -- 'telegram', 'email'
  config JSONB,  -- {chat_id: ..., token: ...} oder {email: ..., smtp: ...}
  enabled BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- ============================================
-- 3. alert_logs: Alert-Verläufe
-- ============================================
CREATE TABLE IF NOT EXISTS alert_logs (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  alert_id UUID REFERENCES alerts(id),
  anomaly_id UUID REFERENCES monitor_anomalies(id),
  sent_at TIMESTAMPTZ DEFAULT now(),
  status TEXT,  -- 'sent', 'failed'
  response TEXT
);

-- ============================================
-- RLS einschalten
-- ============================================
ALTER TABLE monitor_anomalies ENABLE ROW LEVEL SECURITY;
ALTER TABLE alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE alert_logs ENABLE ROW LEVEL SECURITY;

-- Policies: Alles erlauben für anon (anonymus)
DROP POLICY IF EXISTS "anon_all_anomalies" ON monitor_anomalies;
CREATE POLICY "anon_all_anomalies" ON monitor_anomalies FOR ALL TO anon USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "anon_all_alerts" ON alerts;
CREATE POLICY "anon_all_alerts" ON alerts FOR ALL TO anon USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "anon_all_alert_logs" ON alert_logs;
CREATE POLICY "anon_all_alert_logs" ON alert_logs FOR ALL TO anon USING (true) WITH CHECK (true);

-- ============================================
-- Index für bessere Performance
-- ============================================
CREATE INDEX IF NOT EXISTS idx_monitor_anomalies_inv ON monitor_anomalies(inventory_id);
CREATE INDEX IF NOT EXISTS idx_monitor_anomalies_severity ON monitor_anomalies(severity);
CREATE INDEX IF NOT EXISTS idx_monitor_anomalies_ack ON monitor_anomalies(acknowledged);
CREATE INDEX IF NOT EXISTS idx_alert_logs_alert ON alert_logs(alert_id);