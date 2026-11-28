const { sentReportsAffected } = require('../src/utils/rateImpact');

// validFrom 2026-09; the entries and sent reports are given per test
const affected = (overrides) =>
  sentReportsAffected({ validFrom: '2026-09-01', rates: [{ valid_from: '2026-09-01' }], startTimes: [], sent: [], timeZone: 'UTC', ...overrides });
const at = (...times) => times.map((time) => new Date(time));
const months = (...pairs) => pairs.map(([year, month]) => ({ year, month }));

describe('sentReportsAffected', () => {
  test('lists a sent month with entries from the month the rate starts in', () => {
    expect(affected({ startTimes: at('2026-10-05T08:00:00Z'), sent: months([2026, 10]) })).toEqual(months([2026, 10]));
  });

  test('lists nothing without a sent report', () => {
    expect(affected({ startTimes: at('2026-10-05T08:00:00Z') })).toEqual([]);
  });

  test('lists nothing when the sent reports are of months without entries', () => {
    expect(affected({ startTimes: at('2026-10-05T08:00:00Z'), sent: months([2026, 11], [2026, 12]) })).toEqual([]);
  });

  test('lists only the sent months that have entries', () => {
    const result = affected({ startTimes: at('2026-09-02T08:00:00Z', '2026-11-02T08:00:00Z'), sent: months([2026, 9], [2026, 10], [2026, 11]) });
    expect(result).toEqual(months([2026, 9], [2026, 11]));
  });

  test('does not list months before the month the rate starts in', () => {
    const result = affected({ startTimes: at('2026-08-31T08:00:00Z', '2026-09-01T08:00:00Z'), sent: months([2026, 8], [2026, 9]) });
    expect(result).toEqual(months([2026, 9]));
  });

  test('ends before the month the next rate starts in', () => {
    const rates = [{ valid_from: '2026-09-01' }, { valid_from: '2026-11-01' }];
    const result = affected({ rates, startTimes: at('2026-09-10T08:00:00Z', '2026-10-10T08:00:00Z', '2026-11-10T08:00:00Z', '2026-12-10T08:00:00Z'), sent: months([2026, 9], [2026, 10], [2026, 11], [2026, 12]) });
    expect(result).toEqual(months([2026, 9], [2026, 10]));
  });

  test('without a later rate the range is open ended, also across a year', () => {
    const result = affected({ startTimes: at('2026-12-31T10:00:00Z', '2027-02-01T10:00:00Z'), sent: months([2027, 2], [2026, 12]) });
    expect(result).toEqual(months([2026, 12], [2027, 2]));
  });

  test('rates that start earlier or in the same month do not limit the range', () => {
    const rates = [{ valid_from: '1970-01-01' }, { valid_from: '2026-09-01' }];
    expect(affected({ rates, startTimes: at('2027-03-01T10:00:00Z'), sent: months([2027, 3]) })).toEqual(months([2027, 3]));
  });

  test('uses the nearest of several later rates, whatever their order', () => {
    const rates = [{ valid_from: '2027-03-01' }, { valid_from: '2026-11-01' }, { valid_from: '2026-09-01' }];
    const result = affected({ rates, startTimes: at('2026-10-10T08:00:00Z', '2026-12-10T08:00:00Z'), sent: months([2026, 10], [2026, 12]) });
    expect(result).toEqual(months([2026, 10]));
  });

  test('answers oldest first from unsorted input, one entry per month however many entries it has', () => {
    const startTimes = at('2027-01-05T08:00:00Z', '2026-10-05T08:00:00Z', '2027-01-06T08:00:00Z', '2026-10-05T09:00:00Z', '2026-12-01T00:00:00Z');
    expect(affected({ startTimes, sent: months([2027, 1], [2026, 12], [2026, 10]) })).toEqual(months([2026, 10], [2026, 12], [2027, 1]));
  });

  test('answers plain { year, month } even when the sent rows carry more fields', () => {
    const result = affected({ startTimes: at('2026-10-05T08:00:00Z'), sent: [{ year: 2026, month: 10, status: 'sent', customer_id: 1 }] });
    expect(result).toEqual(months([2026, 10]));
  });

  test('accepts entry times as ISO strings and dates', () => {
    expect(affected({ startTimes: ['2026-10-05T08:00:00Z'], sent: months([2026, 10]) })).toEqual(months([2026, 10]));
  });

  test.each([
    ['no entries', { startTimes: [], sent: months([2026, 10]) }],
    ['no sent reports', { startTimes: at('2026-10-05T08:00:00Z'), sent: [] }],
    ['nothing at all', {}],
  ])('lists nothing for %s', (name, overrides) => {
    expect(affected(overrides)).toEqual([]);
  });

  test('works without any rate rows', () => {
    expect(affected({ rates: [], startTimes: at('2026-10-05T08:00:00Z'), sent: months([2026, 10]) })).toEqual(months([2026, 10]));
  });

  describe('the month of an entry follows the time zone', () => {
    test('Europe/Berlin: 23:30 UTC on the last day of October is already November', () => {
      const input = { startTimes: at('2026-10-31T23:30:00Z'), sent: months([2026, 10], [2026, 11]) };
      expect(affected({ ...input, timeZone: 'Europe/Berlin' })).toEqual(months([2026, 11]));
      expect(affected({ ...input, timeZone: 'UTC' })).toEqual(months([2026, 10]));
    });

    test('Europe/Berlin: 22:30 UTC on 31 August is September, so the rate month is reached', () => {
      const input = { startTimes: at('2026-08-31T22:30:00Z'), sent: months([2026, 8], [2026, 9]) };
      expect(affected({ ...input, timeZone: 'Europe/Berlin' })).toEqual(months([2026, 9]));
      expect(affected({ ...input, timeZone: 'UTC' })).toEqual([]);
    });

    test('America/Los_Angeles: 02:00 UTC on 1 November is still October', () => {
      const input = { startTimes: at('2026-11-01T02:00:00Z'), sent: months([2026, 10], [2026, 11]) };
      expect(affected({ ...input, timeZone: 'America/Los_Angeles' })).toEqual(months([2026, 10]));
      expect(affected({ ...input, timeZone: 'UTC' })).toEqual(months([2026, 11]));
    });

    test('America/Los_Angeles: 02:00 UTC on 1 September is still August, before the rate month', () => {
      const input = { startTimes: at('2026-09-01T02:00:00Z'), sent: months([2026, 8], [2026, 9]) };
      expect(affected({ ...input, timeZone: 'America/Los_Angeles' })).toEqual([]);
    });

    test('the end limit uses the time zone too', () => {
      const rates = [{ valid_from: '2026-09-01' }, { valid_from: '2026-11-01' }];
      const input = { rates, startTimes: at('2026-10-31T23:30:00Z'), sent: months([2026, 10], [2026, 11]) };
      expect(affected({ ...input, timeZone: 'Europe/Berlin' })).toEqual([]);
      expect(affected({ ...input, timeZone: 'UTC' })).toEqual(months([2026, 10]));
    });

    test.each([[undefined], ['Mars/Base'], [''], [42]])('an unknown time zone (%p) counts as UTC', (timeZone) => {
      expect(affected({ startTimes: at('2026-10-31T23:30:00Z'), sent: months([2026, 10]), timeZone })).toEqual(months([2026, 10]));
    });
  });
});
