const { createTestPool } = require('./helpers/testDb');

let mockPool;
jest.mock('../src/config/database', () => ({
  query: (...args) => mockPool.query(...args),
}));
jest.mock('../src/models/Session');

const Session = require('../src/models/Session');
const { createApp } = require('../src/app');

const LOGGED_IN = { Cookie: 'session=abc' };
let server;
let baseUrl;

const call = (path, options = {}) => fetch(`${baseUrl}/api${path}`, { headers: { ...LOGGED_IN, 'Content-Type': 'application/json' }, ...options });
const send = (method, path, body) => call(path, { method, body: JSON.stringify(body) });
const text = async (path) => Buffer.from(await (await call(path)).arrayBuffer()).toString('utf8');

beforeAll((done) => {
  server = createApp({ corsOrigins: [] }).listen(0, () => {
    baseUrl = `http://127.0.0.1:${server.address().port}`;
    done();
  });
});

afterAll((done) => {
  server.close(done);
});

let customer;
let project;

// One billable hour (80 EUR) and one non-billable hour in September 2026
beforeEach(async () => {
  mockPool = createTestPool();
  Session.findUser.mockResolvedValue({ id: 1, email: 'me@example.com' });
  jest.spyOn(console, 'error').mockImplementation(() => {});
  customer = (await mockPool.query("INSERT INTO customers (name) VALUES ('Muster GmbH') RETURNING id")).rows[0].id;
  project = (await mockPool.query('INSERT INTO projects (customer_id, name, hourly_rate) VALUES ($1, $2, 80) RETURNING id', [customer, 'Website'])).rows[0].id;
  await mockPool.query(
    `INSERT INTO time_entries (project_id, start_time, end_time, description, billable) VALUES
      ($1, '2026-09-21 08:00:00', '2026-09-21 09:00:00', 'berechnet', TRUE),
      ($1, '2026-09-22 08:00:00', '2026-09-22 09:00:00', 'intern', FALSE)`,
    [project]
  );
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('the billable flag of an entry', () => {
  test('a new entry is billable by default, and can be created as not billable', async () => {
    const plain = await (await send('POST', '/time-entries', { projectId: project, startTime: '2026-09-23T08:00:00Z', endTime: '2026-09-23T09:00:00Z' })).json();
    const internal = await (await send('POST', '/time-entries', { projectId: project, startTime: '2026-09-24T08:00:00Z', endTime: '2026-09-24T09:00:00Z', billable: false })).json();

    expect([plain.billable, internal.billable]).toEqual([true, false]);
  });

  test('existing entries stay billable when the column is added: the default is true', async () => {
    const { rows } = await mockPool.query("SELECT billable FROM time_entries WHERE description = 'berechnet'");

    expect(rows[0].billable).toBe(true);
    await mockPool.query("INSERT INTO time_entries (project_id, start_time, end_time) VALUES ($1, '2026-09-25 08:00:00', '2026-09-25 09:00:00')", [project]);
    expect((await mockPool.query('SELECT billable FROM time_entries ORDER BY id DESC LIMIT 1')).rows[0].billable).toBe(true);
  });

  test('is changed by an edit, kept by an edit that does not name it, and set when a timer is stopped', async () => {
    const { id } = await (await send('POST', '/time-entries', { projectId: project, startTime: '2026-09-23T08:00:00Z' })).json();

    const stopped = await (await send('PATCH', `/time-entries/${id}`, { endTime: '2026-09-23T09:00:00Z', billable: false })).json();
    expect(stopped.billable).toBe(false);
    const renamed = await (await send('PATCH', `/time-entries/${id}`, { endTime: '2026-09-23T09:30:00Z', description: 'neu' })).json();
    expect(renamed.billable).toBe(false);
    const back = await (await send('PATCH', `/time-entries/${id}`, { endTime: '2026-09-23T09:30:00Z', billable: true })).json();
    expect(back.billable).toBe(true);
  });

  test('a resumed entry keeps its flag', async () => {
    const { id } = await (await send('POST', '/time-entries', { projectId: project, startTime: '2026-09-23T08:00:00Z', endTime: '2026-09-23T09:00:00Z', billable: false })).json();

    const resumed = await (await send('POST', `/time-entries/${id}/resume`)).json();

    expect(resumed.billable).toBe(false);
  });

  test.each([['yes'], [1], [0], ['false'], [null], [[]]])('answers 400 for billable %j', async (billable) => {
    const create = await send('POST', '/time-entries', { projectId: project, startTime: '2026-09-23T08:00:00Z', endTime: '2026-09-23T09:00:00Z', billable });
    const update = await send('PATCH', '/time-entries/1', { endTime: '2026-09-21T09:30:00Z', billable });

    expect(create.status).toBe(400);
    expect(update.status).toBe(400);
    expect(await create.json()).toEqual({ error: 'billable must be true or false' });
  });
});

describe('the billable filter of the entry search', () => {
  const found = async (query) => (await (await call(`/time-entries/search?from=2026-09-01&to=2026-09-30&${query}`)).json());

  test('finds all, only the billable or only the not billable entries', async () => {
    expect((await found('')).entries).toHaveLength(2);
    expect((await found('billable=1')).entries.map((e) => e.description)).toEqual(['berechnet']);
    expect((await found('billable=0')).entries.map((e) => e.description)).toEqual(['intern']);
  });

  test('the total counts the matches of the filter, and an empty value means all', async () => {
    expect((await found('billable=0')).total).toBe(1);
    expect((await found('billable=')).total).toBe(2);
  });

  test('works together with the other filters', async () => {
    expect((await found('billable=0&q=berechnet')).entries).toEqual([]);
    expect((await found('billable=0&q=intern')).entries).toHaveLength(1);
  });

  test.each(['2', 'true', 'yes', '01'])('answers 400 for billable=%s', async (value) => {
    const response = await call(`/time-entries/search?billable=${value}`);

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'billable must be 1 or 0' });
  });
});

describe('time that is not billed', () => {
  test('stays in the list of the customer, with 0 billed hours and amount, while a billable one counts as before', async () => {
    const entries = await (await call(`/time-entries/customer/${customer}`)).json();

    const internal = entries.find((e) => e.description === 'intern');
    const billed = entries.find((e) => e.description === 'berechnet');
    expect([internal.billable, internal.billed_hours, internal.billed_amount]).toEqual([false, '0.00', '0.00']);
    // Without a rounding rule a billable entry has no billed figures: it counts as its exact time
    expect([billed.billable, billed.billed_hours, billed.billed_amount]).toEqual([true, null, null]);
  });

  test('is left out of the report, its total hours and amounts', async () => {
    const report = await (await call(`/reports/customer/${customer}?month=9&year=2026&amounts=1`)).json();

    expect(report.entries.map((e) => e.description)).toEqual(['berechnet']);
    expect(report.totalHours).toBe('1.00');
    expect(report.totalAmount).toBe('80.00');
  });

  test('is left out of the CSV of the customer and of all customers', async () => {
    const customerFile = await text(`/reports/customer/${customer}/csv?month=9&year=2026&lang=en`);
    const allFile = await text('/reports/csv?month=9&year=2026&lang=en');

    for (const file of [customerFile, allFile]) {
      expect(file).toContain('berechnet');
      expect(file).not.toContain('intern');
    }
  });

  test('is left out of the PDF: a month with only such entries has no report', async () => {
    await mockPool.query("UPDATE time_entries SET billable = FALSE WHERE description = 'berechnet'");

    const pdf = await call(`/reports/customer/${customer}/pdf?month=9&year=2026`);
    const csv = await call(`/reports/customer/${customer}/csv?month=9&year=2026`);
    const all = await call('/reports/csv?month=9&year=2026');

    expect([pdf.status, csv.status, all.status]).toEqual([404, 404, 404]);
    expect((await csv.json()).error).toBe('No time entries found for the specified month');
  });

  test('does not make a report in the list of reports', async () => {
    const both = await (await call('/reports/overview')).json();
    await mockPool.query("UPDATE time_entries SET billable = FALSE WHERE description = 'berechnet'");
    const none = await (await call('/reports/overview')).json();

    expect(both.reports).toMatchObject([{ customerId: customer, month: 9, minutes: 60 }]);
    expect(none.reports).toEqual([]);
  });

  test('counts 0 in the billing figures of the month and in the dashboard', async () => {
    const billing = await (await call(`/time-entries/customer/${customer}/billing?month=9&year=2026`)).json();
    const dashboard = await (await call('/dashboard?from=2026-09-01T00:00:00.000Z&to=2026-10-01T00:00:00.000Z&month=9&year=2026')).json();

    expect(billing.adjustments).toEqual([]);
    const internal = dashboard.entries.find((e) => e.description === 'intern');
    expect([internal.billed_hours, internal.billed_amount]).toEqual(['0.00', '0.00']);
  });

  test('does not count toward the budget of a project', async () => {
    await mockPool.query('UPDATE projects SET budget_hours = 10 WHERE id = $1', [project]);

    const [use] = await (await call(`/projects/customer/${customer}/budgets`)).json();

    expect(use).toMatchObject({ usedMinutes: 60, usedAmount: '80.00' });
  });

  test('is still found by the search and counted in its tracked hours', async () => {
    const result = await (await call('/time-entries/search?from=2026-09-01&to=2026-09-30')).json();

    expect(result.hours).toBe(2);
  });
});

describe('time that is not billed, in the less obvious places', () => {
  // The not billable hour of the setup becomes 20 minutes, so that counting it would change what a unit rounds up
  const shortenInternal = () => mockPool.query("UPDATE time_entries SET end_time = '2026-09-22 08:20:00' WHERE description = 'intern'");
  const setUnit = (minutes) => mockPool.query('INSERT INTO settings (id, billable_unit_minutes) VALUES (1, $1) ON CONFLICT (id) DO UPDATE SET billable_unit_minutes = $1', [minutes]);
  const setRounding = (minutes) => mockPool.query('INSERT INTO settings (id, rounding_minutes, rounding_direction) VALUES (1, $1, $2) ON CONFLICT (id) DO UPDATE SET rounding_minutes = $1, rounding_direction = $2', [minutes, 'up']);

  test('does not make a billable unit round up: the month summary has no adjustment for it', async () => {
    await shortenInternal();
    await setUnit(60);

    const billing = await (await call(`/time-entries/customer/${customer}/billing?month=9&year=2026&tz=UTC`)).json();

    expect(billing.adjustments).toEqual([]);
  });

  test('does not make a billable unit round up in the dashboard', async () => {
    await shortenInternal();
    await setUnit(60);

    const dashboard = await (await call('/dashboard?from=2026-09-01T00:00:00.000Z&to=2026-10-01T00:00:00.000Z&month=9&year=2026&tz=UTC')).json();

    expect(dashboard.adjustments).toEqual([]);
  });

  test('does not add to the minutes of a report in the list of reports with a unit', async () => {
    await shortenInternal();
    await setUnit(60);

    const { reports } = await (await call('/reports/overview?tz=UTC')).json();

    expect(reports).toMatchObject([{ month: 9, minutes: 60 }]);
  });

  test('has 0 billed hours with a rounding rule too, also while it runs, and the rule still rounds the others', async () => {
    await setRounding(60);
    await mockPool.query("UPDATE time_entries SET end_time = '2026-09-21 08:20:00' WHERE description = 'berechnet'");
    await mockPool.query("INSERT INTO time_entries (project_id, start_time, description, billable) VALUES ($1, '2026-09-23 08:00:00', 'laeuft', FALSE)", [project]);

    const entries = await (await call(`/time-entries/customer/${customer}?tz=UTC`)).json();

    const billed = (description) => entries.find((e) => e.description === description).billed_hours;
    expect([billed('berechnet'), billed('intern'), billed('laeuft')]).toEqual(['1.00', '0.00', '0.00']);
  });

  test('is left out of a report grouped by task, whose group then holds only the billed blocks', async () => {
    await mockPool.query(
      `INSERT INTO time_entries (project_id, start_time, end_time, description, task, billable) VALUES
        ($1, '2026-09-23 08:00:00', '2026-09-23 08:30:00', 'a', 'Fix login', TRUE),
        ($1, '2026-09-23 10:00:00', '2026-09-23 11:00:00', 'b', 'fix login', FALSE),
        ($1, '2026-09-23 12:00:00', '2026-09-23 12:30:00', 'c', 'Fix login', TRUE)`,
      [project]
    );

    const report = await (await call(`/reports/customer/${customer}?month=9&year=2026&tz=UTC&group=task&amounts=1`)).json();

    const group = report.entries.find((e) => e.task === 'Fix login');
    expect(group.count).toBe(2);
    expect(group.details).toEqual(['a', 'c']);
    expect(report.totalHours).toBe('2.00');
  });

  test('is left out of a report with only the entries of one project, and of a free period', async () => {
    const other = (await mockPool.query("INSERT INTO projects (customer_id, name, hourly_rate) VALUES ($1, 'App', 100) RETURNING id", [customer])).rows[0].id;
    await mockPool.query("INSERT INTO time_entries (project_id, start_time, end_time, description, billable) VALUES ($1, '2026-09-23 08:00:00', '2026-09-23 09:00:00', 'app intern', FALSE)", [other]);

    const onlyOther = await call(`/reports/customer/${customer}/csv?from=2026-09-01&to=2026-09-30&projectId=${other}&tz=UTC`);
    const period = await text(`/reports/customer/${customer}/csv?from=2026-09-01&to=2026-09-30&tz=UTC&lang=en`);

    expect(onlyOther.status).toBe(404);
    expect(period).toContain('berechnet');
    expect(period).not.toContain('intern');
  });

  test('keeps its flag when it is moved to another project, and in the running entry', async () => {
    const other = (await mockPool.query("INSERT INTO projects (customer_id, name, hourly_rate) VALUES ($1, 'App', 100) RETURNING id", [customer])).rows[0].id;
    const { id } = (await mockPool.query("SELECT id FROM time_entries WHERE description = 'intern'")).rows[0];

    const moved = await (await send('PATCH', `/time-entries/${id}`, { endTime: '2026-09-22T09:00:00Z', projectId: other })).json();
    await send('POST', '/time-entries', { projectId: other, startTime: '2026-09-23T08:00:00Z', billable: false });
    const active = await (await call('/time-entries/active')).json();

    expect([moved.project_id, moved.billable]).toEqual([other, false]);
    expect(active.billable).toBe(false);
  });

  test('keeps its flag when the task of several entries is set at once', async () => {
    const { rows } = await mockPool.query('SELECT id FROM time_entries ORDER BY id');

    const response = await send('PATCH', '/time-entries/task', { ids: rows.map((r) => r.id), task: 'Support' });

    expect(response.status).toBe(200);
    expect((await mockPool.query('SELECT billable FROM time_entries ORDER BY id')).rows.map((r) => r.billable)).toEqual([true, false]);
  });

  test('is in the recent entries of the dashboard with its flag, so they can say it', async () => {
    const dashboard = await (await call('/dashboard?from=2026-09-01T00:00:00.000Z&to=2026-10-01T00:00:00.000Z&month=9&year=2026&tz=UTC')).json();

    expect(dashboard.recent.map((e) => [e.description, e.billable])).toEqual([['intern', false], ['berechnet', true]]);
  });

  test('keeps the hours of the search as the tracked time with the filter for not billable', async () => {
    const result = await (await call('/time-entries/search?from=2026-09-01&to=2026-09-30&billable=0&tz=UTC')).json();

    expect(result.hours).toBe(1);
  });
});
