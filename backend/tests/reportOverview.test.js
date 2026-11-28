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

describe('reportsOf with a billable unit', () => {
  const work = (project, start, end, extra = {}) => entry(1, 'Alpha', `2026-09-${start}`, end ? `2026-09-${end}` : null, { project_id: project, ...extra });

  test('is the list as before when the unit is 0 or not given', () => {
    const entries = [work(1, '03T08:00:00', '03T08:20:00'), work(2, '04T08:00:00', '04T08:10:00')];

    expect(reportsOf(entries, null, 'UTC', 0)).toEqual(reportsOf(entries, null, 'UTC'));
    expect(reportsOf(entries, null, 'UTC')[0].minutes).toBe(30);
  });

  test('rounds the minutes of each project up to the unit and adds the projects', () => {
    const entries = [
      work(1, '03T08:00:00', '03T08:20:00'),
      work(2, '04T08:00:00', '04T08:10:00'),
      work(1, '05T08:00:00', '05T08:20:00'),
    ];

    // Project 1: 40 -> 60, project 2: 10 -> 60
    expect(reportsOf(entries, null, 'UTC', 60)[0].minutes).toBe(120);
    // 40 -> 60 and 10 -> 30 with half hours
    expect(reportsOf(entries, null, 'UTC', 30)[0].minutes).toBe(90);
  });

  test('a project exactly on the unit adds nothing, one minute over adds a whole unit', () => {
    expect(reportsOf([work(1, '03T08:00:00', '03T09:00:00')], null, 'UTC', 60)[0].minutes).toBe(60);
    expect(reportsOf([work(1, '03T08:00:00', '03T09:01:00')], null, 'UTC', 60)[0].minutes).toBe(120);
  });

  test('a month with only a running entry has 0 minutes, and an entry ending before it starts counts 0', () => {
    expect(reportsOf([work(1, '03T08:00:00', null)], null, 'UTC', 60)[0].minutes).toBe(0);
    expect(reportsOf([work(1, '03T09:00:00', '03T08:00:00'), work(1, '04T08:00:00', '04T08:10:00')], null, 'UTC', 30)[0].minutes).toBe(30);
  });

  test('rounds after the rule of the entries', () => {
    // 10 minutes billed as 15 each, three times: 45 -> 60 with an hour (not 30 x 3)
    const entries = [3, 4, 5].map((day) => work(1, `0${day}T08:00:00`, `0${day}T08:10:00`));

    expect(reportsOf(entries, { minutes: 15, direction: 'up' }, 'UTC', 60)[0].minutes).toBe(60);
  });

  test('counts each customer and month on its own', () => {
    const entries = [
      entry(1, 'Alpha', '2026-09-03T08:00:00', '2026-09-03T08:10:00', { project_id: 1 }),
      entry(2, 'Zeta', '2026-09-03T08:00:00', '2026-09-03T08:10:00', { project_id: 2 }),
      entry(1, 'Alpha', '2026-10-03T08:00:00', '2026-10-03T08:10:00', { project_id: 1 }),
    ];

    expect(reportsOf(entries, null, 'UTC', 60).map((r) => [r.customerName, r.month, r.minutes])).toEqual([['Alpha', 10, 60], ['Alpha', 9, 60], ['Zeta', 9, 60]]);
  });

  test('the month of an entry follows the time zone before the unit is applied', () => {
    // 2026-08-31 23:30 UTC is already September in Berlin
    const entries = [entry(1, 'Alpha', '2026-08-31T23:30:00', '2026-08-31T23:40:00', { project_id: 1 })];

    expect(reportsOf(entries, null, 'Europe/Berlin', 60)).toEqual([{ customerId: 1, customerName: 'Alpha', year: 2026, month: 9, minutes: 60 }]);
  });

  test('a unit of the customer overrides the global one, and 0 turns it off', () => {
    const entries = [work(1, '03T08:00:00', '03T08:10:00', { customer_billable_unit_minutes: 30 }), entry(2, 'Zeta', '2026-09-03T08:00:00', '2026-09-03T08:10:00', { project_id: 2, customer_billable_unit_minutes: 0 })];

    expect(reportsOf(entries, null, 'UTC', 60).map((r) => [r.customerName, r.minutes])).toEqual([['Alpha', 30], ['Zeta', 10]]);
  });

  test('the reports carry no helper fields', () => {
    expect(Object.keys(reportsOf([work(1, '03T08:00:00', '03T08:10:00')], null, 'UTC', 60)[0]).sort()).toEqual(['customerId', 'customerName', 'minutes', 'month', 'year']);
  });
});
