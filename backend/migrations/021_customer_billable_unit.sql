-- Customers: an own smallest billable unit that overrides the global setting (#91). NULL means "use the global setting"
-- (every existing customer); 0 means no unit for this customer; 30 and 60 are a half hour and an hour, the same list as
-- settings.billable_unit_minutes (migration 020). The check has an explicit name and allows NULL explicitly (pg-mem, the
-- test database, would otherwise refuse a NULL in an IN check). Every statement can run again.
ALTER TABLE customers ADD COLUMN IF NOT EXISTS billable_unit_minutes SMALLINT;
ALTER TABLE customers DROP CONSTRAINT IF EXISTS customers_billable_unit_minutes_check;
ALTER TABLE customers ADD CONSTRAINT customers_billable_unit_minutes_check
  CHECK (billable_unit_minutes IS NULL OR billable_unit_minutes IN (0, 30, 60));
