jest.mock('../src/models/TimeEntry');
jest.mock('../src/models/Project');
jest.mock('../src/models/ReportStatus');
jest.mock('../src/models/Settings');

const TimeEntry = require('../src/models/TimeEntry');
const Project = require('../src/models/Project');
const ReportStatus = require('../src/models/ReportStatus');
const Settings = require('../src/models/Settings');
const controller = require('../src/controllers/dashboardController');
const router = require('../src/routes/dashboard');

function mockResponse() {
  const res = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res;
}

const query = { from: '2026-08-31T00:00:00.000Z', to: '2026-10-01T00:00:00.000Z', month: '9', year: '2026' };

describe('dashboardController.get', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    TimeEntry.getInRange.mockResolvedValue([{ id: 1 }]);
    TimeEntry.getRecent.mockResolvedValue([{ id: 2 }]);
    Project.getAllWithCustomer.mockResolvedValue([{ id: 3 }]);
    ReportStatus.forMonth.mockResolvedValue([{ customer_id: 4, status: 'sent' }]);
    Settings.get.mockResolvedValue({ showAmounts: false, roundingMinutes: 0, roundingDirection: 'up', showRoundingNote: false });
  });

  test('returns the entries of the range, recent entries, projects and last month\'s reports', async () => {
    const res = mockResponse();

    await controller.get({ query }, res);

    expect(TimeEntry.getInRange).toHaveBeenCalledWith(query.from, query.to, 'UTC');
    expect(TimeEntry.getRecent).toHaveBeenCalledWith(5);
    expect(ReportStatus.forMonth).toHaveBeenCalledWith(2026, 8, { from: '2026-08-01T00:00:00.000Z', to: '2026-09-01T00:00:00.000Z' });
    expect(res.json).toHaveBeenCalledWith({
      entries: [{ id: 1 }],
      recent: [{ id: 2 }],
      projects: [{ id: 3 }],
      adjustments: [], lastMonthReports: { month: 8, year: 2026, reports: [{ customer_id: 4, status: 'sent' }] },
    });
  });

  test('prices the entries in the browser\'s time zone (the month of a rate), UTC for an unknown one', async () => {
    await controller.get({ query: { ...query, tz: 'Europe/Berlin' } }, mockResponse());
    await controller.get({ query: { ...query, tz: 'Not/AZone' } }, mockResponse());

    expect(TimeEntry.getInRange).toHaveBeenNthCalledWith(1, query.from, query.to, 'Europe/Berlin');
    expect(TimeEntry.getInRange).toHaveBeenNthCalledWith(2, query.from, query.to, 'UTC');
  });

  test('takes December of the year before for January', async () => {
    await controller.get({ query: { ...query, month: '1' } }, mockResponse());

    expect(ReportStatus.forMonth).toHaveBeenCalledWith(2025, 12, expect.anything());
  });

  test('limits last month by the browser\'s time zone', async () => {
    await controller.get({ query: { ...query, tz: 'Europe/Berlin' } }, mockResponse());

    expect(ReportStatus.forMonth).toHaveBeenCalledWith(2026, 8, { from: '2026-07-31T22:00:00.000Z', to: '2026-08-31T22:00:00.000Z' });
  });

  test.each([
    { from: undefined }, { to: 'not a date' }, { from: query.to, to: query.from }, { month: '13' }, { year: undefined },
  ])('answers 400 for %p', async (change) => {
    const res = mockResponse();

    await controller.get({ query: { ...query, ...change } }, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(TimeEntry.getInRange).not.toHaveBeenCalled();
  });

  test('answers 500 when the database fails', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    TimeEntry.getInRange.mockRejectedValue(new Error('down'));
    const res = mockResponse();

    await controller.get({ query }, res);

    expect(res.status).toHaveBeenCalledWith(500);
  });
});

test('serves the dashboard at the router root', () => {
  const route = router.stack.find((layer) => layer.route?.path === '/');
  expect(route.route.methods.get).toBe(true);
});

describe('dashboardController.get with a rounding rule', () => {
  const entry = (id, minutes, rate = '80.00') => ({
    id, project_id: 7, project_name: 'Web', hourly_rate: rate, customer_id: 1, customer_name: 'Muster',
    start_time: '2026-09-21T08:00:00Z', end_time: new Date(Date.UTC(2026, 8, 21, 8, minutes)).toISOString(),
  });
  const rule = (roundingMinutes, roundingDirection) =>
    Settings.get.mockResolvedValue({ showAmounts: false, roundingMinutes, roundingDirection, showRoundingNote: false });

  beforeEach(() => {
    jest.clearAllMocks();
    TimeEntry.getInRange.mockResolvedValue([entry(1, 65), entry(2, 20)]);
    TimeEntry.getRecent.mockResolvedValue([entry(3, 65)]);
    Project.getAllWithCustomer.mockResolvedValue([{ id: 7 }]);
    ReportStatus.forMonth.mockResolvedValue([]);
  });

  test('adds billed_hours, billed_amount and the rule that produced them to the entries of the range', async () => {
    rule(15, 'up');
    const res = mockResponse();

    await controller.get({ query }, res);

    const body = res.json.mock.calls[0][0];
    expect(body).not.toHaveProperty('rounding');
    expect(body.entries.map((e) => e.billed_rule)).toEqual([{ minutes: 15, direction: 'up' }, { minutes: 15, direction: 'up' }]);
    expect(body.entries.map((e) => [e.billed_hours, e.billed_amount])).toEqual([['1.25', '100.00'], ['0.50', '40.00']]);
    // the entries stay exact
    expect(body.entries[0].end_time).toBe(entry(1, 65).end_time);
  });

  test('never rounds the recent entries', async () => {
    rule(30, 'nearest');
    const res = mockResponse();

    await controller.get({ query }, res);

    const { recent } = res.json.mock.calls[0][0];
    expect(recent).toEqual([entry(3, 65)]);
    expect(recent[0]).not.toHaveProperty('billed_hours');
  });

  test('uses the rule of the settings: to the nearest half hour', async () => {
    rule(30, 'nearest');
    const res = mockResponse();

    await controller.get({ query }, res);

    const body = res.json.mock.calls[0][0];
    expect(body.entries.map((e) => e.billed_rule)).toEqual([{ minutes: 30, direction: 'nearest' }, { minutes: 30, direction: 'nearest' }]);
    expect(body.entries.map((e) => e.billed_hours)).toEqual(['1.00', '0.50']);
  });

  test('without a rule the answer is as before: no billed fields and no rounding', async () => {
    rule(0, 'up');
    const res = mockResponse();

    await controller.get({ query }, res);

    const body = res.json.mock.calls[0][0];
    expect(body).not.toHaveProperty('rounding');
    expect(body.entries).toEqual([entry(1, 65), entry(2, 20)]);
    expect(Object.keys(body).sort()).toEqual(['adjustments', 'entries', 'lastMonthReports', 'projects', 'recent']);
  });

  test('answers 500 when the settings can not be read', async () => {
    Settings.get.mockRejectedValue(new Error('down'));
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const res = mockResponse();

    await controller.get({ query }, res);

    expect(res.status).toHaveBeenCalledWith(500);
    console.error.mockRestore();
  });
});

describe('dashboardController.get with the rounding rules of customers', () => {
  const entry = (id, customer, minutes, own = {}) => ({
    id, project_id: customer, project_name: 'Web', hourly_rate: '80.00', customer_id: customer, customer_name: `K${customer}`,
    start_time: '2026-09-21T08:00:00Z', end_time: new Date(Date.UTC(2026, 8, 21, 8, minutes)).toISOString(),
    customer_rounding_minutes: null, customer_rounding_direction: null, ...own,
  });
  const settings = (roundingMinutes) =>
    Settings.get.mockResolvedValue({ showAmounts: false, roundingMinutes, roundingDirection: 'up', showRoundingNote: false });

  beforeEach(() => {
    jest.clearAllMocks();
    TimeEntry.getRecent.mockResolvedValue([]);
    Project.getAllWithCustomer.mockResolvedValue([]);
    ReportStatus.forMonth.mockResolvedValue([]);
  });

  test('each entry is billed by the rule of its customer', async () => {
    settings(15);
    TimeEntry.getInRange.mockResolvedValue([
      entry(1, 1, 65),
      entry(2, 2, 65, { customer_rounding_minutes: 60, customer_rounding_direction: 'up' }),
      entry(3, 3, 65, { customer_rounding_minutes: 0, customer_rounding_direction: 'up' }),
    ]);
    const res = mockResponse();

    await controller.get({ query }, res);

    const { entries } = res.json.mock.calls[0][0];
    expect(entries.map((e) => [e.billed_hours, e.billed_amount])).toEqual([['1.25', '100.00'], ['2.00', '160.00'], [null, null]]);
    expect(entries.map((e) => e.billed_rule)).toEqual([{ minutes: 15, direction: 'up' }, { minutes: 60, direction: 'up' }, null]);
  });

  test('an own rule rounds although the global setting is off, the others stay exact', async () => {
    settings(0);
    TimeEntry.getInRange.mockResolvedValue([entry(1, 1, 65), entry(2, 2, 65, { customer_rounding_minutes: 30, customer_rounding_direction: 'nearest' })]);
    const res = mockResponse();

    await controller.get({ query }, res);

    const { entries } = res.json.mock.calls[0][0];
    expect(entries.map((e) => e.billed_hours)).toEqual([null, '1.00']);
    expect(entries.map((e) => e.billed_rule)).toEqual([null, { minutes: 30, direction: 'nearest' }]);
  });
});

describe('dashboardController.get with a billable unit', () => {
  const entry = (id, minutes, { start = '2026-09-21T08:00:00Z', unit, project = 7, customer = 1 } = {}) => ({
    id, project_id: project, project_name: `P${project}`, hourly_rate: '60.00', customer_id: customer, customer_name: 'Muster',
    customer_billable_unit_minutes: unit, start_time: start,
    end_time: new Date(new Date(start).getTime() + minutes * 60000).toISOString(),
  });
  const settings = (billableUnitMinutes) =>
    Settings.get.mockResolvedValue({ roundingMinutes: 0, roundingDirection: 'up', billableUnitMinutes });
  const answer = async (entries, extra = {}) => {
    TimeEntry.getInRange.mockResolvedValue(entries);
    const res = mockResponse();
    await controller.get({ query: { ...query, ...extra } }, res);
    return res.json.mock.calls[0][0];
  };

  beforeEach(() => {
    jest.clearAllMocks();
    TimeEntry.getRecent.mockResolvedValue([]);
    Project.getAllWithCustomer.mockResolvedValue([]);
    ReportStatus.forMonth.mockResolvedValue([]);
  });

  test('without a unit there are no adjustments and the entries are unchanged', async () => {
    settings(0);
    const entries = [entry(1, 47)];

    const body = await answer(entries);

    expect(body.adjustments).toEqual([]);
    expect(body.entries).toEqual(entries);
  });

  test('with the global unit it lists what each project gets and marks the entries with the unit', async () => {
    settings(60);

    const body = await answer([entry(1, 47), entry(2, 20, { project: 8 })]);

    expect(body.adjustments).toEqual([{ projectId: 7, minutes: 13, amount: '13.00' }, { projectId: 8, minutes: 40, amount: '40.00' }]);
    expect(body.entries.map((e) => e.billed_unit)).toEqual([60, 60]);
  });

  test('the entries stay exact', async () => {
    settings(60);

    const [first] = (await answer([entry(1, 47)])).entries;

    expect(first.end_time).toBe(entry(1, 47).end_time);
  });

  test('a customer with its own unit uses it, another one the global unit', async () => {
    settings(60);

    const body = await answer([entry(1, 10, { unit: 30, customer: 1, project: 7 }), entry(2, 10, { unit: null, customer: 2, project: 8 })]);

    expect(body.adjustments).toEqual([{ projectId: 7, minutes: 20, amount: '20.00' }, { projectId: 8, minutes: 50, amount: '50.00' }]);
    expect(body.entries.map((e) => e.billed_unit)).toEqual([30, 60]);
  });

  test('a customer with an own unit is rounded without a global unit; the others stay as they are', async () => {
    settings(0);

    const body = await answer([entry(1, 10, { unit: 30, customer: 1, project: 7 }), entry(2, 10, { unit: null, customer: 2, project: 8 })]);

    expect(body.adjustments).toEqual([{ projectId: 7, minutes: 20, amount: '20.00' }]);
    expect(body.entries.map((e) => e.billed_unit)).toEqual([30, 0]);
  });

  test('a customer on the unit 0 gets no adjustment under a global unit', async () => {
    settings(60);

    const body = await answer([entry(1, 10, { unit: 0 })]);

    expect(body.adjustments).toEqual([]);
    expect(body.entries[0].billed_unit).toBe(0);
  });

  test('the entries of the week outside the month are marked, but not rounded: the adjustments are about the month', async () => {
    settings(60);
    // 31 August is in the range (the week reaches into it), but not in September
    const body = await answer([entry(1, 10, { start: '2026-08-31T09:00:00Z', project: 8 }), entry(2, 10)]);

    expect(body.adjustments).toEqual([{ projectId: 7, minutes: 50, amount: '50.00' }]);
    expect(body.entries).toHaveLength(2);
  });

  test('the first and the last moment of the month belong to it, the moment after does not', async () => {
    settings(60);

    const body = await answer([
      entry(1, 10, { start: '2026-09-01T00:00:00Z', project: 1 }),
      entry(2, 10, { start: '2026-09-30T23:50:00Z', project: 2 }),
      entry(3, 10, { start: '2026-10-01T00:00:00Z', project: 3 }),
    ]);

    expect(body.adjustments.map((a) => a.projectId)).toEqual([1, 2]);
  });

  test('the month follows the browser\'s time zone: Europe/Berlin starts it two hours before UTC', async () => {
    settings(60);
    const entries = [
      entry(1, 10, { start: '2026-08-31T21:30:00Z', project: 1 }), // 23:30 on 31 August in Berlin
      entry(2, 10, { start: '2026-08-31T22:00:00Z', project: 2 }), // 00:00 on 1 September in Berlin
      entry(3, 10, { start: '2026-09-30T21:50:00Z', project: 3 }), // 23:50 on 30 September in Berlin
      entry(4, 10, { start: '2026-09-30T22:00:00Z', project: 4 }), // 00:00 on 1 October in Berlin
    ];

    const berlin = await answer(entries, { tz: 'Europe/Berlin' });
    const utc = await answer(entries, { tz: 'UTC' });

    expect(berlin.adjustments.map((a) => a.projectId)).toEqual([2, 3]);
    expect(utc.adjustments.map((a) => a.projectId)).toEqual([3, 4]);
  });

  test('a running entry gives its project no adjustment', async () => {
    settings(60);

    const body = await answer([{ ...entry(1, 0), end_time: null }]);

    expect(body.adjustments).toEqual([]);
  });

  test('never marks or rounds the recent entries', async () => {
    settings(60);
    TimeEntry.getRecent.mockResolvedValue([entry(9, 47)]);

    const body = await answer([entry(1, 47)]);

    expect(body.recent[0]).not.toHaveProperty('billed_unit');
  });
});
