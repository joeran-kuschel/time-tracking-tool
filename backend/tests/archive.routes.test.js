const { createTestPool } = require('./helpers/testDb');

let mockPool;
jest.mock('../src/config/database', () => ({
  query: (...args) => mockPool.query(...args),
}));
jest.mock('../src/models/Session');

const Session = require('../src/models/Session');
const { createApp } = require('../src/app');

// Archiving customers and projects on the real schema: the endpoints, the running timer, and refusing new time
const LOGGED_IN = { Cookie: 'session=abc' };
let server;
let baseUrl;
let customer;
let project;
let other;

const send = (method, path, body) => fetch(`${baseUrl}/api${path}`, {
  method,
  headers: { ...LOGGED_IN, ...(body && { 'Content-Type': 'application/json' }) },
  body: body && JSON.stringify(body),
});
const post = (path, body) => send('POST', path, body);
const json = async (response) => response.json();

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
  customer = (await mockPool.query("INSERT INTO customers (name) VALUES ('Muster GmbH') RETURNING id")).rows[0].id;
  project = (await mockPool.query("INSERT INTO projects (customer_id, name) VALUES ($1, 'Website') RETURNING id", [customer])).rows[0].id;
  other = (await mockPool.query("INSERT INTO projects (customer_id, name) VALUES ($1, 'Wartung') RETURNING id", [customer])).rows[0].id;
  await mockPool.query("INSERT INTO time_entries (project_id, start_time, end_time, description) VALUES ($1, '2026-09-03 08:00:00', '2026-09-03 09:00:00', 'Konzept')", [project]);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe.each([['customers', () => customer, 'Customer'], ['projects', () => project, 'Project']])('archiving a %s', (kind, id, label) => {
  test('needs a login', async () => {
    Session.findUser.mockResolvedValue(null);

    expect((await fetch(`${baseUrl}/api/${kind}/${id()}/archive`, { method: 'POST' })).status).toBe(401);
    expect((await fetch(`${baseUrl}/api/${kind}/${id()}/unarchive`, { method: 'POST' })).status).toBe(401);
  });

  test('archives it and restores it, and the list shows archived_at', async () => {
    const archived = await json(await post(`/${kind}/${id()}/archive`));
    expect(archived.archived_at).not.toBeNull();

    const list = await json(await send('GET', kind === 'customers' ? '/customers' : `/projects/customer/${customer}`));
    expect(list.find((row) => row.id === id()).archived_at).not.toBeNull();

    const restored = await json(await post(`/${kind}/${id()}/unarchive`));
    expect(restored.archived_at).toBeNull();
  });

  test('answers 404 for an unknown one', async () => {
    expect((await post(`/${kind}/9999/archive`)).status).toBe(404);
    expect((await post(`/${kind}/9999/unarchive`)).status).toBe(404);
  });

  test('answers 409 while its running timer is on, and archives nothing', async () => {
    await mockPool.query("INSERT INTO time_entries (project_id, start_time) VALUES ($1, '2026-09-04 08:00:00')", [project]);

    const response = await post(`/${kind}/${id()}/archive`);

    expect(response.status).toBe(409);
    expect(await json(response)).toEqual({ error: 'Stop the running timer before archiving' });
    expect((await json(await send('GET', `/${kind}/${id()}`))).archived_at).toBeNull();
  });

  test('can be restored while a timer runs', async () => {
    await post(`/${kind}/${id()}/archive`);
    await mockPool.query("INSERT INTO time_entries (project_id, start_time) VALUES ($1, '2026-09-04 08:00:00')", [other]);

    expect((await post(`/${kind}/${id()}/unarchive`)).status).toBe(200);
  });

  test('answers 500 when the database fails', async () => {
    mockPool = { query: () => Promise.reject(new Error('down')) };

    const response = await post(`/${kind}/${id()}/archive`);

    expect(response.status).toBe(500);
    expect(await json(response)).toEqual({ error: `Failed to archive ${label.toLowerCase()}` });
  });

  test('keeps the entries, which the search and the report still show', async () => {
    await post(`/${kind}/${id()}/archive`);

    const search = await json(await send('GET', '/time-entries/search?q=Konzept'));
    const report = await json(await send('GET', `/reports/customer/${customer}?month=9&year=2026&tz=UTC`));

    expect(search.total).toBe(1);
    expect(report.entries).toHaveLength(1);
  });
});

describe('a timer on another project of the archived customer', () => {
  test('keeps a customer from being archived, a project of another customer can be', async () => {
    await mockPool.query("INSERT INTO time_entries (project_id, start_time) VALUES ($1, '2026-09-04 08:00:00')", [other]);

    expect((await post(`/customers/${customer}/archive`)).status).toBe(409);
    expect((await post(`/projects/${project}/archive`)).status).toBe(200);
  });
});

describe('time on archived work', () => {
  const start = (projectId) => post('/time-entries', { projectId, startTime: '2026-09-05T08:00:00Z' });
  const manual = (projectId) => post('/time-entries', { projectId, startTime: '2026-09-05T08:00:00Z', endTime: '2026-09-05T09:00:00Z' });

  test.each([['project', () => `/projects/${project}`], ['customer', () => `/customers/${customer}`]])('is refused with 422 for an archived %s, a running timer and a manual entry', async (_, path) => {
    await post(`${path()}/archive`);

    for (const call of [start, manual]) {
      const response = await call(project);
      expect(response.status).toBe(422);
      expect(await json(response)).toEqual({ error: 'This project is archived. Restore it first' });
    }
    expect((await json(await send('GET', '/time-entries/active')))).toBeNull();
  });

  test('works again after the project is restored', async () => {
    await post(`/projects/${project}/archive`);
    await post(`/projects/${project}/unarchive`);

    expect((await start(project)).status).toBe(201);
  });

  test('is allowed on the other projects of a customer when only one project is archived', async () => {
    await post(`/projects/${project}/archive`);

    expect((await manual(other)).status).toBe(201);
  });

  test('is refused for a project that stays archived when its customer is restored', async () => {
    await post(`/projects/${project}/archive`);
    await post(`/customers/${customer}/archive`);
    await post(`/customers/${customer}/unarchive`);

    expect((await manual(project)).status).toBe(422);
    expect((await manual(other)).status).toBe(201);
  });

  test('a running timer is still refused first with 409', async () => {
    await mockPool.query("INSERT INTO time_entries (project_id, start_time) VALUES ($1, '2026-09-04 08:00:00')", [other]);
    await post(`/projects/${project}/archive`);

    expect((await start(project)).status).toBe(409);
  });

  test('refuses to resume an entry of archived work, and allows it after restoring', async () => {
    const entry = (await mockPool.query('SELECT id FROM time_entries WHERE project_id = $1', [project])).rows[0].id;
    await post(`/projects/${project}/archive`);

    const refused = await post(`/time-entries/${entry}/resume`);
    expect(refused.status).toBe(422);
    expect((await json(await send('GET', '/time-entries/active')))).toBeNull();

    await post(`/projects/${project}/unarchive`);
    expect((await post(`/time-entries/${entry}/resume`)).status).toBe(200);
  });

  test('refuses to move an entry to an archived project of the same customer, and still edits it in an archived project', async () => {
    const entry = (await mockPool.query('SELECT id FROM time_entries WHERE project_id = $1', [project])).rows[0].id;
    await post(`/projects/${other}/archive`);
    const edit = (changes) => send('PATCH', `/time-entries/${entry}`, { endTime: '2026-09-03T10:00:00Z', ...changes });

    const moved = await edit({ projectId: other });
    expect(moved.status).toBe(422);

    await post(`/projects/${project}/archive`);
    const description = await edit({ description: 'Neu' });
    expect(description.status).toBe(200);
    expect((await json(description)).description).toBe('Neu');
  });
});

describe('archiving a project of an archived customer', () => {
  test('is allowed, and restoring the customer then keeps that project archived', async () => {
    await post(`/customers/${customer}/archive`);

    expect((await post(`/projects/${project}/archive`)).status).toBe(200);
    await post(`/customers/${customer}/unarchive`);

    expect((await json(await send('GET', `/projects/${project}`))).archived_at).not.toBeNull();
    expect((await json(await send('GET', `/projects/${other}`))).archived_at).toBeNull();
  });

  test('archiving a customer again keeps its first archived_at', async () => {
    const first = (await json(await post(`/customers/${customer}/archive`))).archived_at;
    const again = (await json(await post(`/customers/${customer}/archive`))).archived_at;

    expect(again).toBe(first);
  });

  test('refuses to resume an entry when only its customer is archived', async () => {
    const entry = (await mockPool.query('SELECT id FROM time_entries WHERE project_id = $1', [project])).rows[0].id;
    await post(`/customers/${customer}/archive`);

    const response = await post(`/time-entries/${entry}/resume`);

    expect(response.status).toBe(422);
    expect(await json(response)).toEqual({ error: 'This project is archived. Restore it first' });
  });

  test('still lets an entry of an archived customer be edited, and its entry be deleted', async () => {
    const entry = (await mockPool.query('SELECT id FROM time_entries WHERE project_id = $1', [project])).rows[0].id;
    await post(`/customers/${customer}/archive`);

    expect((await send('PATCH', `/time-entries/${entry}`, { endTime: '2026-09-03T10:00:00Z', description: 'Neu' })).status).toBe(200);
    expect((await send('DELETE', `/time-entries/${entry}`)).status).toBe(200);
  });
});

describe('the dashboard', () => {
  test('still lists archived projects, marked, so its totals keep the numbers of a past month', async () => {
    await post(`/customers/${customer}/archive`);
    await post(`/projects/${other}/archive`);

    const dashboard = await json(await send('GET', '/dashboard?from=2026-09-01T00:00:00Z&to=2026-10-01T00:00:00Z&month=9&year=2026&tz=UTC'));

    expect(dashboard.entries).toHaveLength(1);
    expect(dashboard.projects.map((p) => [p.name, p.archived_at !== null, p.customer_archived_at !== null])).toEqual([
      ['Wartung', true, true], ['Website', false, true],
    ]);
  });
});
