const { billableOnly, parseBillable } = require('../src/utils/billable');
const { billedHours, withBilledHours, withBilling } = require('../src/utils/rounding');
const { reportMinutes } = require('../src/utils/hours');
const { reportAmounts } = require('../src/utils/amounts');

const entry = (overrides) => ({
  id: 1, project_id: 1, project_name: 'Web', hourly_rate: '60.00',
  start_time: '2026-09-21T08:00:00Z', end_time: '2026-09-21T09:00:00Z', ...overrides,
});

describe('billableOnly', () => {
  test('leaves out the entries that are not billable, and keeps those without the flag', () => {
    const list = [entry({ id: 1, billable: true }), entry({ id: 2, billable: false }), entry({ id: 3 })];

    expect(billableOnly(list).map((e) => e.id)).toEqual([1, 3]);
  });

  test('answers the list itself when every entry is billed', () => {
    const list = [entry({ billable: true }), entry({})];

    expect(billableOnly(list)).toBe(list);
    expect(billableOnly([])).toEqual([]);
  });
});

describe('parseBillable', () => {
  test('takes a boolean, and leaves a missing flag undefined so the stored one stays', () => {
    expect(parseBillable(true)).toEqual({ value: true });
    expect(parseBillable(false)).toEqual({ value: false });
    expect(parseBillable(undefined)).toEqual({ value: undefined });
  });

  test.each([['true'], [0], [1], [null], [{}], ['']])('refuses %j', (value) => {
    expect(parseBillable(value)).toEqual({ error: 'billable must be true or false' });
  });
});

describe('a not billable entry in the billed figures', () => {
  const rule = { minutes: 60, direction: 'up' };

  test('has no billed hours, with and without a rounding rule, finished or running', () => {
    expect(billedHours(entry({ billable: false }), null)).toBe('0.00');
    expect(billedHours(entry({ billable: false }), rule)).toBe('0.00');
    expect(billedHours(entry({ billable: false, end_time: null }), rule)).toBe('0.00');
    expect(billedHours(entry({ billable: true, end_time: '2026-09-21T08:20:00Z' }), rule)).toBe('1.00');
  });

  test('is counted 0 by the report even when no rule applies to the other entries', () => {
    const [billed, free] = withBilledHours([entry({ billable: true }), entry({ billable: false })], null);

    expect(reportMinutes(billed)).toBe(60);
    expect(reportMinutes(free)).toBe(0);
  });

  test('leaves the entries as they are when all are billable and no rule applies', () => {
    const list = [entry({ billable: true })];

    expect(withBilledHours(list, null)).toBe(list);
  });

  test('has a billed amount of 0, and the amounts of the others add up without it', () => {
    const rows = withBilling([entry({ billable: true }), entry({ id: 2, billable: false })], null);

    expect(rows.map((e) => [e.billed_hours, e.billed_amount])).toEqual([[null, null], ['0.00', '0.00']]);
    expect(reportAmounts(rows).totalCents).toBe(6000);
  });

  test('does not count toward the hours that the billable unit rounds up', () => {
    const rows = withBilledHours([entry({ end_time: '2026-09-21T08:20:00Z' }), entry({ billable: false, end_time: '2026-09-21T10:00:00Z' })], null);

    const [project] = reportAmounts(rows, 60).projects;

    expect(project).toMatchObject({ minutes: 60, adjustmentMinutes: 40 });
  });
});
