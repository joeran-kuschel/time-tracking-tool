const { monthAdjustments } = require('../src/utils/unitAdjustments');

// What the billable unit adds to the billing figures of a month: per project the minutes and the amount (a string with two
// decimals) the unit adds to the sum of its entries
const entry = (minutes, { project = 7, rate = '60.00', customer = 1, unit, billed } = {}) => ({
  project_id: project,
  project_name: `P${project}`,
  hourly_rate: rate,
  customer_id: customer,
  customer_billable_unit_minutes: unit,
  start_time: '2026-09-21T08:00:00Z',
  end_time: new Date(Date.UTC(2026, 8, 21, 8, minutes)).toISOString(),
  ...(billed && { billed_hours: billed }),
});

describe('monthAdjustments', () => {
  test('is empty without entries', () => {
    expect(monthAdjustments([], 60)).toEqual([]);
  });

  test('is empty without a unit, however the entries look', () => {
    expect(monthAdjustments([entry(47)], 0)).toEqual([]);
    expect(monthAdjustments([entry(47)])).toEqual([]);
  });

  test('is empty when the project is exactly on the unit', () => {
    expect(monthAdjustments([entry(30), entry(30)], 60)).toEqual([]);
  });

  test('rounds a project up: 47 minutes at 60.00 with a unit of 60 add 13 minutes and 13.00', () => {
    expect(monthAdjustments([entry(47)], 60)).toEqual([{ projectId: 7, minutes: 13, amount: '13.00' }]);
  });

  test('one minute over the unit adds the rest of the next unit', () => {
    expect(monthAdjustments([entry(61)], 60)).toEqual([{ projectId: 7, minutes: 59, amount: '59.00' }]);
    expect(monthAdjustments([entry(31)], 30)).toEqual([{ projectId: 7, minutes: 29, amount: '29.00' }]);
  });

  test('adds the entries of a project up before rounding: 20 + 20 minutes with a unit of 30 are 60', () => {
    expect(monthAdjustments([entry(20), entry(20)], 30)).toEqual([{ projectId: 7, minutes: 20, amount: '20.00' }]);
  });

  test('rounds each project on its own, at its own rate', () => {
    const adjustments = monthAdjustments([entry(10, { project: 7, rate: '90.00' }), entry(40, { project: 8, rate: '50.00' })], 60);

    expect(adjustments).toEqual([{ projectId: 7, minutes: 50, amount: '75.00' }, { projectId: 8, minutes: 20, amount: '16.67' }]);
  });

  test('uses the unit of each customer: its own, or the global one when it has none', () => {
    const adjustments = monthAdjustments([
      entry(10, { project: 1, customer: 1, unit: 30 }),
      entry(10, { project: 2, customer: 2, unit: 60 }),
      entry(10, { project: 3, customer: 3, unit: null }),
    ], 60);

    expect(adjustments.map((a) => [a.projectId, a.minutes])).toEqual([[1, 20], [2, 50], [3, 50]]);
  });

  test('a customer with the unit 0 has no adjustment, even with a global unit', () => {
    expect(monthAdjustments([entry(10, { unit: 0 })], 60)).toEqual([]);
  });

  test('a customer with an own unit is rounded without a global unit', () => {
    expect(monthAdjustments([entry(10, { unit: 30 })], 0)).toEqual([{ projectId: 7, minutes: 20, amount: '20.00' }]);
  });

  test('counts the billed hours of an entry (the rounding of entries) before its own minutes', () => {
    // 10 minutes billed as 15: 15 -> 30 adds 15, not 20
    expect(monthAdjustments([entry(10, { billed: '0.25' })], 30)).toEqual([{ projectId: 7, minutes: 15, amount: '15.00' }]);
  });

  test('a running entry counts 0 minutes and leaves no adjustment', () => {
    const running = { ...entry(0), end_time: null };

    expect(monthAdjustments([running], 60)).toEqual([]);
    expect(monthAdjustments([running, entry(10)], 60)).toEqual([{ projectId: 7, minutes: 50, amount: '50.00' }]);
  });

  test('an entry that ends before it starts counts 0 minutes', () => {
    const backwards = { ...entry(0), start_time: '2026-09-21T09:00:00Z', end_time: '2026-09-21T08:00:00Z' };

    expect(monthAdjustments([backwards], 60)).toEqual([]);
  });

  test('a project without a rate is rounded in time only: the amount is 0.00', () => {
    expect(monthAdjustments([entry(10, { rate: null })], 60)).toEqual([{ projectId: 7, minutes: 50, amount: '0.00' }]);
  });

  test('lists a project whose minutes are on the unit but whose amount changes by a cent', () => {
    // 3 x 20 minutes at 0.25 an hour: 1 cent each, 3 cents together; 60 minutes at 0.25 are 25 cents
    const adjustments = monthAdjustments([entry(20, { rate: '0.25' }), entry(20, { rate: '0.25' }), entry(20, { rate: '0.25' })], 60);

    expect(adjustments).toEqual([{ projectId: 7, minutes: 0, amount: '0.01' }]);
  });

  test('a cent-only adjustment can be negative: the unit amount is rounded once, the entries each', () => {
    // 3 x 10 minutes at 0.10 an hour: 2 cents each (1.67), 6 together; 30 minutes are 5 cents
    const adjustments = monthAdjustments([entry(10, { rate: '0.10' }), entry(10, { rate: '0.10' }), entry(10, { rate: '0.10' })], 30);

    expect(adjustments).toEqual([{ projectId: 7, minutes: 0, amount: '-0.01' }]);
  });
});
