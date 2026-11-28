// What the billable unit adds to the billing figures of a month (the Dashboard and the month summary). The client sums
// entries itself (summary.js); a unit rounds the hours of each project in the whole month, which no single entry can carry,
// so the server gives the difference per project and the client adds it. The rule is the report's: reportAmounts with the
// unit of the entry's customer (utils/billableUnit.js).

const { reportAmounts, decimal } = require('./amounts');
const { unitOfEntry } = require('./billableUnit');

// The adjustments of the entries of one month, as [{ projectId, minutes, amount }] (amount a string with two decimals, in
// euros). The entries come with billed_hours where a rounding rule applies (utils/rounding.js) and need project_id,
// project_name, hourly_rate and customer_id. Only projects where the unit changes the figures are listed: a project that
// is already on the unit has none, but one whose amount changes by a cent (billed minutes x rate rounded once, against the
// sum of its entries) does, so the figures equal the report. globalUnit: the unit of the settings in minutes.
function monthAdjustments(entries, globalUnit = 0) {
  const byCustomer = new Map();
  for (const entry of entries) {
    byCustomer.set(entry.customer_id, [...(byCustomer.get(entry.customer_id) ?? []), entry]);
  }
  const adjustments = [];
  for (const own of byCustomer.values()) {
    const unit = unitOfEntry(own[0], globalUnit);
    if (!(unit > 0)) continue;
    for (const project of reportAmounts(own, unit).projects) {
      if (project.adjustmentMinutes !== 0 || project.adjustmentCents !== 0) {
        adjustments.push({ projectId: project.projectId, minutes: project.adjustmentMinutes, amount: decimal(project.adjustmentCents) });
      }
    }
  }
  return adjustments;
}

module.exports = { monthAdjustments };
