const { parseOverviewFilter, reportsOf, monthsOf, monthText } = require('../src/utils/reportOverview');

const entry = (customerId, name, start, end, extra = {}) => ({
  customer_id: customerId, customer_name: name, start_time: new Date(`${start}Z`), end_time: end ? new Date(`${end}Z`) : null,
  customer_rounding_minutes: null, customer_rounding_direction: null, ...extra,
});

describe('parseOverviewFilter', () => {
  test('takes no filter at all', () => {
    expect(parseOverviewFilter({})).toEqual({ filter: { customerId: null, period: null, timeZone: 'UTC' } });
  });

  test('reads the customer, the month and the time zone', () => {
    expect(parseOverviewFilter({ customerId: '3', month: '2026-09', tz: 'Europe/Berlin' })).toEqual({
      filter: { customerId: 3, period: { year: 2026, month: 9 }, timeZone: 'Europe/Berlin' },
    });
  });

  test('treats empty values as not given and an unknown time zone as UTC', () => {
    expect(parseOverviewFilter({ customerId: '', month: '', tz: 'Nowhere/Land' }).filter).toEqual({ customerId: null, period: null, timeZone: 'UTC' });
  });

  test.each(['0', '-1', 'abc', '1.5', '99999999999'])('refuses the customer id %s', (customerId) => {
    expect(parseOverviewFilter({ customerId }).error).toBe('customerId must be a whole number');
  });

  test.each(['2026-13', '2026-00', '2026-9', '26-09', 'foo', '0999-01'])('refuses the month %s', (month) => {
    expect(parseOverviewFilter({ month }).error).toBe('month must be a month in the form YYYY-MM');
  });

  test('refuses a parameter that was sent twice', () => {
    expect(parseOverviewFilter({ month: ['2026-09', '2026-10'] }).error).toBeDefined();
    expect(parseOverviewFilter({ customerId: ['1', '2'] }).error).toBeDefined();
  });
});

describe('reportsOf', () => {
  test('makes one report per customer and month, newest month first and by name within a month', () => {
    const reports = reportsOf([
      entry(2, 'Zeta', '2026-09-03T08:00:00', '2026-09-03T09:00:00'),
      entry(1, 'Alpha', '2026-09-04T08:00:00', '2026-09-04T08:30:00'),
      entry(1, 'Alpha', '2026-09-05T08:00:00', '2026-09-05T08:15:00'),
      entry(1, 'Alpha', '2026-10-01T08:00:00', '2026-10-01T09:00:00'),
    ], null, 'UTC');

    expect(reports).toEqual([
      { customerId: 1, customerName: 'Alpha', year: 2026, month: 10, minutes: 60 },
      { customerId: 1, customerName: 'Alpha', year: 2026, month: 9, minutes: 45 },
      { customerId: 2, customerName: 'Zeta', year: 2026, month: 9, minutes: 60 },
    ]);
  });

  test('puts an entry into the month of the time zone, not of UTC', () => {
    const late = entry(1, 'Alpha', '2026-08-31T23:30:00', '2026-09-01T00:00:00');

    expect(reportsOf([late], null, 'UTC')[0]).toMatchObject({ year: 2026, month: 8 });
    expect(reportsOf([late], null, 'Europe/Berlin')[0]).toMatchObject({ year: 2026, month: 9 });
  });

  test('rounds each entry by the rule of its customer, else the global rule', () => {
    const short = (id, name, extra) => entry(id, name, '2026-09-03T08:00:00', '2026-09-03T08:07:00', extra);
    const reports = reportsOf([
      short(1, 'Global'),
      short(2, 'Own', { customer_rounding_minutes: 30, customer_rounding_direction: 'up' }),
      short(3, 'None', { customer_rounding_minutes: 0, customer_rounding_direction: 'up' }),
    ], { minutes: 15, direction: 'up' }, 'UTC');

    expect(Object.fromEntries(reports.map((r) => [r.customerName, r.minutes]))).toEqual({ Global: 15, Own: 30, None: 7 });
  });

  test('lets a running entry make its month a report that counts 0 minutes for it', () => {
    const reports = reportsOf([entry(1, 'Alpha', '2026-09-03T08:00:00', null)], { minutes: 15, direction: 'up' }, 'UTC');

    expect(reports).toEqual([{ customerId: 1, customerName: 'Alpha', year: 2026, month: 9, minutes: 0 }]);
  });

  test('has no reports without entries', () => {
    expect(reportsOf([], null, 'UTC')).toEqual([]);
  });
});

describe('monthsOf', () => {
  test('lists each month once, as text, in the order of the reports', () => {
    const reports = [
      { year: 2026, month: 10 }, { year: 2026, month: 10 }, { year: 2026, month: 9 }, { year: 2025, month: 12 },
    ];

    expect(monthsOf(reports)).toEqual(['2026-10', '2026-09', '2025-12']);
    expect(monthText({ year: 2026, month: 1 })).toBe('2026-01');
  });
});
