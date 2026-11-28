-- Settings: the smallest billable unit of a project's hours in a month (#91). billable_unit_minutes is 0 (no unit, the
-- default, nothing changes), 30 (half hour) or 60 (hour): in reports, the hours of each project in a month are added up
-- and rounded up to the unit. It is separate from the rounding of single entries (007) and can be combined with it. Stored
-- entries are never changed. The check has an explicit name so a later migration can replace it.
ALTER TABLE settings ADD COLUMN IF NOT EXISTS billable_unit_minutes SMALLINT NOT NULL DEFAULT 0
  CONSTRAINT settings_billable_unit_minutes_check CHECK (billable_unit_minutes IN (0, 30, 60));
