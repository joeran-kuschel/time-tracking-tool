const { createTestPool } = require('./helpers/testDb');

let mockPool;
jest.mock('../src/config/database', () => ({
  query: (...args) => mockPool.query(...args),
}));
jest.mock('../src/models/Session');

const Session = require('../src/models/Session');
const { createApp } = require('../src/app');

// The list of reports on the real schema, next to the report of one customer and month
const LOGGED_IN = { Cookie: 'session=abc' };
let server;
let baseUrl;
let muster;
let beta;

const overview = (query = '') => fetch(`${baseUrl}/api/reports/overview?${query}`, { headers: LOGGED_IN });
const body = async (query) => (await overview(query)).json();

async function customer(name, extra = '') {
  const id = (await mockPool.query(`INSERT INTO customers (name${extra ? ', rounding_minutes, rounding_direction' : ''}) VALUES ('${name}'${extra ? `, ${extra}` : ''}) RETURNING id`)).rows[0].id;
  const project = (await mockPool.query("INSERT INTO projects (customer_id, name, hourly_rate) VALUES ($1, 'Website', 80) RETURNING id", [id])).rows[0].id;
  return { id, project };
}
const entry = (project, start, end) =>
  mockPool.query('INSERT INTO time_entries (project_id, start_time, end_time) VALUES ($1, $2, $3)', [project, start, end]);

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

  muster = await customer('Muster GmbH');
  beta = await customer('Beta AG');
  await entry(muster.project, '2026-09-03 08:00:00', '2026-09-03 10:00:00');
  await entry(muster.project, '2026-09-04 08:00:00', '2026-09-04 08:40:00');
  await entry(muster.project, '2026-10-05 08:00:00', '2026-10-05 09:00:00');
  await entry(beta.project, '2026-09-10 08:00:00', '2026-09-10 08:30:00');
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('GET /api/reports/overview', () => {
  test('needs a login', async () => {
    Session.findUser.mockResolvedValue(null);

    expect((await fetch(`${baseUrl}/api/reports/overview`)).status).toBe(401);
  });

  test('lists one report per customer and month with entries, newest month first, with hours and a draft status', async () => {
    const data = await body();

    expect(data.reports).toEqual([
      { customerId: muster.id, customerName: 'Muster GmbH', year: 2026, month: 10, minutes: 60, status: 'draft' },
      { customerId: beta.id, customerName: 'Beta AG', year: 2026, month: 9, minutes: 30, status: 'draft' },
      { customerId: muster.id, customerName: 'Muster GmbH', year: 2026, month: 9, minutes: 160, status: 'draft' },
    ]);
    expect(data).toMatchObject({ total: 3, months: ['2026-10', '2026-09'], limit: 50, offset: 0 });
  });

  test('shows the stored status of a report', async () => {
    await mockPool.query("INSERT INTO report_status (customer_id, year, month, status) VALUES ($1, 2026, 9, 'sent')", [muster.id]);

    const { reports } = await body();

    expect(reports.map((r) => [r.customerName, r.month, r.status])).toEqual([
      ['Muster GmbH', 10, 'draft'], ['Beta AG', 9, 'draft'], ['Muster GmbH', 9, 'sent'],
    ]);
  });

  test('filters by customer, and the months follow the customer', async () => {
    const data = await body(`customerId=${beta.id}`);

    expect(data.reports.map((r) => r.customerName)).toEqual(['Beta AG']);
    expect(data).toMatchObject({ total: 1, months: ['2026-09'] });
  });

  test('filters by month but still lists all months for the month filter', async () => {
    const data = await body('month=2026-09');

    expect(data.reports.map((r) => r.customerName)).toEqual(['Beta AG', 'Muster GmbH']);
    expect(data).toMatchObject({ total: 2, months: ['2026-10', '2026-09'] });
  });

  test('narrows by customer and month together, and answers an empty list when nothing matches', async () => {
    expect((await body(`customerId=${beta.id}&month=2026-09`)).total).toBe(1);
    expect(await body(`customerId=${beta.id}&month=2026-10`)).toMatchObject({ reports: [], total: 0 });
    expect(await body('customerId=9999')).toMatchObject({ reports: [], total: 0, months: [] });
  });

  test('sends one page at a time and says how many there are', async () => {
    const first = await body('limit=2');
    const second = await body('limit=2&offset=2');

    expect(first.reports).toHaveLength(2);
    expect(first.total).toBe(3);
    expect(second.reports).toHaveLength(1);
    expect(second.reports[0]).toMatchObject({ customerName: 'Muster GmbH', month: 9 });
  });

  test('puts an entry into the month of the time zone of the browser', async () => {
    await entry(beta.project, '2026-10-31 23:30:00', '2026-10-31 23:45:00');

    const utc = await body(`customerId=${beta.id}`);
    const berlin = await body(`customerId=${beta.id}&tz=Europe/Berlin`);

    expect(utc.months).toEqual(['2026-10', '2026-09']);
    expect(berlin.months).toEqual(['2026-11', '2026-09']);
  });

  test.each([
    ['customerId=abc'], ['month=2026-13'], ['limit=0'], ['limit=201'], ['offset=-1'], ['limit=x'],
  ])('answers 400 for %s', async (query) => {
    expect((await overview(query)).status).toBe(400);
  });

  test('answers 500 when the database fails', async () => {
    mockPool = { query: () => Promise.reject(new Error('down')) };

    const response = await overview();

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'Failed to fetch the reports' });
  });

  test.each([
    ['no rounding', null],
    ['a rule of the customer', 'minutes 30'],
  ])('shows the same hours as the report page with %s', async (_, rule) => {
    if (rule) await mockPool.query('UPDATE customers SET rounding_minutes = 30, rounding_direction = $1 WHERE id = $2', ['up', muster.id]);

    const { reports } = await body();
    const report = await (await fetch(`${baseUrl}/api/reports/customer/${muster.id}?month=9&year=2026`, { headers: LOGGED_IN })).json();
    const row = reports.find((r) => r.customerId === muster.id && r.month === 9);

    expect((row.minutes / 60).toFixed(2)).toBe(report.totalHours);
  });

  test('answers an empty page, with the total, when the offset is beyond the total', async () => {
    expect(await body('offset=100')).toMatchObject({ reports: [], total: 3, offset: 100, months: ['2026-10', '2026-09'] });
  });

  test('has no reports and no months without any entry, and none for a customer without entries', async () => {
    const empty = await customer('Leer GmbH');

    expect(await body(`customerId=${empty.id}`)).toMatchObject({ reports: [], total: 0, months: [] });
    mockPool = createTestPool();
    expect(await body()).toMatchObject({ reports: [], total: 0, months: [] });
  });

  test('counts a running entry into its month with 0 minutes, like the report page', async () => {
    await entry(beta.project, '2026-11-02 08:00:00', null);

    const { reports } = await body(`customerId=${beta.id}`);

    expect(reports[0]).toMatchObject({ month: 11, minutes: 0 });
    const report = await (await fetch(`${baseUrl}/api/reports/customer/${beta.id}?month=11&year=2026`, { headers: LOGGED_IN })).json();
    expect(report.totalHours).toBe('0.00');
  });

  test('lists only the reports of the month asked for', async () => {
    const { reports } = await body('month=2026-10');

    expect(reports.map((r) => [r.customerName, r.minutes])).toEqual([['Muster GmbH', 60]]);
  });

  // An entry of 40 minutes, next to a global rule of 60 minutes up
  test.each([
    ['30 minutes up', 30, 'up', 60],
    ['30 minutes nearest', 30, 'nearest', 30],
    ['0 minutes (no rounding)', 0, 'up', 40],
  ])('rounds by the rule of the customer, %s, like the report page', async (_, minutes, direction, expected) => {
    await mockPool.query('INSERT INTO settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING');
    await mockPool.query("UPDATE settings SET rounding_minutes = 60, rounding_direction = 'up' WHERE id = 1");
    await mockPool.query('UPDATE customers SET rounding_minutes = $1, rounding_direction = $2 WHERE id = $3', [minutes, direction, beta.id]);
    await mockPool.query('DELETE FROM time_entries WHERE project_id = $1', [beta.project]);
    await entry(beta.project, '2026-09-10 08:00:00', '2026-09-10 08:40:00');

    const { reports } = await body(`customerId=${beta.id}`);
    const report = await (await fetch(`${baseUrl}/api/reports/customer/${beta.id}?month=9&year=2026`, { headers: LOGGED_IN })).json();

    expect(reports[0].minutes).toBe(expected);
    expect((reports[0].minutes / 60).toFixed(2)).toBe(report.totalHours);
  });

  test('uses the same month limits as the report page around the change to winter time', async () => {
    // Berlin goes back to CET on 2026-10-25; 2026-09-30T22:00Z is 2026-10-01 00:00 in Berlin (CEST), 2026-10-31T23:00Z is 2026-11-01 00:00 (CET)
    await entry(beta.project, '2026-09-30 22:00:00', '2026-09-30 22:30:00');
    await entry(beta.project, '2026-10-31 22:59:00', '2026-10-31 23:10:00');
    await entry(beta.project, '2026-10-31 23:00:00', '2026-10-31 23:20:00');
    const tz = 'tz=Europe/Berlin';

    const { reports } = await body(`customerId=${beta.id}&${tz}`);
    const october = reports.find((r) => r.month === 10);
    const report = await (await fetch(`${baseUrl}/api/reports/customer/${beta.id}?month=10&year=2026&${tz}`, { headers: LOGGED_IN })).json();

    expect(october.minutes).toBe(30 + 11);
    expect((october.minutes / 60).toFixed(2)).toBe(report.totalHours);
    expect(reports.find((r) => r.month === 11).minutes).toBe(20);
  });

  test('takes the month of an entry from its start, also when it ends in the next month', async () => {
    await entry(beta.project, '2026-10-31 23:00:00', '2026-11-01 01:00:00');

    const { reports } = await body(`customerId=${beta.id}`);

    expect(reports.find((r) => r.month === 10)).toMatchObject({ minutes: 120 });
    expect(reports.find((r) => r.month === 11)).toBeUndefined();
  });

  test('answers 400 for a month filter sent twice and for a bad paging with a valid filter', async () => {
    expect((await overview('month=2026-09&month=2026-10')).status).toBe(400);
    expect((await overview('month=2026-09&limit=0')).status).toBe(400);
  });

  test('shows the global rounding rule in the hours, like the report page', async () => {
    await mockPool.query('INSERT INTO settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING');
    await mockPool.query("UPDATE settings SET rounding_minutes = 60, rounding_direction = 'up' WHERE id = 1");

    const { reports } = await body();
    const report = await (await fetch(`${baseUrl}/api/reports/customer/${beta.id}?month=9&year=2026`, { headers: LOGGED_IN })).json();

    expect(reports.find((r) => r.customerId === beta.id).minutes).toBe(60);
    expect(report.totalHours).toBe('1.00');
  });
});
