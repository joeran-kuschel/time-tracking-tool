const { i18n } = require('@lingui/core');

// The smallest billable unit (#91): the hours of a project in a month are added up and rounded up to the unit, so a
// project is billed in half hours or full hours whatever its entries were. The unit is separate from the rounding of single
// entries (utils/rounding.js), which runs first. The stored entries are never changed.

// The units in minutes; 0 is no unit. The same list is in the database check settings_billable_unit_minutes_check (020);
// a test fails when this list and the check disagree (settings.model.test.js).
const BILLABLE_UNITS = [0, 30, 60];

// The minutes rounded up to a whole number of units; 0 stays 0, and no unit leaves them as they are
const roundUpToUnit = (minutes, unit) => (unit > 0 ? Math.ceil(minutes / unit) * unit : minutes);

// The unit that applies to a customer: the customer's own (the column billable_unit_minutes; 0 is no unit for this customer),
// else the global one of the settings. A customer without the column, or an unknown one, gets the global unit.
const unitOfCustomer = (customer, globalUnit) => customer?.billable_unit_minutes ?? globalUnit ?? 0;

// The unit that applies to an entry: the one of its customer (the entry queries add customer_billable_unit_minutes)
const unitOfEntry = (entry, globalUnit) => entry.customer_billable_unit_minutes ?? globalUnit ?? 0;

// The entries with billed_unit added, the unit that applies to each one (0 for none), so the client's notes under its billing
// figures name the unit that was really applied (like billed_rule for the rounding). Entries are returned as they are when no
// unit applies to any of them.
function withBilledUnit(entries, globalUnit) {
  if (!(globalUnit > 0) && !entries.some((entry) => entry.customer_billable_unit_minutes != null)) return entries;
  return entries.map((entry) => ({ ...entry, billed_unit: unitOfEntry(entry, globalUnit) }));
}

// The sentence that names the unit, e.g. "Monthly hours of each project rounded up to full hours.", or null without a unit
// (translate right after activateLocale, see src/i18n.js)
function unitNote(unit) {
  if (unit === 30) return i18n._({ id: 'report.unit.30', message: 'Monthly hours of each project rounded up to half hours.' });
  if (unit === 60) return i18n._({ id: 'report.unit.60', message: 'Monthly hours of each project rounded up to full hours.' });
  return null;
}

// The name of the adjustment line of a rounded project, e.g. "Rounding up to 1 hour", or null without a unit
function adjustmentLabel(unit) {
  if (unit === 30) return i18n._({ id: 'report.adjustment.30', message: 'Rounding up to 0.5 hours' });
  if (unit === 60) return i18n._({ id: 'report.adjustment.60', message: 'Rounding up to 1 hour' });
  return null;
}

module.exports = { withBilledUnit, unitNote, adjustmentLabel, BILLABLE_UNITS, roundUpToUnit, unitOfCustomer, unitOfEntry };
