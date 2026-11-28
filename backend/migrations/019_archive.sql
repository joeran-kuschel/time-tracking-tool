-- Archiving (#9): a customer or project that is no longer worked on leaves the daily lists but keeps its entries and
-- reports. NULL (the default) means active, so existing rows stay as they are. Archiving a customer does not touch the
-- archived_at of its projects; they are hidden through their customer and come back with it.
ALTER TABLE customers ADD COLUMN IF NOT EXISTS archived_at TIMESTAMP;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS archived_at TIMESTAMP;
