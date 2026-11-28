const { i18n } = require('@lingui/core');
const { reportMinutes } = require('./hours');
const { roundUpToUnit } = require('./billableUnit');

// Money rules of a report, in one place. Amounts are EUR only (there is no currency setting) and are counted in
// whole cents: an entry counts whole minutes exactly as the report prints them (h:mm), its amount (rate x minutes / 60)
// is rounded to cents, and projects and the total add up those rounded values, so every printed row equals printed
// time x printed rate and the printed numbers add up exactly.
const CURRENCY = 'EUR';

// An entry that ends before it starts counts as 0 minutes and 0 amount, so no amount is ever negative. The time
// printed in the rows is not changed (reportMinutes still gives the negative value).
// An invalid start or end (NaN) counts as 0 too. With a rounding rule the time is the rounded one (billed_hours).
const minutesOf = (entry) => Math.max(0, reportMinutes(entry));

// hourly_rate is a DECIMAL(10,2) string; a missing or invalid rate counts as 0
function rateCentsOf(entry) {
  const cents = Math.round(Number(entry.hourly_rate) * 100);
  return Number.isFinite(cents) && cents > 0 ? cents : 0;
}

// An entry's amount in cents; a running entry has 0 hours and so 0 amount
const entryCents = (entry) => Math.round((minutesOf(entry) * rateCentsOf(entry)) / 60);

// { entryCents: number[] (in the order of the entries), projects, totalCents }
// projects are in the order of their first entry, one for each project and rate (a project has one rate in each month, see
// utils/rates.js, so a report has one line per project; a period over a rate change has one line for each rate): { projectId, name, minutes, rateCents, cents, adjustmentMinutes,
// adjustmentCents }. Without a billable unit, minutes and cents are the sums of the project's entries and there is no
// adjustment. With a unit in minutes (utils/billableUnit.js) the project's minutes are rounded up to it, its cents are the
// billed minutes x the rate (rounded to cents), and the adjustment is the difference to the entries (what the report shows
// as the rounding line, so rows, adjustments and total add up). The total is the sum of the projects.
function reportAmounts(entries, unitMinutes = 0) {
  const projects = new Map();
  const cents = entries.map((entry) => {
    const key = `${entry.project_id ?? entry.project_name}|${rateCentsOf(entry)}`;
    if (!projects.has(key)) {
      projects.set(key, { projectId: entry.project_id, name: entry.project_name, minutes: 0, rateCents: rateCentsOf(entry), cents: 0 });
    }
    const project = projects.get(key);
    const amount = entryCents(entry);
    project.minutes += minutesOf(entry);
    project.cents += amount;
    return amount;
  });
  const lines = [...projects.values()].map((project) => {
    const minutes = roundUpToUnit(project.minutes, unitMinutes);
    const billedCents = unitMinutes > 0 ? Math.round((minutes * project.rateCents) / 60) : project.cents;
    return { ...project, minutes, cents: billedCents, adjustmentMinutes: minutes - project.minutes, adjustmentCents: billedCents - project.cents };
  });
  return { entryCents: cents, projects: lines, totalCents: lines.reduce((sum, project) => sum + project.cents, 0) };
}

// "80,00 €" in the active language (translate right after activateLocale, see src/i18n.js)
const formatMoney = (cents) => i18n.number(cents / 100, { style: 'currency', currency: CURRENCY });

// Two decimals for the JSON report, whatever the language; takes cents
const decimal = (cents) => (cents / 100).toFixed(2);

module.exports = { CURRENCY, reportAmounts, rateCentsOf, formatMoney, decimal };
