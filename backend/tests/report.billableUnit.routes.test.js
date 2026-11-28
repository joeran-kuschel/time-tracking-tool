const { createTestPool } = require('./helpers/testDb');

let mockPool;
jest.mock('../src/config/database', () => ({
  query: (...args) => mockPool.query(...args),
}));
jest.mock('../src/models/Session');

const Session = require('../src/models/Session');
const { createApp } = require('../src/app');

// The billable unit (#91) on the real schema: the report, its CSV and the list of reports show the same hours
const LOGGED_IN = { Cookie: 'session=abc' };
let server;
let baseUrl;
let customerId;
let web;
let app;

const get = (url) => fetch(`${baseUrl}/api/reports/${url}`, { headers: LOGGED_IN });
const report = async (query = '') => (await get(`customer/${customerId}?month=9&year=2026&tz=UTC&${query}`)).json();
const csv = async (query = '') => Buffer.from(await (await get(`customer/${customerId}/csv?month=9&year=2026&tz=UTC&lang=en&${query}`)).arrayBuffer()).toString('utf8').slice(1).split('\r\n').filter(Boolean);
const overviewMinutes = async () => (await (await get('overview?month=2026-09&tz=UTC')).json()).reports.find((r) => r.customerId === customerId).minutes;
const setUnit = (minutes) => mockPool.query('INSERT INTO settings (id, billable_unit_minutes) VALUES (1, $1) ON CONFLICT (id) DO UPDATE SET billable_unit_minutes = $1', [minutes]);
const entry = (project, start, end, task = null) =>
  mockPool.query('INSERT INTO time_entries (project_id, start_time, end_time, task) VALUES ($1, $2, $3, $4)', [project, start, end, task]);

beforeAll((done) => {
  server = createApp({ corsOrigins: [] }).listen(0, () => {
    baseUrl = `http://127.0.0.1:${server.address().port}`;
    done();
  });
});

afterAll((done) => {
  server.close(done);
});

beforeEach(async () => {
  mockPool = createTestPool();
  Session.findUser.mockResolvedValue({ id: 1, email: 'me@example.com' });
  jest.spyOn(console, 'error').mockImplementation(() => {});

  customerId = (await mockPool.query("INSERT INTO customers (name) VALUES ('Muster GmbH') RETURNING id")).rows[0].id;
  web = (await mockPool.query("INSERT INTO projects (customer_id, name, hourly_rate) VALUES ($1, 'Website', 90) RETURNING id", [customerId])).rows[0].id;
  app = (await mockPool.query("INSERT INTO projects (customer_id, name, hourly_rate) VALUES ($1, 'App', 50) RETURNING id", [customerId])).rows[0].id;
  // Website: 40 + 30 minutes, App: 10 minutes
  await entry(web, '2026-09-02 08:00:00', '2026-09-02 08:40:00');
  await entry(app, '2026-09-03 08:00:00', '2026-09-03 08:10:00');
  await entry(web, '2026-09-04 08:00:00', '2026-09-04 08:30:00');
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('reports with the billable unit, on the real schema', () => {
  test('without a unit nothing changes: no unit, no adjustment, the sum of the entries and the same CSV rows', async () => {
    const body = await report('amounts=1');

    expect(body).not.toHaveProperty('billableUnit');
    expect(body.projects.every((p) => !('adjustmentHours' in p))).toBe(true);
    expect(body.totalHours).toBe('1.33');
    expect(await csv()).toHaveLength(4);
    expect(await overviewMinutes()).toBe(80);
  });

  test('a unit of 60 rounds the projects up; the report, the CSV and the list show 3 hours', async () => {
    await setUnit(60);

    const body = await report('amounts=1');
    const lines = await csv('amounts=1');

    expect(body.billableUnit).toBe(60);
    expect(body.totalHours).toBe('3.00');
    expect(body.totalAmount).toBe('230.00');
    expect(body.projects.map((p) => [p.name, p.hours, p.amount])).toEqual([['Website', '2.00', '180.00'], ['App', '1.00', '50.00']]);
    expect(await overviewMinutes()).toBe(180);
    // Header, three entries and two adjustment rows: the hours and amounts of the rows add up to the billed ones
    expect(lines).toHaveLength(6);
    const sum = (column) => lines.slice(1).reduce((total, line) => total + Number(line.split(',')[column]), 0);
    expect(sum(6)).toBeCloseTo(3, 1);
    expect(sum(8)).toBeCloseTo(230, 1);
  });

  test('a unit of 30 gives 2 hours', async () => {
    await setUnit(30);

    expect((await report()).totalHours).toBe('2.00');
    expect(await overviewMinutes()).toBe(120);
  });

  test('the unit applies per month: the hours of two months are not added up', async () => {
    await setUnit(60);
    await entry(web, '2026-10-05 08:00:00', '2026-10-05 08:10:00');

    const october = await (await get(`customer/${customerId}?month=10&year=2026&tz=UTC`)).json();

    expect(october.totalHours).toBe('1.00');
    expect((await report()).totalHours).toBe('3.00');
  });

  test('works with the rounding of entries, which comes first', async () => {
    await mockPool.query('INSERT INTO settings (id, rounding_minutes, rounding_direction, billable_unit_minutes) VALUES (1, 15, \'up\', 60)');

    // Website 45 + 30, App 15: 75 -> 120 and 15 -> 60
    const body = await report();

    expect(body.totalHours).toBe('3.00');
    expect(await overviewMinutes()).toBe(180);
  });

  test('with group=task the total is the same as without', async () => {
    await setUnit(60);
    await entry(web, '2026-09-02 10:00:00', '2026-09-02 10:10:00', 'Fix');
    await entry(web, '2026-09-02 11:00:00', '2026-09-02 11:10:00', 'fix');

    const detailed = await report('amounts=1');
    const grouped = await report('amounts=1&group=task');

    expect(grouped.entries.length).toBeLessThan(detailed.entries.length);
    expect(grouped.totalHours).toBe(detailed.totalHours);
    expect(grouped.totalAmount).toBe(detailed.totalAmount);
    expect(await overviewMinutes()).toBe(Math.round(Number(grouped.totalHours) * 60));
  });

  test('a running entry in a project does not add to its hours', async () => {
    await setUnit(60);
    await entry(app, '2026-09-20 08:00:00', null);

    expect((await report()).totalHours).toBe('3.00');
    expect(await overviewMinutes()).toBe(180);
  });

  test('the PDF is a real PDF with a unit and without amounts', async () => {
    await setUnit(60);

    const response = await get(`customer/${customerId}/pdf?month=9&year=2026&tz=UTC&lang=en`);

    expect(response.status).toBe(200);
    expect(Buffer.from(await response.arrayBuffer()).subarray(0, 5).toString()).toBe('%PDF-');
  });
});

describe('the billable unit of a customer, on the real schema', () => {
  const setOwn = (minutes) => mockPool.query('UPDATE customers SET billable_unit_minutes = $1 WHERE id = $2', [minutes, customerId]);
  // Website 70 minutes, App 10 minutes: 60 gives 2 h + 1 h = 3 h, 30 gives 1.5 h + 0.5 h = 2 h, no unit 1.33 h

  test('an own unit of 30 wins over the global 60 in the report, the CSV and the list', async () => {
    await setUnit(60);
    await setOwn(30);

    const body = await report('amounts=1');
    const lines = await csv('amounts=1');

    expect(body.billableUnit).toBe(30);
    expect(body.totalHours).toBe('2.00');
    expect(body.projects.map((p) => [p.name, p.hours])).toEqual([['Website', '1.50'], ['App', '0.50']]);
    expect(lines).toHaveLength(6);
    expect(lines.slice(1).reduce((total, line) => total + Number(line.split(',')[6]), 0)).toBeCloseTo(2, 1);
    expect(await overviewMinutes()).toBe(120);
  });

  test('an own unit of 0 is exact although the global unit is 60', async () => {
    await setUnit(60);
    await setOwn(0);

    const body = await report('amounts=1');

    expect(body).not.toHaveProperty('billableUnit');
    expect(body.projects.every((p) => !('adjustmentHours' in p))).toBe(true);
    expect(body.totalHours).toBe('1.33');
    expect(await csv()).toHaveLength(4);
    expect(await overviewMinutes()).toBe(80);
  });

  test('a customer without an own unit (null) follows the global one', async () => {
    await setUnit(60);
    await setOwn(null);

    expect((await report()).billableUnit).toBe(60);
    expect(await overviewMinutes()).toBe(180);
  });

  test('an own unit of 60 applies without a global unit', async () => {
    await setOwn(60);

    expect((await report()).totalHours).toBe('3.00');
    expect(await overviewMinutes()).toBe(180);
  });

  test('the unit of one customer does not touch another one in the list', async () => {
    await setUnit(60);
    await setOwn(0);
    const other = (await mockPool.query("INSERT INTO customers (name) VALUES ('Andere') RETURNING id")).rows[0].id;
    const project = (await mockPool.query("INSERT INTO projects (customer_id, name, hourly_rate) VALUES ($1, 'X', 10) RETURNING id", [other])).rows[0].id;
    await entry(project, '2026-09-02 08:00:00', '2026-09-02 08:10:00');

    const { reports } = await (await get('overview?month=2026-09&tz=UTC')).json();

    expect(reports.map((r) => [r.customerName, r.minutes]).sort()).toEqual([['Andere', 60], ['Muster GmbH', 80]]);
  });

  test('the PDF with an own unit is a real PDF', async () => {
    await setOwn(30);

    const response = await get(`customer/${customerId}/pdf?month=9&year=2026&tz=UTC&lang=en`);

    expect(response.status).toBe(200);
    expect(Buffer.from(await response.arrayBuffer()).subarray(0, 5).toString()).toBe('%PDF-');
  });
});
