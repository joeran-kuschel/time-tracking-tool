const { createTestPool } = require('./helpers/testDb');

let mockPool;
jest.mock('../src/config/database', () => ({
  query: (...args) => mockPool.query(...args),
  connect: (...args) => mockPool.connect(...args),
}));
jest.mock('../src/models/Session');

const Session = require('../src/models/Session');
const { createApp } = require('../src/app');

// PUT /api/projects/:id names the reports that are already sent and that a changed rate reaches (#13), on the real schema.
// Website: 80, entries on the 5th of September, October and November 2026. Reports of September and October are sent.
const LOGGED_IN = { Cookie: 'session=abc', 'Content-Type': 'application/json' };
let server;
let baseUrl;
let customerId;
let web;

const call = (url, method = 'GET', body) => fetch(`${baseUrl}/api/${url}`, { method, headers: LOGGED_IN, ...(body && { body: JSON.stringify(body) }) });
const json = async (url, method, body) => (await call(url, method, body)).json();
const put = async (id, body) => {
  const res = await call(`projects/${id}`, 'PUT', { name: 'Website', ...body });
  return { status: res.status, body: await res.json() };
};
const entry = (project, start, end) => mockPool.query('INSERT INTO time_entries (project_id, start_time, end_time) VALUES ($1, $2, $3)', [project, start, end]);
const setStatus = (customer, year, month, status) =>
  mockPool.query('INSERT INTO report_status (customer_id, year, month, status) VALUES ($1, $2, $3, $4)', [customer, year, month, status]);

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
  await entry(web, '2026-09-05 08:00:00', '2026-09-05 10:00:00');
  await entry(web, '2026-10-05 08:00:00', '2026-10-05 10:00:00');
  await entry(web, '2026-11-05 08:00:00', '2026-11-05 10:00:00');
  await setStatus(customerId, 2026, 9, 'sent');
  await setStatus(customerId, 2026, 10, 'sent');
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('PUT /api/projects/:id: sentReports', () => {
  test('a rate raised from an earlier month lists the sent months it reaches, oldest first', async () => {
    const { status, body } = await put(web, { hourlyRate: 95, validFrom: '2026-09' });

    expect(status).toBe(200);
    expect(body).toEqual(expect.objectContaining({ id: web, name: 'Website', sentReports: [{ year: 2026, month: 9 }, { year: 2026, month: 10 }] }));
  });

  test('a rate from October lists October, not the sent September', async () => {
    const { body } = await put(web, { hourlyRate: 95, validFrom: '2026-10' });

    expect(body.sentReports).toEqual([{ year: 2026, month: 10 }]);
  });

  test('a rate from a month after the last sent report lists none', async () => {
    const { body } = await put(web, { hourlyRate: 95, validFrom: '2026-11' });

    expect(body).not.toHaveProperty('sentReports');
  });

  test('a later existing rate limits the range', async () => {
    await put(web, { hourlyRate: 120, validFrom: '2026-10' });

    const { body } = await put(web, { hourlyRate: 95, validFrom: '2026-09' });

    expect(body.sentReports).toEqual([{ year: 2026, month: 9 }]);
  });

  test('the same rate again lists none, and a rate that equals the one in force from the month neither', async () => {
    const same = await put(web, { hourlyRate: 80, validFrom: '2026-09' });
    expect(same.body).not.toHaveProperty('sentReports');

    await put(web, { hourlyRate: 95, validFrom: '2026-11' });
    const again = await put(web, { hourlyRate: 95, validFrom: '2026-12' });
    expect(again.body).not.toHaveProperty('sentReports');
  });

  test('a rename without a rate lists none', async () => {
    const { status, body } = await put(web, { name: 'Neue Website', validFrom: '2026-09' });

    expect(status).toBe(200);
    expect(body.name).toBe('Neue Website');
    expect(body).not.toHaveProperty('sentReports');
  });

  test('a rename with the unchanged rate lists none', async () => {
    const { body } = await put(web, { name: 'Neue Website', hourlyRate: 80, validFrom: '2026-09' });

    expect(body).not.toHaveProperty('sentReports');
  });

  test.each([['draft'], ['ready']])('a report that is %s is not listed', async (status) => {
    await mockPool.query('UPDATE report_status SET status = $1 WHERE month = 10', [status]);

    const { body } = await put(web, { hourlyRate: 95, validFrom: '2026-09' });

    expect(body.sentReports).toEqual([{ year: 2026, month: 9 }]);
  });

  test('a month without a report_status row (a draft) is not listed', async () => {
    await mockPool.query('DELETE FROM report_status');

    const { body } = await put(web, { hourlyRate: 95, validFrom: '2026-09' });

    expect(body).not.toHaveProperty('sentReports');
  });

  test('a sent month without entries of this project is not listed', async () => {
    const other = (await json('projects', 'POST', { customerId, name: 'Shop', hourlyRate: 50 })).id;
    await entry(other, '2026-12-06 08:00:00', '2026-12-06 09:00:00');
    await setStatus(customerId, 2026, 12, 'sent');

    const { body } = await put(web, { hourlyRate: 95, validFrom: '2026-09' });

    expect(body.sentReports).toEqual([{ year: 2026, month: 9 }, { year: 2026, month: 10 }]);
  });

  test('sent reports of another customer are not listed, even with entries of a project with the same name', async () => {
    const otherCustomer = (await json('customers', 'POST', { name: 'Andere AG' })).id;
    const theirs = (await json('projects', 'POST', { customerId: otherCustomer, name: 'Website', hourlyRate: 80 })).id;
    await entry(theirs, '2026-11-05 08:00:00', '2026-11-05 09:00:00');
    await setStatus(otherCustomer, 2026, 11, 'sent');

    const { body } = await put(web, { hourlyRate: 95, validFrom: '2026-09' });
    const theirsChanged = await put(theirs, { hourlyRate: 95, validFrom: '2026-09' });

    expect(body.sentReports).toEqual([{ year: 2026, month: 9 }, { year: 2026, month: 10 }]);
    expect(theirsChanged.body.sentReports).toEqual([{ year: 2026, month: 11 }]);
  });

  test('the time zone moves an entry into the next month', async () => {
    // 23:30 UTC on 30 November is already 1 December in Berlin
    await entry(web, '2026-11-30 23:30:00', '2026-11-30 23:50:00');
    await setStatus(customerId, 2026, 12, 'sent');

    const utc = await put(web, { hourlyRate: 95, validFrom: '2026-12', tz: 'UTC' });
    const berlin = await put(web, { hourlyRate: 100, validFrom: '2026-12', tz: 'Europe/Berlin' });

    expect(utc.body).not.toHaveProperty('sentReports');
    expect(berlin.body.sentReports).toEqual([{ year: 2026, month: 12 }]);
  });

  test('an entry of the month before validFrom that is already in it in the time zone is found', async () => {
    // 22:30 UTC on 31 October is 1 November, 23:30 in Berlin: the day-earlier lookup must reach it
    await mockPool.query('DELETE FROM time_entries');
    await entry(web, '2026-10-31 23:30:00', '2026-10-31 23:50:00');
    await setStatus(customerId, 2026, 11, 'sent');

    const { body } = await put(web, { hourlyRate: 95, validFrom: '2026-11', tz: 'Europe/Berlin' });

    expect(body.sentReports).toEqual([{ year: 2026, month: 11 }]);
  });

  test.each([['Mars/Base'], [''], [42], [null]])('an unknown time zone (%j) falls back to UTC', async (tz) => {
    await entry(web, '2026-11-30 23:30:00', '2026-11-30 23:50:00');
    await setStatus(customerId, 2026, 12, 'sent');

    const { status, body } = await put(web, { hourlyRate: 95, validFrom: '2026-12', tz });

    expect(status).toBe(200);
    expect(body).not.toHaveProperty('sentReports');
  });

  test('without tz it counts months in UTC', async () => {
    const { body } = await put(web, { hourlyRate: 95, validFrom: '2026-09' });

    expect(body.sentReports).toEqual([{ year: 2026, month: 9 }, { year: 2026, month: 10 }]);
  });

  test('a project without entries lists none', async () => {
    const empty = (await json('projects', 'POST', { customerId, name: 'Leer', hourlyRate: 50 })).id;

    const { body } = await put(empty, { name: 'Leer', hourlyRate: 60, validFrom: '2026-09' });

    expect(body).not.toHaveProperty('sentReports');
  });

  test('the rate is saved whether or not reports are listed', async () => {
    await put(web, { hourlyRate: 95, validFrom: '2026-09' });

    const history = await json(`projects/${web}/rates`);
    expect(history.map((r) => [r.validFrom, Number(r.hourlyRate)])).toEqual([['2026-09-01', 95], ['1970-01-01', 80]]);
  });

  test('still answers 404 for a project that does not exist', async () => {
    const { status } = await put(9999, { hourlyRate: 95, validFrom: '2026-09' });

    expect(status).toBe(404);
  });

  test.each([[{ validFrom: '2026-13' }], [{ validFrom: '2026-09-01' }], [{ hourlyRate: -1 }], [{ name: '' }]])('still answers 400 for %j', async (body) => {
    const res = await put(web, { hourlyRate: 95, validFrom: '2026-09', ...body });

    expect(res.status).toBe(400);
    expect(await json(`projects/${web}/rates`)).toHaveLength(1);
  });
});
