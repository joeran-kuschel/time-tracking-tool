// Pricing of entries by the rate history of their project (#13, models/ProjectRate.js). A rate applies from a month, so an entry
// is priced with the rate valid in the month it starts in, in the user's time zone (the month of its report, see monthRange in
// utils/period.js); a project has one rate in each month, so every row of a report equals its hours x its rate.

// The entries with hourly_rate set to the rate valid in the month they start in. rates: rows of ProjectRate.getAll()
// ({ project_id, valid_from: 'YYYY-MM-DD', hourly_rate }); an entry of a project without any rate keeps what it has.
function withRates(entries, rates, timeZone = 'UTC') {
  const byProject = new Map();
  for (const rate of rates) byProject.set(rate.project_id, [...(byProject.get(rate.project_id) ?? []), rate]);
  for (const list of byProject.values()) list.sort((a, b) => (a.valid_from < b.valid_from ? 1 : -1));
  const monthOf = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: 'numeric' });
  return entries.map((entry) => {
    const list = byProject.get(entry.project_id);
    if (!list) return entry;
    const parts = Object.fromEntries(monthOf.formatToParts(new Date(entry.start_time)).map((part) => [part.type, part.value]));
    const month = `${parts.year.padStart(4, '0')}-${parts.month.padStart(2, '0')}-01`;
    const rate = list.find((candidate) => candidate.valid_from <= month);
    return rate ? { ...entry, hourly_rate: rate.hourly_rate } : entry;
  });
}

module.exports = { withRates };
