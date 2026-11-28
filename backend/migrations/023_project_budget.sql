-- A budget per project (#10): either hours (budget_hours) or an amount in EUR (budget_amount), for the whole life of the project,
-- or none (both NULL, the default, nothing changes for existing projects). The used part is counted from the billed hours of the
-- project's entries, like the reports (see utils/budgetUse.js). The checks have explicit names so a later migration can replace them.
ALTER TABLE projects ADD COLUMN IF NOT EXISTS budget_hours DECIMAL(10, 2);
ALTER TABLE projects ADD COLUMN IF NOT EXISTS budget_amount DECIMAL(12, 2);
ALTER TABLE projects DROP CONSTRAINT IF EXISTS projects_budget_hours_check;
ALTER TABLE projects ADD CONSTRAINT projects_budget_hours_check CHECK (budget_hours > 0);
ALTER TABLE projects DROP CONSTRAINT IF EXISTS projects_budget_amount_check;
ALTER TABLE projects ADD CONSTRAINT projects_budget_amount_check CHECK (budget_amount > 0);
ALTER TABLE projects DROP CONSTRAINT IF EXISTS projects_budget_one_check;
ALTER TABLE projects ADD CONSTRAINT projects_budget_one_check CHECK (budget_hours IS NULL OR budget_amount IS NULL);
