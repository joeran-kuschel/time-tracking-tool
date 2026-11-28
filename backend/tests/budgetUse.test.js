const { budgetUse } = require('../src/utils/budgetUse');

const entry = (overrides) => ({
  project_id: 1, project_name: 'Website', customer_id: 1, hourly_rate: '60.00',
  start_time: '2026-09-21T08:00:00Z', end_time: '2026-09-21T09:00:00Z', ...overrides,
});
const use = (entries, { rule = null, unit = 0, timeZone = 'UTC' } = {}) => budgetUse(entries, rule, unit, timeZone);

describe('budgetUse', () => {
  test('adds up the minutes and the amount of a project over all months', () => {
    const result = use([entry({}), entry({ start_time: '2026-10-02T08:00:00Z', end_time: '2026-10-02T09:30:00Z', hourly_rate: '80.00' })]);

    expect(result.get(1)).toEqual({ minutes: 150, cents: 6000 + 12000 });
  });

  test('keeps projects apart', () => {
    const result = use([entry({}), entry({ project_id: 2, end_time: '2026-09-21T08:30:00Z' })]);

    expect(result.get(1).minutes).toBe(60);
    expect(result.get(2).minutes).toBe(30);
  });

  test('counts a running entry as 0', () => {
    expect(use([entry({ end_time: null })]).get(1)).toEqual({ minutes: 0, cents: 0 });
  });

  test('applies the rounding rule of each entry before adding up', () => {
    const rule = { minutes: 60, direction: 'up' };
    const result = use([entry({ end_time: '2026-09-21T08:20:00Z' }), entry({ end_time: '2026-09-22T08:20:00Z', start_time: '2026-09-22T08:00:00Z' })], { rule });

    expect(result.get(1)).toEqual({ minutes: 120, cents: 12000 });
  });

  test('rounds the hours of each month up to the billable unit, not the whole life at once', () => {
    const september = entry({ end_time: '2026-09-21T08:20:00Z' });
    const october = entry({ start_time: '2026-10-02T08:00:00Z', end_time: '2026-10-02T08:20:00Z' });

    // 20 minutes in each month are 1 hour each; added up first they would be 1 hour in total
    expect(use([september, october], { unit: 60 }).get(1)).toEqual({ minutes: 120, cents: 12000 });
  });

  test('takes the month in the time zone', () => {
    const lateSeptember = entry({ start_time: '2026-09-30T22:30:00Z', end_time: '2026-09-30T22:50:00Z' });
    const october = entry({ start_time: '2026-10-05T08:00:00Z', end_time: '2026-10-05T08:20:00Z' });

    expect(use([lateSeptember, october], { unit: 60, timeZone: 'Europe/Berlin' }).get(1).minutes).toBe(60);
    expect(use([lateSeptember, october], { unit: 60 }).get(1).minutes).toBe(120);
  });

  test('uses the unit of the customer of the entries, the global one for a customer without its own', () => {
    const own = entry({ customer_id: 1, customer_billable_unit_minutes: 0, end_time: '2026-09-21T08:20:00Z' });
    const global = entry({ project_id: 2, customer_id: 2, end_time: '2026-09-21T08:20:00Z' });

    const result = use([own, global], { unit: 60 });

    expect(result.get(1).minutes).toBe(20);
    expect(result.get(2).minutes).toBe(60);
  });

  test('is empty without entries', () => {
    expect(use([]).size).toBe(0);
  });
});
