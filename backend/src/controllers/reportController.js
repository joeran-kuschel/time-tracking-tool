const { create: contentDisposition } = require('content-disposition');
const TimeEntry = require('../models/TimeEntry');
const Customer = require('../models/Customer');
const Project = require('../models/Project');
const ReportStatus = require('../models/ReportStatus');
const Settings = require('../models/Settings');
const Logo = require('../models/Logo');
const { parseMonth, parseTimeZone, monthRange, dayRange } = require('../utils/period');
const { isDate, isId } = require('../utils/entryFilter');
const { generateReportPDF, reportFileName } = require('../utils/pdfGenerator');
const { reportRows } = require('../utils/reportRows');
const { billableOnly } = require('../utils/billable');
const { toCsv } = require('../utils/csv');
const { activateLocale } = require('../i18n');
const { reportAmounts, decimal, CURRENCY } = require('../utils/amounts');
const { minutesToHours, reportMinutes } = require('../utils/hours');
const { roundingRuleOf, ruleOfCustomer, withBilledHours } = require('../utils/rounding');
const { groupByTask } = require('../utils/tasks');
const { unitOfCustomer, unitOfEntry } = require('../utils/billableUnit');
const { parsePaging, INVALID_PAGING } = require('../utils/paging');
const { parseOverviewFilter, reportsOf, monthsOf } = require('../utils/reportOverview');

const INVALID_PERIOD = { error: 'month (1-12) and year are required' };
const INVALID_AMOUNTS = { error: 'amounts must be 0 or 1' };
const INVALID_GROUP = { error: 'group must be task' };

// A 0/1 flag from the query: false when absent or "0", true for "1", null for anything else (also a repeated parameter)
function parseFlag(value) {
  if (value === undefined || value === '0') return false;
  return value === '1' ? true : null;
}

// The grouping from the query: false when absent or empty, true for "task" (the hours summed per day and task, see
// utils/tasks.js), null for anything else (also a repeated parameter)
function parseGroup(value) {
  if (value === undefined || value === '') return false;
  return value === 'task' ? true : null;
}

// The report's month from the query: { month, year, timeZone, range }, or null when month or year is invalid.
// tz is the browser's time zone, so the month has the same limits as on the dashboard.
function reportPeriod(query) {
  const period = parseMonth(query.month, query.year);
  if (!period) return null;
  const timeZone = parseTimeZone(query.tz);
  return { ...period, timeZone, range: monthRange(period, timeZone) };
}

// The period of the CSV: a month (month and year, see reportPeriod) or a free period (from and to as YYYY-MM-DD in the browser's
// time zone, to included, never together with a month). Returns { period } with period.from and period.to set for a free
// period, or { error }.
function csvPeriod(query) {
  const { from, to } = query;
  if (from === undefined && to === undefined) {
    const period = reportPeriod(query);
    return period ? { period } : { error: INVALID_PERIOD.error };
  }
  if (query.month !== undefined || query.year !== undefined) return { error: 'Use either month and year or from and to, not both' };
  if (!isDate(from) || !isDate(to)) return { error: 'from and to are required as dates (YYYY-MM-DD)' };
  if (from > to) return { error: 'from must not be after to' };
  const timeZone = parseTimeZone(query.tz);
  return { period: { from, to, timeZone, range: dayRange(from, to, timeZone) } };
}

// The rounding of the settings: the rule as { minutes, direction } or null for no rounding (utils/rounding.js), and
// whether the report names the rule in a sentence (the PDF does; the Reports page reads the setting itself)
async function roundingSettings() {
  const settings = await Settings.get();
  return {
    rounding: roundingRuleOf(settings),
    billableUnit: settings.billableUnitMinutes,
    showRoundingNote: settings.showRoundingNote === true,
    // Your own details for the sender block of the PDF (utils/pdfGenerator.js)
    sender: { name: settings.senderName, address: settings.senderAddress, email: settings.senderEmail },
  };
}

// The customer and the entries of a report's month, shared by the PDF and the CSV. Answers 400 or 404 itself and
// returns null then (the same wording for both formats).
async function loadReport(req, res, { freePeriod = false } = {}) {
  const amounts = parseFlag(req.query.amounts);
  if (amounts === null) {
    res.status(400).json(INVALID_AMOUNTS);
    return null;
  }
  const group = parseGroup(req.query.group);
  if (group === null) {
    res.status(400).json(INVALID_GROUP);
    return null;
  }
  // Only the CSV takes a free period and a project, see exportCsv
  const { period, error } = freePeriod ? csvPeriod(req.query) : { period: reportPeriod(req.query) };
  if (error || !period) {
    res.status(400).json({ error: error ?? INVALID_PERIOD.error });
    return null;
  }
  const { projectId } = freePeriod ? req.query : {};
  if (projectId !== undefined && !isId(projectId)) {
    res.status(400).json({ error: 'projectId must be a positive whole number' });
    return null;
  }

  const { customerId } = req.params;
  const customer = await Customer.getById(customerId);
  if (!customer) {
    res.status(404).json({ error: 'Customer not found' });
    return null;
  }
  if (projectId !== undefined && (await Project.getById(projectId))?.customer_id !== customer.id) {
    res.status(404).json({ error: 'Project not found' });
    return null;
  }

  const [loaded, { rounding, billableUnit, showRoundingNote, sender }] = await Promise.all([
    TimeEntry.getByCustomerIdInRange(customerId, period.range, period.timeZone, ...(projectId === undefined ? [] : [Number(projectId)])),
    roundingSettings(),
  ]);
  // Time that is not billed is not part of a report
  const stored = billableOnly(loaded);
  if (stored.length === 0) {
    res.status(404).json({ error: `No time entries found for the specified ${period.from ? 'period' : 'month'}` });
    return null;
  }
  // The report is about one customer, so it has one rule: the customer's own, else the global one
  // The files come out in the customer's own report language, else in the language of the app (lang of the query)
  const lang = customer.report_language ?? req.query.lang;
  const rows = group ? groupByTask(stored, period.timeZone) : stored;
  return { customer, entries: withBilledHours(rows, rounding), grouped: group, period, amounts, rounding: ruleOfCustomer(customer, rounding), unit: unitOfCustomer(customer, billableUnit), showRoundingNote, sender, lang };
}

// Sends a report file. contentDisposition escapes quotes and adds a UTF-8 file name for names like "Łódź".
function sendFile(res, { body, contentType, customer, period, lang, extension, type = 'attachment' }) {
  res.contentType(contentType);
  const fileName = reportFileName(customer.name, period.month, period.year, lang, extension, period.from ? period : null);
  res.setHeader('Content-Disposition', contentDisposition(fileName, { type }));
  res.send(body);
}

exports.generatePDF = async (req, res) => {
  try {
    const { inline } = req.query;
    const report = await loadReport(req, res);
    if (!report) return;

    const { customer, entries, period, amounts, rounding, unit, showRoundingNote, lang } = report;
    // Your logo is only needed here: the JSON report and the CSV do not carry your details
    const logo = await Logo.get();
    const sender = { ...report.sender, logo: logo?.data ?? null };
    const { month, year, timeZone } = period;
    // The rounded hours are always in the PDF; the sentence that names the rule only when the setting says so
    const pdfBuffer = await generateReportPDF(entries, { customerName: customer.name, month, year, locale: lang, timeZone, rounding: showRoundingNote ? rounding : null, unit, sender, ...(amounts && { amounts }) });

    // As a download, or with inline=1 to open in the browser (preview)
    sendFile(res, { body: pdfBuffer, contentType: 'application/pdf', customer, period, lang, extension: 'pdf', type: inline === '1' ? 'inline' : 'attachment' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to generate PDF report' });
  }
};

// The same entries as the PDF, as a CSV file for spreadsheets. Besides a month it takes a free period (from, to) and one project
// of the customer (projectId).
exports.exportCsv = async (req, res) => {
  try {
    const report = await loadReport(req, res, { freePeriod: true });
    if (!report) return;

    const { customer, entries, grouped, period, amounts, unit, lang } = report;
    // A free period rounds up to the billable unit for each calendar month in it, like the reports of those months
    const table = reportRows(entries, { customerName: customer.name, locale: lang, timeZone: period.timeZone, grouped, unit, perMonth: Boolean(period.from), ...(amounts && { amounts }) });

    sendFile(res, { body: toCsv(table, activateLocale(lang)), contentType: 'text/csv; charset=utf-8', customer, period, lang, extension: 'csv' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to export CSV report' });
  }
};

// The entries of all customers of a month as one CSV file, newest first. Each customer's own rounding rule and billable unit
// apply (like its own CSV), so the hours add up to the customers' files. The file follows lang, not the customers' report
// languages. No amounts, free period or project filter.
exports.exportAllCsv = async (req, res) => {
  try {
    const period = reportPeriod(req.query);
    if (!period) {
      return res.status(400).json(INVALID_PERIOD);
    }
    const [loaded, { rounding, billableUnit }] = await Promise.all([
      TimeEntry.getInRange(period.range.from, period.range.to, period.timeZone),
      roundingSettings(),
    ]);
    const stored = billableOnly(loaded);
    if (stored.length === 0) {
      return res.status(404).json({ error: 'No time entries found for the specified month' });
    }
    const lang = req.query.lang;
    const entries = withBilledHours([...stored].reverse(), rounding);
    const table = reportRows(entries, { locale: lang, timeZone: period.timeZone, unitOf: (entry) => unitOfEntry(entry, billableUnit) });

    sendFile(res, { body: toCsv(table, activateLocale(lang)), contentType: 'text/csv; charset=utf-8', customer: { name: null }, period, lang, extension: 'csv' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to export CSV report' });
  }
};

// The amount fields of the JSON report: an amount per entry, the currency and the total (strings with two decimals, rules in
// utils/amounts.js)
const amountFields = (entries, { entryCents, totalCents }) => ({
  entries: entries.map((entry, index) => ({ ...entry, amount: decimal(entryCents[index]) })),
  currency: CURRENCY,
  totalAmount: decimal(totalCents),
});

// One line per project: its hours (rounded up to the unit, with a unit) and the adjustment the rounding made; with amounts
// also its rate, amount and the adjustment's amount
const projectLines = (projects, { amounts, unit }) => projects.map((project) => ({
  projectId: project.projectId,
  name: project.name,
  hours: minutesToHours(project.minutes),
  ...(unit > 0 && { adjustmentHours: minutesToHours(project.adjustmentMinutes) }),
  ...(amounts && {
    hourlyRate: decimal(project.rateCents),
    amount: decimal(project.cents),
    ...(unit > 0 && { adjustmentAmount: decimal(project.adjustmentCents) }),
  }),
}));

// What the JSON report adds with amounts or a billable unit: the amount fields, the unit in minutes and the project lines
// (with either). Also answers billedMinutes, the minutes of the projects (not part of the JSON), or null without a unit.
function billingFields(entries, { amounts, unit }) {
  if (!amounts && !unit) return { fields: {}, billedMinutes: null };
  const money = reportAmounts(entries, unit);
  const fields = {
    ...(unit > 0 && { billableUnit: unit }),
    ...(amounts && amountFields(entries, money)),
    projects: projectLines(money.projects, { amounts, unit }),
  };
  // With a unit the report's hours are the billed hours of its projects, so the lines and the total add up
  return { fields, billedMinutes: unit > 0 ? money.projects.reduce((sum, project) => sum + project.minutes, 0) : null };
}

exports.getMonthlyReport = async (req, res) => {
  try {
    const { customerId } = req.params;
    const amounts = parseFlag(req.query.amounts);
    if (amounts === null) {
      return res.status(400).json(INVALID_AMOUNTS);
    }
    const group = parseGroup(req.query.group);
    if (group === null) {
      return res.status(400).json(INVALID_GROUP);
    }
    const period = reportPeriod(req.query);
    if (!period) {
      return res.status(400).json(INVALID_PERIOD);
    }

    const { month, year } = period;
    const [loaded, status, settings, customer] = await Promise.all([
      TimeEntry.getByCustomerIdInRange(customerId, period.range, period.timeZone),
      ReportStatus.get(customerId, year, month),
      roundingSettings(),
      Customer.getById(customerId),
    ]);
    // Time that is not billed is not part of a report
    const stored = billableOnly(loaded);
    // With a rounding rule each entry has billed_hours, and the report names the rule: the customer's own, else the global
    // one (also for a month without entries). An unknown customer gets the global rule.
    const entries = withBilledHours(group ? groupByTask(stored, period.timeZone) : stored, settings.rounding);
    const rounding = ruleOfCustomer(customer, settings.rounding);
    const unit = unitOfCustomer(customer, settings.billableUnit);
    const { fields: billing, billedMinutes } = billingFields(entries, { amounts, unit });

    res.json({
      customerId,
      month,
      year,
      status,
      entries,
      ...(rounding && { rounding }),
      ...billing,
      // The sum of the entries' whole minutes, so it equals the time the rows add up to; with a unit, the billed minutes of the projects
      totalHours: minutesToHours(billedMinutes ?? entries.reduce((sum, entry) => sum + reportMinutes(entry), 0))
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch monthly report' });
  }
};

// Sets the status of a customer's monthly report: draft, ready or sent
exports.setStatus = async (req, res) => {
  try {
    const { customerId } = req.params;
    const period = parseMonth(req.body.month, req.body.year);
    if (!period || !ReportStatus.STATUSES.includes(req.body.status)) {
      return res.status(400).json({ error: `month, year and a status (${ReportStatus.STATUSES.join(', ')}) are required` });
    }

    const customer = await Customer.getById(customerId);
    if (!customer) {
      return res.status(404).json({ error: 'Customer not found' });
    }

    res.json(await ReportStatus.set(customerId, period.year, period.month, req.body.status));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to save the report status' });
  }
};

// The list of all reports (one per customer and month with entries), newest month first, one page at a time. Filters:
// customerId and month (YYYY-MM); the months that have reports (for the month filter, ignoring the month filter itself)
// come with it. See utils/reportOverview.js.
exports.getOverview = async (req, res) => {
  const { filter, error } = parseOverviewFilter(req.query);
  const paging = parsePaging(req.query);
  if (error || !paging) {
    return res.status(400).json({ error: error || INVALID_PAGING });
  }

  try {
    const [entries, statuses, { rounding, billableUnit }] = await Promise.all([
      TimeEntry.forOverview(filter.customerId),
      ReportStatus.list(),
      roundingSettings(),
    ]);
    const reports = reportsOf(billableOnly(entries), rounding, filter.timeZone, billableUnit);
    const shown = filter.period ? reports.filter((r) => r.year === filter.period.year && r.month === filter.period.month) : reports;
    const statusOf = new Map(statuses.map((s) => [`${s.customer_id}-${s.year}-${s.month}`, s.status]));
    const { limit, offset } = paging;

    res.json({
      reports: shown.slice(offset, offset + limit).map((r) => ({ ...r, status: statusOf.get(`${r.customerId}-${r.year}-${r.month}`) ?? 'draft' })),
      total: shown.length,
      months: monthsOf(reports),
      limit,
      offset,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch the reports' });
  }
};
