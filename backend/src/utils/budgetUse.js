// How much of the budgets of projects is used (#10): the billed figures of the report, over the whole life of a project. Each
// entry is rounded by its customer's rule (utils/rounding.js) and the hours of a project in each calendar month (in the time
// zone) are rounded up to the customer's billable unit (utils/billableUnit.js), exactly as the report of that month does, then
// the months are added up. A running entry counts 0 until it is stopped, like in the reports.

const { reportAmounts } = require('./amounts');
const { unitOfEntry } = require('./billableUnit');
const { withBilledHours } = require('./rounding');

// entries: the priced entries (hourly_rate of their month) with project_id, start_time, end_time and the customer's billing
// options; globalRule and globalUnit: the rounding rule and billable unit of the settings.
// Returns a Map of project id to { minutes, cents }: the billed minutes and the amount in cents.
function budgetUse(entries, globalRule, globalUnit, timeZone) {
  const monthOf = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: 'numeric' });
  const months = new Map();
  for (const entry of withBilledHours(entries, globalRule)) {
    // A month of one customer: the unit applies to the projects of a customer
    const key = `${monthOf.format(new Date(entry.start_time))}|${entry.customer_id}`;
    months.set(key, [...(months.get(key) ?? []), entry]);
  }
  const use = new Map();
  for (const monthEntries of months.values()) {
    const unit = unitOfEntry(monthEntries[0], globalUnit);
    for (const project of reportAmounts(monthEntries, unit).projects) {
      const total = use.get(project.projectId) ?? { minutes: 0, cents: 0 };
      use.set(project.projectId, { minutes: total.minutes + project.minutes, cents: total.cents + project.cents });
    }
  }
  return use;
}

module.exports = { budgetUse };
