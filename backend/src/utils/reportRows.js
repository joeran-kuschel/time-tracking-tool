const { i18n } = require('@lingui/core');
const { activateLocale } = require('../i18n');
const { reportMinutes } = require('./hours');
const { reportAmounts, rateCentsOf } = require('./amounts');
const { adjustmentLabel } = require('./billableUnit');

// Hours, rates and amounts in the active language: the shared two-decimal number format without a unit, e.g. "1,50" / "1.50".
// The CSV keeps decimal hours (a spreadsheet can sum them), each the entry's whole minutes / 60.
function formatDecimal(hours) {
  return i18n.number(Number(hours), { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// sv-SE writes dates as YYYY-MM-DD and times as HH:mm, whatever the report's language
const dateInZone = (value, timeZone) =>
  new Intl.DateTimeFormat('sv-SE', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone }).format(new Date(value));
const timeInZone = (value, timeZone) =>
  new Intl.DateTimeFormat('sv-SE', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone }).format(new Date(value));

const text = (value) => ({ text: value ?? '' });
const number = (value) => ({ number: value });

// The projects that the unit rounded up, as { month, project }: month is '' for the entries as a whole, or with a time zone the
// month 'YYYY-MM' they start in, oldest month first
function adjustmentsOf(entries, unit, monthlyIn) {
  const groups = new Map();
  for (const entry of entries) {
    const month = monthlyIn ? dateInZone(entry.start_time, monthlyIn).slice(0, 7) : '';
    groups.set(month, [...(groups.get(month) ?? []), entry]);
  }
  return [...groups].sort(([a], [b]) => a.localeCompare(b)).flatMap(([month, monthEntries]) =>
    reportAmounts(monthEntries, unit).projects.filter((p) => p.adjustmentMinutes > 0).map((project) => ({ month, project })));
}

// The one place that decides which columns an exported report has, for CSV now and other formats later.
// Returns { headers: string[], rows: Cell[][] } where a cell is { text } or { number } (a number already formatted
// for the language), so a format can treat them differently. Dates and times are in the browser's time zone.
// Translates synchronously right after activateLocale, see src/i18n.js.
// grouped: the rows are sums per day and task (utils/tasks.js). Their end is not a real time, so the columns Start and End
// are left out, and the column Task is added after Project; the description column holds the details.
// With a billable unit (minutes, see utils/billableUnit.js), each project that was rounded up gets one more row after the
// entries with the adjustment (its hours and, with amounts, its amount), so the Hours and Amount columns add up to the billed total.
// With amounts, the columns Rate (EUR/h) and Amount (EUR) follow the hours; the money rules are in utils/amounts.js.
// perMonth: the entries span several months (a free period), so the unit is applied for each month, like the reports of those
// months, and an adjustment row names its month (YYYY-MM) in the Date column.
function reportRows(entries, { customerName, locale, timeZone = 'UTC', amounts = false, grouped = false, unit = 0, perMonth = false }) {
  activateLocale(locale);
  const headers = [
    i18n._({ id: 'report.date', message: 'Date' }),
    ...(grouped ? [] : [
      i18n._({ id: 'export.start', message: 'Start' }),
      i18n._({ id: 'export.end', message: 'End' }),
    ]),
    i18n._({ id: 'export.customer', message: 'Customer' }),
    i18n._({ id: 'report.project', message: 'Project' }),
    ...(grouped ? [i18n._({ id: 'report.task', message: 'Task' })] : []),
    i18n._({ id: 'report.description', message: 'Description' }),
    i18n._({ id: 'report.hours', message: 'Hours' }),
    ...(amounts ? [
      i18n._({ id: 'export.rate', message: 'Rate (EUR/h)' }),
      i18n._({ id: 'export.amount', message: 'Amount (EUR)' }),
    ] : []),
  ];
  const { entryCents: amountCents } = amounts ? reportAmounts(entries) : { entryCents: [] };
  const adjustments = unit > 0 ? adjustmentsOf(entries, unit, perMonth && timeZone) : [];
  const rows = entries.map((entry, index) => [
    text(dateInZone(entry.start_time, timeZone)),
    ...(grouped ? [] : [
      text(timeInZone(entry.start_time, timeZone)),
      text(entry.end_time ? timeInZone(entry.end_time, timeZone) : ''),
    ]),
    text(customerName),
    text(entry.project_name),
    ...(grouped ? [text(entry.task)] : []),
    text(grouped ? (entry.details ?? [entry.description].filter(Boolean)).join('; ') : entry.description),
    number(formatDecimal(reportMinutes(entry) / 60)),
    ...(amounts ? [number(formatDecimal(rateCentsOf(entry) / 100)), number(formatDecimal(amountCents[index] / 100))] : []),
  ]);
  // The adjustment rows have the columns of the entry rows, empty where there is no value
  for (const { month, project } of adjustments) {
    rows.push([
      ...(grouped ? [text(month)] : [text(month), text(''), text('')]),
      text(customerName),
      text(project.name),
      ...(grouped ? [text('')] : []),
      text(adjustmentLabel(unit)),
      number(formatDecimal(project.adjustmentMinutes / 60)),
      ...(amounts ? [text(''), number(formatDecimal(project.adjustmentCents / 100))] : []),
    ]);
  }
  return { headers, rows };
}

module.exports = { formatDecimal, reportRows };
