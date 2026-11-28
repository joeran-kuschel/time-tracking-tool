-- Billable and non-billable entries (#11): billable is TRUE for time that is billed (the default, so every existing entry
-- stays billable) and FALSE for time that is tracked but not billed (internal work, goodwill). A non-billable entry counts
-- 0 in every billed figure (reports, amounts, invoices, the Dashboard's billing, budgets) and is left out of the reports.
ALTER TABLE time_entries ADD COLUMN IF NOT EXISTS billable BOOLEAN NOT NULL DEFAULT TRUE;
