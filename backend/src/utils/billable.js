// Billable and non-billable entries (#11). A non-billable entry is tracked but not billed: it counts 0 in every billed figure
// (billed_hours, see utils/rounding.js) and is left out of what is sent to a customer: reports, the list of reports and invoices.

// The entries that are billed. An entry without the flag (rows of queries that do not select it) counts as billable.
// The list itself when every entry is billed.
const billableOnly = (entries) => (entries.every((entry) => entry.billable !== false) ? entries : entries.filter((entry) => entry.billable !== false));

// The flag of a request body: { value } (undefined when it is left out, so the stored one stays), or { error }
function parseBillable(value) {
  if (value === undefined || typeof value === 'boolean') return { value };
  return { error: 'billable must be true or false' };
}

module.exports = { billableOnly, parseBillable };
