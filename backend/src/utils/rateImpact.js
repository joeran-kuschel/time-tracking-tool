// Which reports a changed rate reaches back into (#13): the months from the one the new rate starts in until the next rate of the
// project starts, in which the project has entries and the customer's report is already marked "sent". The notice on the
// project page names them, because their amounts now differ from what was sent.

const { parseTimeZone } = require('./period');

// The month ('YYYY-MM') a time falls in, in the time zone (the month of its report, see monthRange in utils/period.js)
function monthOf(time, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: parseTimeZone(timeZone), year: 'numeric', month: 'numeric' }).formatToParts(new Date(time)).map((part) => [part.type, part.value])
  );
  return `${parts.year.padStart(4, '0')}-${parts.month.padStart(2, '0')}`;
}

// validFrom: the month the new rate starts in ('YYYY-MM-01'); rates: the project's rows after the change ({ valid_from, ... });
// startTimes: the start times of the project's entries (at least from validFrom on); sent: the customer's reports marked sent as
// [{ year, month }]. Answers [{ year, month }], oldest first.
function sentReportsAffected({ validFrom, rates, startTimes, sent, timeZone }) {
  const first = validFrom.slice(0, 7);
  const next = rates.map((rate) => rate.valid_from).filter((from) => from > validFrom).sort()[0];
  const until = next?.slice(0, 7);
  const months = new Set(startTimes.map((time) => monthOf(time, timeZone)).filter((month) => month >= first && (!until || month < until)));
  return sent
    .map(({ year, month }) => ({ year, month, key: `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}` }))
    .filter(({ key }) => months.has(key))
    .sort((a, b) => (a.key < b.key ? -1 : 1))
    .map(({ year, month }) => ({ year, month }));
}

module.exports = { sentReportsAffected };
