// The list of all reports: one per customer and month that has entries, with the hours of that report and its status.
// A report's month is the month its entries start in, in the user's time zone (the same limits as monthRange in
// utils/period.js), and its hours are counted the way the report counts them (reportMinutes in utils/hours.js, after
// the rounding rule of the customer or the settings, and with a billable unit the hours of each project rounded up to it,
// see utils/billableUnit.js), so the list and the report page show the same figure.

const { parseTimeZone } = require('./period');
const { isId } = require('./invoicing');
const { reportMinutes } = require('./hours');
const { withBilledHours } = require('./rounding');
const { roundUpToUnit, unitOfEntry } = require('./billableUnit');

const MONTH_FORMAT = /^([1-9]\d{3})-(0[1-9]|1[0-2])$/;

// Reads the filter from a query string (all parameters are optional): customerId, month (YYYY-MM) and tz (IANA time
// zone, unknown ones fall back to UTC). Returns { filter: { customerId, period, timeZone } } with customerId a number and
// period { year, month } or null, or { error } for a bad value.
function parseOverviewFilter(query) {
  const { customerId, month, tz } = query;
  if (customerId !== undefined && customerId !== '' && !isId(customerId)) return { error: 'customerId must be a whole number' };
  const match = month === undefined || month === '' ? null : MONTH_FORMAT.exec(month);
  if (month !== undefined && month !== '' && !match) return { error: 'month must be a month in the form YYYY-MM' };
  return {
    filter: {
      customerId: customerId ? Number(customerId) : null,
      period: match ? { year: Number(match[1]), month: Number(match[2]) } : null,
      timeZone: parseTimeZone(tz),
    },
  };
}

const monthText = ({ year, month }) => `${year}-${String(month).padStart(2, '0')}`;

// The reports of the entries (rows of TimeEntry.forOverview), newest month first, within a month by customer name, each
// as { customerId, customerName, year, month, minutes }. A running entry belongs to its month and counts 0 minutes.
// globalRule: the rounding rule of the settings ({ minutes, direction } or null); globalUnit: the billable unit of the
// settings in minutes (0 for none). With a unit, a report's minutes are the sums of its projects rounded up to it, counted
// like the report's project lines (an entry that ends before it starts counts 0, see utils/amounts.js).
function reportsOf(entries, globalRule, timeZone, globalUnit = 0) {
  const monthOf = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: 'numeric' });
  const reports = new Map();
  for (const entry of withBilledHours(entries, globalRule)) {
    const parts = Object.fromEntries(monthOf.formatToParts(new Date(entry.start_time)).map((part) => [part.type, Number(part.value)]));
    const key = `${entry.customer_id}-${parts.year}-${parts.month}`;
    const report = reports.get(key) ?? { customerId: entry.customer_id, customerName: entry.customer_name, year: parts.year, month: parts.month, minutes: 0, unit: unitOfEntry(entry, globalUnit), projects: new Map() };
    const minutes = reportMinutes(entry);
    report.minutes += minutes;
    report.projects.set(entry.project_id, (report.projects.get(entry.project_id) ?? 0) + Math.max(0, minutes));
    reports.set(key, report);
  }
  for (const report of reports.values()) {
    if (report.unit > 0) report.minutes = [...report.projects.values()].reduce((sum, minutes) => sum + roundUpToUnit(minutes, report.unit), 0);
  }
  return [...reports.values()]
    .map(({ unit, projects, ...report }) => report)
    .sort((a, b) => b.year - a.year || b.month - a.month || a.customerName.localeCompare(b.customerName));
}

// The distinct months of the reports as YYYY-MM, newest first (the reports are already in that order)
const monthsOf = (reports) => [...new Set(reports.map(monthText))];

module.exports = { parseOverviewFilter, reportsOf, monthsOf, monthText };
