-- The hourly rate of a project with a history (#13): a rate applies from a month, so raising it does not change the amounts of
-- earlier reports. An entry is priced with the rate valid in the month it starts in. valid_from is the first day of a month,
-- or 1970-01-01 for the first rate of a project ("since the beginning", so every entry has one). Every existing project gets its
-- current rate as that first entry, so no report changes. projects.hourly_rate stays as it was (the first rate, or the rate of
-- a project without any history row) and is only a fallback: the rate valid today is read from this table. The checks have
-- explicit names. One transaction; every statement can run again.
BEGIN;
CREATE TABLE IF NOT EXISTS project_rates (
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  valid_from DATE NOT NULL,
  hourly_rate DECIMAL(10, 2) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT project_rates_pkey PRIMARY KEY (project_id, valid_from)
);
ALTER TABLE project_rates DROP CONSTRAINT IF EXISTS project_rates_rate_check;
ALTER TABLE project_rates ADD CONSTRAINT project_rates_rate_check CHECK (hourly_rate >= 0);
ALTER TABLE project_rates DROP CONSTRAINT IF EXISTS project_rates_month_check;
ALTER TABLE project_rates ADD CONSTRAINT project_rates_month_check CHECK (valid_from = DATE '1970-01-01' OR EXTRACT(DAY FROM valid_from) = 1);
INSERT INTO project_rates (project_id, valid_from, hourly_rate)
  SELECT id, DATE '1970-01-01', COALESCE(hourly_rate, 0) FROM projects
  ON CONFLICT (project_id, valid_from) DO NOTHING;
COMMIT;
