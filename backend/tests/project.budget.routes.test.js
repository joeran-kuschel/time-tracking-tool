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
const usage = async (customerId, query = '') => (await call(`/projects/customer/${customerId}/budgets${query}`)).json();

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
const addProject = async (name, columns = '', values = [], customerId = customer) => {
  const marks = values.map((_, index) => `$${index + 4}`).join(', ');
  return (await mockPool.query(`INSERT INTO projects (customer_id, name, hourly_rate${columns}) VALUES ($1, $2, $3${marks ? `, ${marks}` : ''}) RETURNING id`, [customerId, name, 60, ...values])).rows[0].id;
};
const addEntry = (project, start, end) => mockPool.query('INSERT INTO time_entries (project_id, start_time, end_time) VALUES ($1, $2, $3)', [project, start, end]);

beforeEach(async () => {
  mockPool = createTestPool();
  Session.findUser.mockResolvedValue({ id: 1, email: 'me@example.com' });
  jest.spyOn(console, 'error').mockImplementation(() => {});
  customer = (await mockPool.query("INSERT INTO customers (name) VALUES ('Muster GmbH') RETURNING id")).rows[0].id;
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('creating and changing a budget through the API', () => {
  test('a project is created with a budget in hours and shows it', async () => {
    const response = await send('POST', '/projects', { customerId: customer, name: 'Web', hourlyRate: 80, budgetHours: 40 });

    const project = await response.json();

    expect(response.status).toBe(201);
    // Postgres answers a decimal as text ("40.00"), the in-memory test database as a number
    expect([Number(project.budget_hours), project.budget_amount]).toEqual([40, null]);
  });

  test('a budget is switched to an amount, kept by a rename without one, and removed', async () => {
    const { id } = await (await send('POST', '/projects', { customerId: customer, name: 'Web', budgetHours: 40 })).json();

    expect(Number((await (await send('PUT', `/projects/${id}`, { name: 'Web 2' })).json()).budget_hours)).toBe(40);
    const switched = await (await send('PUT', `/projects/${id}`, { name: 'Web 2', budgetAmount: 2500 })).json();
    expect([switched.budget_hours, Number(switched.budget_amount)]).toEqual([null, 2500]);
    expect(await (await send('PUT', `/projects/${id}`, { name: 'Web 2', budgetHours: null, budgetAmount: null })).json()).toMatchObject({ budget_hours: null, budget_amount: null });
  });

  test('refuses both sides and a budget of 0', async () => {
    expect((await send('POST', '/projects', { customerId: customer, name: 'Web', budgetHours: 1, budgetAmount: 1 })).status).toBe(400);
    expect((await send('POST', '/projects', { customerId: customer, name: 'Web', budgetHours: 0 })).status).toBe(400);
  });
});

describe('GET /api/projects/customer/:customerId/budgets', () => {
  test('answers 401 without a login', async () => {
    const response = await fetch(`${baseUrl}/api/projects/customer/${customer}/budgets`);

    expect(response.status).toBe(401);
  });

  test('lists only the projects with a budget, with the billed minutes and the amount', async () => {
    const budgeted = await addProject('Mit Budget', ', budget_hours', [40]);
    const other = await addProject('Ohne');
    await addEntry(budgeted, '2026-09-21 08:00:00', '2026-09-21 09:30:00');
    await addEntry(other, '2026-09-21 08:00:00', '2026-09-21 10:00:00');

    expect(await usage(customer)).toEqual([{ projectId: budgeted, usedMinutes: 90, usedAmount: '90.00' }]);
  });

  test('a project without entries is used 0, and a running entry counts 0', async () => {
    const empty = await addProject('Leer', ', budget_amount', [500]);
    const running = await addProject('Läuft', ', budget_hours', [5]);
    await mockPool.query('INSERT INTO time_entries (project_id, start_time) VALUES ($1, $2)', [running, '2026-09-21 08:00:00']);

    const result = await usage(customer);

    expect(result).toEqual(expect.arrayContaining([{ projectId: empty, usedMinutes: 0, usedAmount: '0.00' }, { projectId: running, usedMinutes: 0, usedAmount: '0.00' }]));
  });

  test('uses the billable unit of the customer, with each month on its own', async () => {
    await mockPool.query('UPDATE customers SET billable_unit_minutes = 60 WHERE id = $1', [customer]);
    const project = await addProject('Web', ', budget_hours', [40]);
    await addEntry(project, '2026-09-21 08:00:00', '2026-09-21 08:20:00');
    await addEntry(project, '2026-10-02 08:00:00', '2026-10-02 08:20:00');

    expect(await usage(customer)).toEqual([{ projectId: project, usedMinutes: 120, usedAmount: '120.00' }]);
  });

  test('takes the months of the unit in the time zone of the browser', async () => {
    await mockPool.query('UPDATE customers SET billable_unit_minutes = 60 WHERE id = $1', [customer]);
    const project = await addProject('Web', ', budget_hours', [40]);
    await addEntry(project, '2026-09-30 22:30:00', '2026-09-30 22:50:00');
    await addEntry(project, '2026-10-05 08:00:00', '2026-10-05 08:20:00');

    expect((await usage(customer, '?tz=Europe%2FBerlin'))[0].usedMinutes).toBe(60);
    expect((await usage(customer))[0].usedMinutes).toBe(120);
  });

  test('prices each entry with the rate of its month', async () => {
    const project = await addProject('Web', ', budget_amount', [1000]);
    await mockPool.query("INSERT INTO project_rates (project_id, valid_from, hourly_rate) VALUES ($1, '1970-01-01', 60), ($1, '2026-10-01', 100)", [project]);
    await addEntry(project, '2026-09-21 08:00:00', '2026-09-21 09:00:00');
    await addEntry(project, '2026-10-21 08:00:00', '2026-10-21 09:00:00');

    expect((await usage(customer))[0]).toMatchObject({ usedMinutes: 120, usedAmount: '160.00' });
  });

  test('does not mix in the projects of another customer, and an unknown customer has none', async () => {
    const other = (await mockPool.query("INSERT INTO customers (name) VALUES ('Andere AG') RETURNING id")).rows[0].id;
    const foreign = await addProject('Fremd', ', budget_hours', [10], other);
    await addEntry(foreign, '2026-09-21 08:00:00', '2026-09-21 09:00:00');

    expect(await usage(customer)).toEqual([]);
    expect(await usage(99999)).toEqual([]);
    expect(await usage('abc')).toEqual([]);
    expect(await usage('99999999999')).toEqual([]);
    expect(await usage(other)).toHaveLength(1);
  });

  test('counts an archived project and a customer with entries in many months over the whole life', async () => {
    const project = await addProject('Alt', ', budget_hours, archived_at', [100, '2026-01-01 00:00:00']);
    for (let month = 1; month <= 12; month += 1) {
      const day = `2025-${String(month).padStart(2, '0')}-10`;
      await addEntry(project, `${day} 08:00:00`, `${day} 09:00:00`);
    }

    expect(await usage(customer)).toEqual([{ projectId: project, usedMinutes: 720, usedAmount: '720.00' }]);
  });

  test('falls back to UTC for an unknown time zone', async () => {
    const project = await addProject('Web', ', budget_hours', [40]);
    await addEntry(project, '2026-09-21 08:00:00', '2026-09-21 09:00:00');

    const response = await call(`/projects/customer/${customer}/budgets?tz=Nowhere%2FAtAll`);

    expect(response.status).toBe(200);
    expect((await response.json())[0].usedMinutes).toBe(60);
  });
});

describe('the budget limits through the API', () => {
  test('accepts the largest budget and refuses one cent more', async () => {
    const ok = await send('POST', '/projects', { customerId: customer, name: 'Max', budgetAmount: 1000000 });
    const tooMuch = await send('POST', '/projects', { customerId: customer, name: 'Zu viel', budgetAmount: 1000000.01 });

    expect(ok.status).toBe(201);
    expect(tooMuch.status).toBe(400);
  });

  test('a decimal like 0.1 is stored as given', async () => {
    const project = await (await send('POST', '/projects', { customerId: customer, name: 'Klein', budgetHours: 0.1 })).json();

    expect(Number(project.budget_hours)).toBe(0.1);
  });
});
