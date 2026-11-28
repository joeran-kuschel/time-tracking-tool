const { createTestPool } = require('./helpers/testDb');

let mockPool;
jest.mock('../src/config/database', () => ({
  query: (...args) => mockPool.query(...args),
  connect: (...args) => mockPool.connect(...args),
}));
jest.mock('../src/models/Session');

const Session = require('../src/models/Session');
const Settings = require('../src/models/Settings');
const { createApp } = require('../src/app');

// The rate history (#13) on the real schema: the project routes, and the report, the invoice, the month billing, the entries of a
// customer and the Dashboard all price an entry with the rate of the month it starts in, in the browser's time zone.
// Website: 80 until October 2026, 95 from November 2026.
const LOGGED_IN = { Cookie: 'session=abc', 'Content-Type': 'application/json' };
let server;
let baseUrl;
let customerId;
let web;
let shop;

const call = (url, method = 'GET', body) => fetch(`${baseUrl}/api/${url}`, { method, headers: LOGGED_IN, ...(body && { body: JSON.stringify(body) }) });
const json = async (url, method, body) => (await call(url, method, body)).json();
const put = (id, body) => call(`projects/${id}`, 'PUT', { name: 'Website', ...body });
const entry = (project, start, end) => mockPool.query('INSERT INTO time_entries (project_id, start_time, end_time) VALUES ($1, $2, $3)', [project, start, end]);
const setUnit = (minutes) => mockPool.query('INSERT INTO settings (id, billable_unit_minutes) VALUES (1, $1) ON CONFLICT (id) DO UPDATE SET billable_unit_minutes = $1', [minutes]);
const report = (month, tz = 'UTC', query = '') => json(`reports/customer/${customerId}?month=${month}&year=2026&tz=${tz}&amounts=1${query}`);
// pg-mem ignores DECIMAL(10, 2) and answers rates as numbers; PostgreSQL answers '95.00'. So the tests compare rates as numbers.
const asNumbers = (history) => history.map((r) => ({ ...r, hourlyRate: Number(r.hourlyRate) }));
const projectOf = (body, id = web) => body.projects.filter((p) => p.projectId === id);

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

  customerId = (await json('customers', 'POST', { name: 'Muster GmbH' })).id;
  web = (await json('projects', 'POST', { customerId, name: 'Website', hourlyRate: 80 })).id;
  shop = (await json('projects', 'POST', { customerId, name: 'Shop', hourlyRate: 50 })).id;
  // The raise applies from November; the rate of October stays
  expect((await put(web, { hourlyRate: 95, validFrom: '2026-11' })).status).toBe(200);
  // October: 2 hours on the 5th. November: 2 hours on the 5th. Shop (no change): 1 hour in each month
  await entry(web, '2026-10-05 08:00:00', '2026-10-05 10:00:00');
  await entry(web, '2026-11-05 08:00:00', '2026-11-05 10:00:00');
  await entry(shop, '2026-10-06 08:00:00', '2026-10-06 09:00:00');
  await entry(shop, '2026-11-06 08:00:00', '2026-11-06 09:00:00');
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('PUT /api/projects/:id with validFrom', () => {
  test('keeps the old rate in the history and answers the rate valid today', async () => {
    const history = await json(`projects/${web}/rates`);

    expect(asNumbers(history)).toEqual([{ validFrom: '2026-11-01', hourlyRate: 95 }, { validFrom: '1970-01-01', hourlyRate: 80 }]);
    expect(Number((await json(`projects/${web}`)).hourly_rate)).toBe(95);
  });

  test('a rename adds nothing to the history', async () => {
    const res = await put(web, { name: 'Neue Website', hourlyRate: 95, validFrom: '2026-11' });

    expect((await res.json()).name).toBe('Neue Website');
    expect(await json(`projects/${web}/rates`)).toHaveLength(2);
  });

  test('a rename without a rate keeps all rates', async () => {
    await call(`projects/${web}`, 'PUT', { name: 'Neu' });

    expect(await json(`projects/${web}/rates`)).toHaveLength(2);
  });

  test('without validFrom a changed rate starts in the current month', async () => {
    await call(`projects/${shop}`, 'PUT', { name: 'Shop', hourlyRate: 60 });

    const [latest] = await json(`projects/${shop}/rates`);
    expect(latest.validFrom).toBe(`${new Date().toISOString().slice(0, 7)}-01`);
    expect(Number(latest.hourlyRate)).toBe(60);
  });

  test.each([['2026-11-15'], ['2026-13'], ['1969-12'], [20261], ['']])('answers 400 for validFrom %j and changes nothing', async (validFrom) => {
    const res = await put(web, { hourlyRate: 200, validFrom });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'validFrom must be a month as YYYY-MM' });
    expect(await json(`projects/${web}/rates`)).toHaveLength(2);
  });

  test('a second change for the same month replaces the first', async () => {
    await put(web, { hourlyRate: 100, validFrom: '2026-11' });

    expect(asNumbers(await json(`projects/${web}/rates`))).toEqual([{ validFrom: '2026-11-01', hourlyRate: 100 }, { validFrom: '1970-01-01', hourlyRate: 80 }]);
  });

  test('a rate for a future month is in the history but not the rate of today', async () => {
    await put(shop, { hourlyRate: 70, validFrom: '2099-01' });

    expect(Number((await json(`projects/${shop}`)).hourly_rate)).toBe(50);
    expect(asNumbers(await json(`projects/${shop}/rates`))[0]).toEqual({ validFrom: '2099-01-01', hourlyRate: 70 });
  });

  test('answers 404 for a project that does not exist', async () => {
    expect((await put(9999, { hourlyRate: 95, validFrom: '2026-11' })).status).toBe(404);
    expect(await mockPool.query('SELECT 1 FROM project_rates WHERE project_id = 9999').then((r) => r.rows)).toEqual([]);
  });
});

describe('GET /api/projects/:id/rates', () => {
  test('answers the history newest first, with several changes', async () => {
    await put(web, { hourlyRate: 90, validFrom: '2026-03' });
    await put(web, { hourlyRate: 100, validFrom: '2027-02' });

    expect((await json(`projects/${web}/rates`)).map((r) => r.validFrom)).toEqual(['2027-02-01', '2026-11-01', '2026-03-01', '1970-01-01']);
  });

  test('a project without a change has its first rate only', async () => {
    expect(asNumbers(await json(`projects/${shop}/rates`))).toEqual([{ validFrom: '1970-01-01', hourlyRate: 50 }]);
  });

  test.each([['9999'], ['abc'], ['0x1'], ['-1'], ['99999999999']])('answers 404 for the id %s', async (id) => {
    const res = await call(`projects/${id}/rates`);

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Project not found' });
  });

  test('is not read as a project id', async () => {
    expect((await call(`projects/${web}/rates`)).headers.get('content-type')).toMatch(/json/);
  });

  test('needs a login', async () => {
    expect((await fetch(`${baseUrl}/api/projects/${web}/rates`)).status).toBe(401);
  });

  test('answers 500 when the database fails', async () => {
    mockPool = { query: () => Promise.reject(new Error('down')) };

    expect((await call(`projects/${web}/rates`)).status).toBe(500);
  });

  test('the history is gone with the project', async () => {
    await call(`projects/${web}`, 'DELETE');

    expect((await call(`projects/${web}/rates`)).status).toBe(404);
    expect((await mockPool.query('SELECT 1 FROM project_rates WHERE project_id = $1', [web])).rows).toEqual([]);
  });
});

describe('the report across a rate change', () => {
  test('October keeps the old rate after the raise from November', async () => {
    const october = await report(10);

    expect(projectOf(october)).toEqual([expect.objectContaining({ hours: '2.00', hourlyRate: '80.00', amount: '160.00' })]);
    expect(october.totalAmount).toBe('210.00');
  });

  test('November is priced with the new rate and a project without a change is the same in both months', async () => {
    const november = await report(11);

    expect(projectOf(november)).toEqual([expect.objectContaining({ hours: '2.00', hourlyRate: '95.00', amount: '190.00' })]);
    expect(projectOf(november, shop)).toEqual([expect.objectContaining({ hourlyRate: '50.00', amount: '50.00' })]);
    expect(november.totalAmount).toBe('240.00');
  });

  test('every report has one line for each project, so hours x rate equals the amount', async () => {
    for (const month of [10, 11]) {
      const body = await report(month);
      expect(body.projects).toHaveLength(2);
      for (const p of body.projects) expect(Math.round(Number(p.hours) * Number(p.hourlyRate) * 100)).toBe(Math.round(Number(p.amount) * 100));
    }
  });

  test('the month follows the time zone: 23:30 UTC on 31 October is October in UTC but November in Europe/Berlin, with the new rate', async () => {
    await entry(web, '2026-10-31 23:00:00', '2026-10-31 23:30:00');

    const utc = { october: await report(10, 'UTC'), november: await report(11, 'UTC') };
    const berlin = { october: await report(10, 'Europe/Berlin'), november: await report(11, 'Europe/Berlin') };

    expect(projectOf(utc.october)[0]).toMatchObject({ hours: '2.50', amount: '200.00' });
    expect(projectOf(utc.november)[0]).toMatchObject({ hours: '2.00', amount: '190.00' });
    expect(projectOf(berlin.october)[0]).toMatchObject({ hours: '2.00', amount: '160.00' });
    expect(projectOf(berlin.november)[0]).toMatchObject({ hours: '2.50', amount: '237.50' });
  });

  test('the same holds in Los Angeles, where the end of the month comes later', async () => {
    // 05:00 UTC on 1 November is 22:00 on 31 October in Los Angeles: October, the old rate
    await entry(web, '2026-11-01 05:00:00', '2026-11-01 06:00:00');

    expect(projectOf(await report(10, 'America/Los_Angeles'))[0]).toMatchObject({ hours: '3.00', amount: '240.00' });
    expect(projectOf(await report(11, 'America/Los_Angeles'))[0]).toMatchObject({ hours: '2.00', amount: '190.00' });
    expect(projectOf(await report(11, 'UTC'))[0]).toMatchObject({ hours: '3.00', amount: '285.00' });
  });

  test('with a billable unit the hours are rounded up per month and priced with the rate of that month', async () => {
    await setUnit(60);
    await entry(web, '2026-10-20 08:00:00', '2026-10-20 08:30:00');
    await entry(web, '2026-11-20 08:00:00', '2026-11-20 08:20:00');

    // October: 150 minutes -> 3 h x 80; November: 140 minutes -> 3 h x 95
    expect(projectOf(await report(10))[0]).toMatchObject({ hours: '3.00', amount: '240.00', adjustmentHours: '0.50', adjustmentAmount: '40.00' });
    expect(projectOf(await report(11))[0]).toMatchObject({ hours: '3.00', amount: '285.00', adjustmentHours: '0.67', adjustmentAmount: '63.33' });
  });

  test('with a rounding rule of the entries the rounded hours are priced with the rate of their month', async () => {
    await mockPool.query("INSERT INTO settings (id, rounding_minutes, rounding_direction) VALUES (1, 30, 'up')");
    await entry(web, '2026-11-20 08:00:00', '2026-11-20 08:20:00');

    // 20 minutes -> 30 minutes at 95
    expect(projectOf(await report(11))[0]).toMatchObject({ hours: '2.50', amount: '237.50' });
    expect(projectOf(await report(10))[0]).toMatchObject({ hours: '2.00', amount: '160.00' });
  });

  test('the CSV rows of November carry the new rate', async () => {
    const response = await call(`reports/customer/${customerId}/csv?month=11&year=2026&tz=UTC&lang=en&amounts=1`);
    const text = Buffer.from(await response.arrayBuffer()).toString('utf8');

    expect(text).toContain('95');
    expect(text).not.toContain('80.00');
  });

  test('the PDF of a month across the change is made', async () => {
    const response = await call(`reports/customer/${customerId}/pdf?month=11&year=2026&tz=UTC`);

    expect(response.status).toBe(200);
    expect(Buffer.from(await response.arrayBuffer()).subarray(0, 5).toString()).toBe('%PDF-');
  });
});

describe('the invoice across a rate change', () => {
  const DETAILS = { senderName: 'Jana Beispiel', senderAddress: 'Weg 5', senderTaxId: '12/345' };
  const request = (extra = {}) => ({ customerId, from: '2026-10-01', to: '2026-11-30', tz: 'UTC', invoiceDate: '2026-12-01', ...extra });
  const preview = (extra) => json('invoices/preview', 'POST', request(extra));
  const lineCents = (line) => Math.round(Number(line.amount) * 100);

  beforeEach(async () => {
    await Settings.update(DETAILS);
    await mockPool.query("UPDATE customers SET address = 'Musterweg 1' WHERE id = $1", [customerId]);
  });

  test('a period over the change has two lines for the project, one for each rate, and one for the project without a change', async () => {
    const body = await preview();
    const lines = body.lines.filter((line) => line.projectId === web);

    expect(lines.map((line) => [line.hourlyRate, line.hours, line.amount])).toEqual([['80.00', '2.00', '160.00'], ['95.00', '2.00', '190.00']]);
    expect(body.lines.filter((line) => line.projectId === shop)).toEqual([expect.objectContaining({ hours: '2.00', hourlyRate: '50.00', amount: '100.00' })]);
  });

  test('the lines are sorted by project name and, within a project, by rate', async () => {
    const body = await preview();

    expect(body.lines.map((line) => [line.name, line.hourlyRate])).toEqual([['Shop', '50.00'], ['Website', '80.00'], ['Website', '95.00']]);
  });

  test('each line is its hours x its rate and the net is the sum of the lines', async () => {
    const body = await preview();

    for (const line of body.lines) expect(Math.round(Number(line.hours) * Number(line.hourlyRate) * 100)).toBe(lineCents(line));
    expect(body.lines.reduce((sum, line) => sum + lineCents(line), 0)).toBe(Math.round(Number(body.net) * 100));
    expect(body.net).toBe('450.00');
  });

  test('the invoice equals the two monthly reports together', async () => {
    const body = await preview();

    const reports = [await report(10), await report(11)];

    expect(Number(body.net)).toBe(reports.reduce((sum, r) => sum + Number(r.totalAmount), 0));
  });

  test('a period inside one rate has a single line for the project', async () => {
    const body = await preview({ from: '2026-11-01', to: '2026-11-30' });

    expect(body.lines.filter((line) => line.projectId === web)).toEqual([expect.objectContaining({ hourlyRate: '95.00', amount: '190.00' })]);
  });

  test('with a billable unit the hours of each rate are rounded up on their own, month by month', async () => {
    await setUnit(60);
    await entry(web, '2026-10-20 08:00:00', '2026-10-20 08:30:00');
    await entry(web, '2026-11-20 08:00:00', '2026-11-20 08:20:00');

    const body = await preview();
    const lines = body.lines.filter((line) => line.projectId === web);

    expect(body.billableUnit).toBe(60);
    expect(lines.map((line) => [line.hourlyRate, line.hours, line.amount])).toEqual([['80.00', '3.00', '240.00'], ['95.00', '3.00', '285.00']]);
    expect(Number(body.net)).toBe(240 + 285 + 100);
  });

  test('a period that starts in the middle of the change month follows the time zone', async () => {
    await entry(web, '2026-10-31 23:00:00', '2026-10-31 23:30:00');

    const utc = await preview({ from: '2026-11-01', to: '2026-11-30', tz: 'UTC' });
    const berlin = await preview({ from: '2026-11-01', to: '2026-11-30', tz: 'Europe/Berlin' });

    expect(utc.lines.find((line) => line.projectId === web)).toMatchObject({ hours: '2.00', hourlyRate: '95.00' });
    expect(berlin.lines.find((line) => line.projectId === web)).toMatchObject({ hours: '2.50', hourlyRate: '95.00', amount: '237.50' });
  });

  test('a stored invoice keeps both lines, later rate changes do not touch it', async () => {
    const response = await call('invoices', 'POST', request());
    expect(response.status).toBe(201);
    const made = await response.json();

    await put(web, { hourlyRate: 500, validFrom: '2026-10' });

    const stored = (await mockPool.query('SELECT description, minutes, rate_cents, amount_cents FROM invoice_lines WHERE invoice_id = $1 ORDER BY position', [made.id])).rows;
    expect(stored).toEqual([
      { description: 'Shop', minutes: 120, rate_cents: 5000, amount_cents: 10000 },
      { description: 'Website', minutes: 120, rate_cents: 8000, amount_cents: 16000 },
      { description: 'Website', minutes: 120, rate_cents: 9500, amount_cents: 19000 },
    ]);
    expect(Number(made.net)).toBe(450);
    expect((await call(`invoices/${made.id}/pdf`)).status).toBe(200);
  });
});

describe('the month billing, the entries of a customer and the Dashboard', () => {
  const dashboard = (tz = 'UTC') => json(`dashboard?from=2026-09-28T00:00:00.000Z&to=2026-12-02T00:00:00.000Z&month=11&year=2026&tz=${tz}`);
  const rates = (entries, project = web) => entries.filter((e) => e.project_id === project).map((e) => [e.start_time.slice(0, 10), Number(e.hourly_rate)]).sort();

  test('the entries of a customer carry the rate of their month', async () => {
    const entries = await json(`time-entries/customer/${customerId}?tz=UTC`);

    expect(rates(entries)).toEqual([['2026-10-05', 80], ['2026-11-05', 95]]);
    expect(rates(entries, shop)).toEqual([['2026-10-06', 50], ['2026-11-06', 50]]);
  });

  test('the entries of a customer follow the time zone of the request, and UTC without one', async () => {
    await entry(web, '2026-10-31 23:30:00', '2026-10-31 23:45:00');

    expect(rates(await json(`time-entries/customer/${customerId}?tz=Europe/Berlin`))).toContainEqual(['2026-10-31', 95]);
    expect(rates(await json(`time-entries/customer/${customerId}?tz=UTC`))).toContainEqual(['2026-10-31', 80]);
    expect(rates(await json(`time-entries/customer/${customerId}`))).toContainEqual(['2026-10-31', 80]);
    expect(rates(await json(`time-entries/customer/${customerId}?tz=Not/AZone`))).toContainEqual(['2026-10-31', 80]);
  });

  test('the month billing adds the unit adjustment with the rate of the month', async () => {
    await setUnit(60);
    await entry(web, '2026-10-20 08:00:00', '2026-10-20 08:30:00');
    await entry(web, '2026-11-20 08:00:00', '2026-11-20 08:20:00');

    const october = await json(`time-entries/customer/${customerId}/billing?month=10&year=2026&tz=UTC`);
    const november = await json(`time-entries/customer/${customerId}/billing?month=11&year=2026&tz=UTC`);

    // October: 150 -> 180 minutes (+30, 40.00 at 80); November: 140 -> 180 minutes (+40, 63.33 at 95)
    expect(october.adjustments.find((a) => a.projectId === web)).toMatchObject({ minutes: 30, amount: '40.00' });
    expect(november.adjustments.find((a) => a.projectId === web)).toMatchObject({ minutes: 40, amount: '63.33' });
  });

  test('the month billing follows the time zone for the rate', async () => {
    await setUnit(60);
    await entry(web, '2026-10-31 23:00:00', '2026-10-31 23:30:00');

    const berlin = await json(`time-entries/customer/${customerId}/billing?month=11&year=2026&tz=Europe/Berlin`);

    // November in Berlin: 2.5 hours at 95 -> 180 minutes, +30 minutes = 47.50
    expect(berlin.adjustments.find((a) => a.projectId === web)).toMatchObject({ minutes: 30, amount: '47.50' });
  });

  test('the Dashboard entries of both months carry their own rate', async () => {
    const body = await dashboard();

    expect(rates(body.entries)).toEqual([['2026-10-05', 80], ['2026-11-05', 95]]);
    expect(Number(body.projects.find((p) => p.id === web).hourly_rate)).toBe(95);
  });

  test('the Dashboard follows the time zone of the request for the rate', async () => {
    await entry(web, '2026-10-31 23:30:00', '2026-10-31 23:45:00');

    expect(rates((await dashboard('Europe/Berlin')).entries)).toContainEqual(['2026-10-31', 95]);
    expect(rates((await dashboard('UTC')).entries)).toContainEqual(['2026-10-31', 80]);
  });

  test('the amounts of the Dashboard entries add up to the report of November', async () => {
    await mockPool.query("INSERT INTO settings (id, rounding_minutes, rounding_direction) VALUES (1, 30, 'up')");
    await entry(web, '2026-11-20 08:00:00', '2026-11-20 08:20:00');

    const body = await dashboard();
    const cents = body.entries
      .filter((e) => e.customer_id === customerId && e.start_time.startsWith('2026-11'))
      .reduce((sum, e) => sum + Math.round(Number(e.billed_amount) * 100), 0);

    expect(cents).toBe(Math.round(Number((await report(11)).totalAmount) * 100));
  });
});
