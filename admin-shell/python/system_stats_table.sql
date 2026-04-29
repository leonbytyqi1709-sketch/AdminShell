-- System-Stats Tabelle
CREATE TABLE IF NOT EXISTS system_stats (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  hostname TEXT NOT NULL,
  cpu_percent FLOAT,
  cpu_cores INT,
  memory_total_gb FLOAT,
  memory_used_gb FLOAT,
  memory_percent FLOAT,
  disk_total_gb FLOAT,
  disk_used_gb FLOAT,
  disk_percent FLOAT,
  collected_at TIMESTAMPTZ DEFAULT now()
);

-- RLS
ALTER TABLE system_stats ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "anon_all_system_stats" ON system_stats;
CREATE POLICY "anon_all_system_stats" ON system_stats FOR ALL TO anon USING (true) WITH CHECK (true);

-- Index
CREATE INDEX IF NOT EXISTS idx_system_stats_time ON system_stats(collected_at DESC);