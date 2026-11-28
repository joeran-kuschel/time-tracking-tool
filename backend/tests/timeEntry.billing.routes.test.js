const { createTestPool } = require('./helpers/testDb');

let mockPool;
jest.mock('../src/config/database', () => ({
  query: (...args) => mockPool.query(...args),
}));
jest.mock('../src/models/Session');

const Session = require('../src/models/Session');
const { createApp } = require('../src/app');

// The billable unit (#91) in the month summary and on the Dashboard, on the real schema: GET /customer/:id/billing, the
// unit on the entries of a customer, and the figures the client builds from the Dashboard's answer against the report's
const LOGGED_IN = { Cookie: 'session=abc' };
let server;
let baseUrl;
let customerId;
let web;
let shop;

const api = (url) => fetch(`${baseUrl}/api/${url}`, { headers: LOGGED_IN });
const billing = (query = 'month=9&year=2026&tz=UTC', id = customerId) => api(`time-entries/customer/${id}/billing?${query}`);
const setUnit = (minutes) => mockPool.query('INSERT INTO settings (id, billable_unit_minutes) VALUES (1, $1) ON CONFLICT (id) DO UPDATE SET billable_unit_minutes = $1', [minutes]);
const setCustomerUnit = (id, minutes) => mockPool.query('UPDATE customers SET billable_unit_minutes = $2 WHERE id = $1', [id, minutes]);
const entry = (project, start, end) => mockPool.query('INSERT INTO time_entries (project_id, start_time, end_time) VALUES ($1, $2, $3)', [project, start, end]);
const customer = async (name) => (await mockPool.query('INSERT INTO customers (name) VALUES ($1) RETURNING id', [name])).rows[0].id;
const project = async (id, name, rate) => (await mockPool.query('INSERT INTO projects (customer_id, name, hourly_rate) VALUES ($1, $2, $3) RETURNING id', [id, name, rate])).rows[0].id;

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

  customerId = await customer('Muster GmbH');
  web = await project(customerId, 'Website', 90);
  shop = await project(customerId, 'Shop', 50);
  // Website: 40 + 30 minutes, Shop: 10 minutes
  await entry(web, '2026-09-02 08:00:00', '2026-09-02 08:40:00');
  await entry(shop, '2026-09-03 08:00:00', '2026-09-03 08:10:00');
  await entry(web, '2026-09-04 08:00:00', '2026-09-04 08:30:00');
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('GET /api/time-entries/customer/:customerId/billing', () => {
  test('without a unit it answers unit 0 and no adjustments', async () => {
    const res = await billing();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ unit: 0, adjustments: [] });
  });

  test('with the global unit it answers the unit and what each project gets', async () => {
    await setUnit(60);

    // Website 70 -> 120 (+50 minutes, 75.00), Shop 10 -> 60 (+50 minutes, 41.67)
    expect(await (await billing()).json()).toEqual({
      unit: 60,
      adjustments: [{ projectId: web, minutes: 50, amount: '75.00' }, { projectId: shop, minutes: 50, amount: '41.67' }],
    });
  });

  test('the own unit of the customer wins over the global one', async () => {
    await setUnit(60);
    await setCustomerUnit(customerId, 30);

    const body = await (await billing()).json();

    expect(body.unit).toBe(30);
    expect(body.adjustments.map((a) => [a.projectId, a.minutes])).toEqual([[web, 20], [shop, 20]]);
  });

  test('a customer on the unit 0 has no adjustments under a global unit', async () => {
    await setUnit(60);
    await setCustomerUnit(customerId, 0);

    expect(await (await billing()).json()).toEqual({ unit: 0, adjustments: [] });
  });

  test('the own unit of the customer applies without a global unit', async () => {
    await setCustomerUnit(customerId, 60);

    expect((await (await billing()).json()).unit).toBe(60);
  });

  test('a customer on the global unit is not affected by the unit of another customer', async () => {
    const other = await customer('Andere');
    await setCustomerUnit(other, 30);
    await setUnit(60);

    expect((await (await billing()).json()).unit).toBe(60);
    expect((await (await billing(undefined, other)).json()).unit).toBe(30);
  });

  test('a month without entries has the unit and no adjustments', async () => {
    await setUnit(60);

    expect(await (await billing('month=7&year=2026&tz=UTC')).json()).toEqual({ unit: 60, adjustments: [] });
  });

  test('only the entries of the month count: another month does not add to the hours', async () => {
    await setUnit(60);
    await entry(web, '2026-10-05 08:00:00', '2026-10-05 08:10:00');

    const body = await (await billing()).json();

    expect(body.adjustments.find((a) => a.projectId === web).minutes).toBe(50);
  });

  test('the month follows the time zone: 23:30 UTC on 31 August is September in Europe/Berlin', async () => {
    await setUnit(60);
    const other = await customer('Berlin');
    const night = await project(other, 'Night', 60);
    await entry(night, '2026-08-31 23:30:00', '2026-08-31 23:40:00');
    await entry(night, '2026-09-30 22:30:00', '2026-09-30 22:50:00');

    const berlin = await (await billing('month=9&year=2026&tz=Europe/Berlin', other)).json();
    const utc = await (await billing('month=9&year=2026&tz=UTC', other)).json();

    // Berlin: the first entry (10 minutes) is in September, the second one (20 minutes) in October. UTC: the other way round.
    expect(berlin.adjustments).toEqual([{ projectId: night, minutes: 50, amount: '50.00' }]);
    expect(utc.adjustments).toEqual([{ projectId: night, minutes: 40, amount: '40.00' }]);
    const berlinOctober = await (await billing('month=10&year=2026&tz=Europe/Berlin', other)).json();
    expect(berlinOctober.adjustments).toEqual([{ projectId: night, minutes: 40, amount: '40.00' }]);
  });

  test('a running entry adds nothing', async () => {
    await setUnit(60);
    const other = await customer('Laufend');
    const running = await project(other, 'Run', 60);
    await mockPool.query('INSERT INTO time_entries (project_id, start_time) VALUES ($1, $2)', [running, '2026-09-10 08:00:00']);

    expect(await (await billing(undefined, other)).json()).toEqual({ unit: 60, adjustments: [] });
  });

  test('the rounding of entries comes first: 40 and 30 minutes in steps of 30 are 60 and 30', async () => {
    await mockPool.query("INSERT INTO settings (id, rounding_minutes, rounding_direction, billable_unit_minutes) VALUES (1, 30, 'up', 60)");

    // Website: 40 -> 60 and 30 -> 30 = 90 -> 120 (+30); Shop: 10 -> 30 -> 60 (+30)
    const body = await (await billing()).json();

    expect(body.adjustments.map((a) => [a.projectId, a.minutes])).toEqual([[web, 30], [shop, 30]]);
  });

  test.each([['month=13&year=2026'], ['month=0&year=2026'], ['month=abc&year=2026'], ['month=9'], ['year=2026'], ['']])(
    'answers 400 for the query "%s"', async (query) => {
      const res = await billing(query);

      expect(res.status).toBe(400);
      expect((await res.json()).error).toMatch(/month/);
    }
  );

  test.each([['abc'], ['0'], ['-1'], ['1.5']])('answers 400 for the customer id "%s"', async (id) => {
    expect((await billing(undefined, id)).status).toBe(400);
  });

  test('answers 404 for a customer that does not exist', async () => {
    const res = await billing(undefined, 9999);

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Customer not found' });
  });

  test('answers 500 when the database fails', async () => {
    mockPool = { query: () => Promise.reject(new Error('down')) };

    const res = await billing();

    expect(res.status).toBe(500);
  });

  test('needs a login', async () => {
    const res = await fetch(`${baseUrl}/api/time-entries/customer/${customerId}/billing?month=9&year=2026`);

    expect(res.status).toBe(401);
  });

  test('is not read as a time entry id', async () => {
    expect((await billing()).headers.get('content-type')).toMatch(/json/);
    expect((await api('time-entries/customer/abc/billing')).status).toBe(400);
  });
});

describe('GET /api/time-entries/customer/:customerId with a unit', () => {
  const units = async () => (await (await api(`time-entries/customer/${customerId}`)).json()).map((e) => e.billed_unit);

  test('without a unit the entries have no billed_unit', async () => {
    const entries = await (await api(`time-entries/customer/${customerId}`)).json();

    expect(entries).toHaveLength(3);
    expect(entries.every((e) => !('billed_unit' in e))).toBe(true);
  });

  test('the entries carry the global unit', async () => {
    await setUnit(30);

    expect(await units()).toEqual([30, 30, 30]);
  });

  test('the entries carry the own unit of the customer, also 0', async () => {
    await setUnit(30);
    await setCustomerUnit(customerId, 60);
    expect(await units()).toEqual([60, 60, 60]);

    await setCustomerUnit(customerId, 0);
    expect(await units()).toEqual([0, 0, 0]);
  });

  test('the entries stay exact', async () => {
    await setUnit(60);

    const entries = await (await api(`time-entries/customer/${customerId}`)).json();

    expect(entries.map((e) => e.end_time.slice(11, 16)).sort()).toEqual(['08:10', '08:30', '08:40']);
  });
});

// The figures the client builds (summary.js): per project the entries' minutes (billed_hours where the rounding rule gives
// them) plus the adjustment, the amount from the entries' cents (billed_amount, else minutes x rate) plus the adjustment's
describe('the Dashboard figures equal the report of the month', () => {
  const dashboard = async (tz = 'UTC') =>
    (await api(`dashboard?from=2026-08-31T00:00:00.000Z&to=2026-10-02T00:00:00.000Z&month=9&year=2026&tz=${tz}`)).json();
  const report = async (id) => (await api(`reports/customer/${id}?month=9&year=2026&tz=UTC&amounts=1`)).json();

  // [projectId, minutes, cents] per project of a customer from the Dashboard's answer, the way summarize adds them up
  function figures(body, id) {
    const perProject = new Map();
    for (const e of body.entries.filter((own) => own.customer_id === id && own.end_time && own.start_time.startsWith('2026-09'))) {
      const minutes = e.billed_hours != null ? Math.round(Number(e.billed_hours) * 60) : Math.round((new Date(e.end_time) - new Date(e.start_time)) / 60000);
      const cents = e.billed_amount != null ? Math.round(Number(e.billed_amount) * 100) : Math.round((minutes * Math.round(Number(e.hourly_rate) * 100)) / 60);
      const sum = perProject.get(e.project_id) ?? { minutes: 0, cents: 0 };
      perProject.set(e.project_id, { minutes: sum.minutes + minutes, cents: sum.cents + cents });
    }
    for (const a of body.adjustments) {
      const sum = perProject.get(a.projectId);
      if (sum && body.entries.some((e) => e.project_id === a.projectId && e.customer_id === id)) {
        perProject.set(a.projectId, { minutes: sum.minutes + a.minutes, cents: sum.cents + Math.round(Number(a.amount) * 100) });
      }
    }
    return [...perProject.entries()].map(([projectId, { minutes, cents }]) => [projectId, minutes, cents]).sort((a, b) => a[0] - b[0]);
  }
  const ofReport = (body) =>
    body.projects.map((p) => [p.projectId, Math.round(Number(p.hours) * 60), Math.round(Number(p.amount) * 100)]).sort((a, b) => a[0] - b[0]);

  test.each([
    ['no unit', async () => {}],
    ['a global unit of 30', async () => setUnit(30)],
    ['a global unit of 60', async () => setUnit(60)],
    ['an own unit of the customer', async () => { await setUnit(60); await setCustomerUnit(customerId, 30); }],
    ['an own unit of 0 under a global one', async () => { await setUnit(60); await setCustomerUnit(customerId, 0); }],
    ['a unit and the rounding of entries', async () => mockPool.query("INSERT INTO settings (id, rounding_minutes, rounding_direction, billable_unit_minutes) VALUES (1, 15, 'up', 60)")],
  ])('with %s: hours and amounts per project', async (_name, setup) => {
    await setup();

    expect(figures(await dashboard(), customerId)).toEqual(ofReport(await report(customerId)));
  });

  test('with several customers on different units each one equals its own report', async () => {
    await setUnit(60);
    const other = await customer('Andere');
    const small = await project(other, 'Small', 33.33);
    await setCustomerUnit(other, 30);
    await entry(small, '2026-09-10 08:00:00', '2026-09-10 08:07:00');
    await entry(small, '2026-09-11 08:00:00', '2026-09-11 08:07:00');
    const third = await customer('Dritte');
    const plain = await project(third, 'Plain', 80);
    await setCustomerUnit(third, 0);
    await entry(plain, '2026-09-12 08:00:00', '2026-09-12 08:25:00');
    const body = await dashboard();

    for (const id of [customerId, other, third]) {
      expect(figures(body, id)).toEqual(ofReport(await report(id)));
    }
  });

  test('with a cent-only adjustment the amount still equals the report', async () => {
    await setUnit(60);
    const other = await customer('Cents');
    const cheap = await project(other, 'Cheap', 0.25);
    for (const day of [10, 11, 12]) await entry(cheap, `2026-09-${day} 08:00:00`, `2026-09-${day} 08:20:00`);
    const body = await dashboard();

    expect(body.adjustments.find((a) => a.projectId === cheap)).toEqual({ projectId: cheap, minutes: 0, amount: '0.01' });
    expect(figures(body, other)).toEqual(ofReport(await report(other)));
  });

  test('an entry of the week outside the month does not change the month\'s figures', async () => {
    await setUnit(60);
    await entry(web, '2026-08-31 09:00:00', '2026-08-31 09:10:00');

    expect(figures(await dashboard(), customerId).find((f) => f[0] === web)[1]).toBe(120);
  });
});
