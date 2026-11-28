const TimeEntry = require('../models/TimeEntry');
const Project = require('../models/Project');
const ReportStatus = require('../models/ReportStatus');
const Settings = require('../models/Settings');
const { parseMonth, previousMonth, parseTimeZone, monthRange } = require('../utils/period');
const { roundingRuleOf, withBilling } = require('../utils/rounding');
const { withBilledUnit } = require('../utils/billableUnit');
const { monthAdjustments } = require('../utils/unitAdjustments');

const RECENT_ENTRIES = 5;

const validDate = (value) => typeof value === 'string' && !Number.isNaN(Date.parse(value));

// Everything the dashboard shows, in one request. The client sums up hours and amounts itself.
// With a rounding rule (settings) the entries of the range also have billed_hours, billed_amount and billed_rule, which
// the billing figures add up and the note under them names (utils/rounding.js); the entries stay exact.
// With a billable unit (utils/billableUnit.js) the entries also have billed_unit, and `adjustments` holds what the unit adds to
// the hours and the amount of each project in the dashboard's month (utils/unitAdjustments.js), so the figures equal the reports.
// `recent` is never rounded.
// from/to: the entries to load (the month plus the current week, which can reach into another month).
// month/year: the dashboard's month; its report figures are about the month before.
// tz: the browser's time zone, which sets where that month begins and ends.
exports.get = async (req, res) => {
  try {
    const { from, to } = req.query;
    const period = parseMonth(req.query.month, req.query.year);
    if (!validDate(from) || !validDate(to) || new Date(from) >= new Date(to) || !period) {
      return res.status(400).json({ error: 'from, to, month and year are required' });
    }

    const lastMonth = previousMonth(period);
    const [entries, recent, projects, reports, settings] = await Promise.all([
      TimeEntry.getInRange(from, to, parseTimeZone(req.query.tz)),
      TimeEntry.getRecent(RECENT_ENTRIES),
      Project.getAllWithCustomer(),
      ReportStatus.forMonth(lastMonth.year, lastMonth.month, monthRange(lastMonth, parseTimeZone(req.query.tz))),
      Settings.get(),
    ]);

    const billed = withBilling(entries, roundingRuleOf(settings));
    const { from: monthFrom, to: monthTo } = monthRange(period, parseTimeZone(req.query.tz));
    const [from0, to0] = [new Date(monthFrom), new Date(monthTo)];
    const ofMonth = billed.filter((entry) => new Date(entry.start_time) >= from0 && new Date(entry.start_time) < to0);
    res.json({
      entries: withBilledUnit(billed, settings.billableUnitMinutes),
      adjustments: monthAdjustments(ofMonth, settings.billableUnitMinutes),
      recent,
      projects,
      lastMonthReports: { ...lastMonth, reports },
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load the dashboard' });
  }
};
