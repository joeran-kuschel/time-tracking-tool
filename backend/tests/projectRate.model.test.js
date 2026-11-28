const fs = require('fs');
const path = require('path');
const { createTestPool } = require('./helpers/testDb');

let mockPool;
jest.mock('../src/config/database', () => ({
  query: (...args) => mockPool.query(...args),
}));

const Project = require('../src/models/Project');
const ProjectRate = require('../src/models/ProjectRate');
const { currentMonth } = require('../src/utils/period');

const migration = fs.readFileSync(path.join(__dirname, '..', 'migrations', '022_project_rates.sql'), 'utf8');

// 'YYYY-MM-01' of the month `offset` months from now (UTC, like currentMonth)
const monthStart = (offset) => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1)).toISOString().slice(0, 10);
};
const rateRows = async (id) => (await ProjectRate.forProject(id)).map((r) => [r.valid_from, Number(r.hourly_rate)]);
const rateNow = async (id) => Number((await Project.getById(id)).hourly_rate);

let customerId;

beforeEach(async () => {
  mockPool = createTestPool();
  customerId = (await mockPool.query("INSERT INTO customers (name) VALUES ('Kunde') RETURNING id")).rows[0].id;
});

describe('ProjectRate', () => {
  test('set adds a row for a month and replaces the row of the same month', async () => {
    const { id } = await Project.create(customerId, 'Website', 80);

    await ProjectRate.set(id, '2026-05-01', 90);
    await ProjectRate.set(id, '2026-05-01', 95);

    expect(await rateRows(id)).toEqual([['2026-05-01', 95], ['1970-01-01', 80]]);
  });

  test('forProject lists the history of one project, newest first', async () => {
    const a = await Project.create(customerId, 'A', 10);
    const b = await Project.create(customerId, 'B', 20);
    await ProjectRate.set(a.id, '2026-03-01', 11);
    await ProjectRate.set(a.id, '2025-01-01', 12);

    expect((await ProjectRate.forProject(a.id)).map((r) => r.valid_from)).toEqual(['2026-03-01', '2025-01-01', '1970-01-01']);
    expect(await ProjectRate.forProject(b.id)).toHaveLength(1);
    expect(await ProjectRate.forProject(9999)).toEqual([]);
  });

  test('rows come with the project, the date as text and the rate', async () => {
    const { id } = await Project.create(customerId, 'Website', 80);

    expect(await ProjectRate.forProject(id)).toEqual([{ project_id: id, valid_from: '1970-01-01', hourly_rate: expect.anything() }]);
    expect(Number((await ProjectRate.forProject(id))[0].hourly_rate)).toBe(80);
  });

  test('getAll lists the rates of every project', async () => {
    const a = await Project.create(customerId, 'A', 10);
    const b = await Project.create(customerId, 'B', 20);
    await ProjectRate.set(b.id, '2026-03-01', 25);

    const all = await ProjectRate.getAll();

    expect(all.map((r) => [r.project_id, r.valid_from, Number(r.hourly_rate)]).sort()).toEqual(
      [[a.id, '1970-01-01', 10], [b.id, '1970-01-01', 20], [b.id, '2026-03-01', 25]].sort()
    );
  });

  test('effectiveAt answers the latest rate that started by the month, also on its first day', async () => {
    const { id } = await Project.create(customerId, 'Website', 80);
    await ProjectRate.set(id, '2026-05-01', 90);

    expect(Number(await ProjectRate.effectiveAt(id, '2026-04-01'))).toBe(80);
    expect(Number(await ProjectRate.effectiveAt(id, '2026-05-01'))).toBe(90);
    expect(Number(await ProjectRate.effectiveAt(id, '2030-01-01'))).toBe(90);
  });

  test('effectiveAt is undefined for a project without a rate', async () => {
    expect(await ProjectRate.effectiveAt(9999, '2026-05-01')).toBeUndefined();
  });

  test('the history goes with the project when it is deleted', async () => {
    const { id } = await Project.create(customerId, 'Website', 80);
    await ProjectRate.set(id, '2026-05-01', 90);

    await Project.delete(id);

    expect(await ProjectRate.forProject(id)).toEqual([]);
  });

  test('a rate of 0 is allowed, a negative one is refused by the database', async () => {
    const { id } = await Project.create(customerId, 'Website', 80);

    await ProjectRate.set(id, '2026-05-01', 0);

    expect(await rateRows(id)).toContainEqual(['2026-05-01', 0]);
    await expect(ProjectRate.set(id, '2026-06-01', -1)).rejects.toThrow();
  });

  test('a date inside a month is refused by the database', async () => {
    const { id } = await Project.create(customerId, 'Website', 80);

    await expect(ProjectRate.set(id, '2026-05-15', 90)).rejects.toThrow();
  });
});

describe('Project with a rate history', () => {
  test('create writes the first rate since the beginning, 0 without a rate', async () => {
    const withRate = await Project.create(customerId, 'Website', 80);
    const without = await Project.create(customerId, 'Intern');

    expect(await rateRows(withRate.id)).toEqual([['1970-01-01', 80]]);
    expect(await rateRows(without.id)).toEqual([['1970-01-01', 0]]);
    expect(Number(without.hourly_rate)).toBe(0);
  });

  test('a higher rate from the current month is the rate of today and earlier months keep the old one', async () => {
    const { id } = await Project.create(customerId, 'Website', 80);

    const updated = await Project.update(id, 'Website', 95);

    expect(Number(updated.hourly_rate)).toBe(95);
    expect(await rateRows(id)).toEqual([[`${currentMonth()}-01`, 95], ['1970-01-01', 80]]);
    expect(Number(await ProjectRate.effectiveAt(id, monthStart(-1)))).toBe(80);
  });

  test('a lower rate works the same way', async () => {
    const { id } = await Project.create(customerId, 'Website', 80);

    expect(Number((await Project.update(id, 'Website', 60)).hourly_rate)).toBe(60);
    expect(await rateRows(id)).toEqual([[`${currentMonth()}-01`, 60], ['1970-01-01', 80]]);
  });

  test('a rate from a past month is valid today and leaves the months before it alone', async () => {
    const { id } = await Project.create(customerId, 'Website', 80);

    const updated = await Project.update(id, 'Website', 95, monthStart(-3));

    expect(Number(updated.hourly_rate)).toBe(95);
    expect(Number(await ProjectRate.effectiveAt(id, monthStart(-4)))).toBe(80);
    expect(Number(await ProjectRate.effectiveAt(id, monthStart(-3)))).toBe(95);
  });

  test('a rate from a future month is stored but not the rate of today yet', async () => {
    const { id } = await Project.create(customerId, 'Website', 80);

    const updated = await Project.update(id, 'Website', 95, monthStart(2));

    expect(Number(updated.hourly_rate)).toBe(80);
    expect(Number((await Project.getByCustomerId(customerId))[0].hourly_rate)).toBe(80);
    expect(Number((await Project.getAllWithCustomer())[0].hourly_rate)).toBe(80);
    expect(Number(await ProjectRate.effectiveAt(id, monthStart(2)))).toBe(95);
    expect(await rateRows(id)).toHaveLength(2);
  });

  test('the same rate as the one valid in the month adds nothing, so a rename keeps the history', async () => {
    const { id } = await Project.create(customerId, 'Website', 80);

    const renamed = await Project.update(id, 'Neue Website', 80);
    await Project.update(id, 'Neue Website', '80.00');

    expect(renamed.name).toBe('Neue Website');
    expect(await rateRows(id)).toEqual([['1970-01-01', 80]]);
  });

  test('the same rate as the one effective in an earlier month adds nothing for a later month', async () => {
    const { id } = await Project.create(customerId, 'Website', 80);
    await Project.update(id, 'Website', 95, monthStart(-3));

    await Project.update(id, 'Website', 95, monthStart(-1));

    expect(await rateRows(id)).toHaveLength(2);
  });

  test('going back to an old rate from a later month is a new row', async () => {
    const { id } = await Project.create(customerId, 'Website', 80);
    await Project.update(id, 'Website', 95, monthStart(-3));

    await Project.update(id, 'Website', 80, monthStart(-1));

    expect(await rateRows(id)).toEqual([[monthStart(-1), 80], [monthStart(-3), 95], ['1970-01-01', 80]]);
    expect(await rateNow(id)).toBe(80);
  });

  test('a second change in the same month replaces the row of that month', async () => {
    const { id } = await Project.create(customerId, 'Website', 80);

    await Project.update(id, 'Website', 95);
    await Project.update(id, 'Website', 100);

    expect(await rateRows(id)).toEqual([[`${currentMonth()}-01`, 100], ['1970-01-01', 80]]);
  });

  test('changing the rate back inside the same month makes the old rate the rate of today again', async () => {
    const { id } = await Project.create(customerId, 'Website', 80);
    await Project.update(id, 'Website', 95);

    await Project.update(id, 'Website', 80);

    expect(await rateNow(id)).toBe(80);
  });

  test('a rate given from 1970-01-01 replaces the rate since the beginning', async () => {
    const { id } = await Project.create(customerId, 'Website', 80);

    await Project.update(id, 'Website', 70, '1970-01-01');

    expect(await rateRows(id)).toEqual([['1970-01-01', 70]]);
  });

  test('without a rate (undefined or null) the rates stay as they are', async () => {
    const { id } = await Project.create(customerId, 'Website', 80);

    await Project.update(id, 'Neu');
    await Project.update(id, 'Neu', null);

    expect(await rateRows(id)).toEqual([['1970-01-01', 80]]);
    expect(await rateNow(id)).toBe(80);
  });

  test('a rate of 0 is a change like any other', async () => {
    const { id } = await Project.create(customerId, 'Website', 80);

    expect(Number((await Project.update(id, 'Website', 0)).hourly_rate)).toBe(0);
  });

  test('an unknown project gives undefined and adds no rate', async () => {
    expect(await Project.update(9999, 'Website', 95)).toBeUndefined();
    expect(await ProjectRate.getAll()).toEqual([]);
  });

  test('the project of another customer is not affected', async () => {
    const other = (await mockPool.query("INSERT INTO customers (name) VALUES ('Anderer') RETURNING id")).rows[0].id;
    const a = await Project.create(customerId, 'A', 80);
    const b = await Project.create(other, 'B', 80);

    await Project.update(a.id, 'A', 95);

    expect(await rateNow(b.id)).toBe(80);
    expect(await rateRows(b.id)).toHaveLength(1);
  });

  test('every read returns the rate valid today as hourly_rate', async () => {
    const { id } = await Project.create(customerId, 'Website', 80);
    await Project.update(id, 'Website', 95, monthStart(-2));
    await Project.update(id, 'Website', 120, monthStart(3));

    expect(Number((await Project.getById(id)).hourly_rate)).toBe(95);
    expect(Number((await Project.getByCustomerId(customerId))[0].hourly_rate)).toBe(95);
    const all = await Project.getAllWithCustomer();
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ name: 'Website', customer_name: 'Kunde' });
    expect(Number(all[0].hourly_rate)).toBe(95);
  });

  test('a project without any history row falls back to its own rate', async () => {
    const { rows } = await mockPool.query("INSERT INTO projects (customer_id, name, hourly_rate) VALUES ($1, 'Alt', 33) RETURNING id", [customerId]);

    expect(await rateNow(rows[0].id)).toBe(33);
    expect(Number((await Project.getByCustomerId(customerId))[0].hourly_rate)).toBe(33);
    expect(Number((await Project.getAllWithCustomer())[0].hourly_rate)).toBe(33);
  });

  test('the lists stay one row for each project however long the history is', async () => {
    const { id } = await Project.create(customerId, 'Website', 80);
    await Project.update(id, 'Website', 90, monthStart(-3));
    await Project.update(id, 'Website', 100, monthStart(-2));
    await Project.update(id, 'Website', 110, monthStart(4));
    await Project.create(customerId, 'App', 50);

    expect((await Project.getByCustomerId(customerId)).map((p) => [p.name, Number(p.hourly_rate)])).toEqual([['App', 50], ['Website', 100]]);
    expect(await Project.getAllWithCustomer()).toHaveLength(2);
  });
});

describe('migration 022', () => {
  // The database as it was before the migration: projects with a rate and no history rows (the test database has the table
  // from createTestPool already; pg-mem cannot drop and create it again, so the rows are removed instead)
  async function beforeMigration() {
    mockPool = createTestPool();
    await mockPool.query('DELETE FROM project_rates');
    const cust = (await mockPool.query("INSERT INTO customers (name) VALUES ('Alt') RETURNING id")).rows[0].id;
    const ids = [];
    for (const [name, rate] of [['A', 80], ['B', 0], ['C', 12.5]]) {
      ids.push((await mockPool.query('INSERT INTO projects (customer_id, name, hourly_rate) VALUES ($1, $2, $3) RETURNING id', [cust, name, rate])).rows[0].id);
    }
    return { cust, ids };
  }

  test('gives every existing project its current rate since the beginning, so nothing changes', async () => {
    const { cust, ids } = await beforeMigration();

    await mockPool.query(migration);

    expect(await rateRows(ids[0])).toEqual([['1970-01-01', 80]]);
    expect(await rateRows(ids[1])).toEqual([['1970-01-01', 0]]);
    expect(await rateRows(ids[2])).toEqual([['1970-01-01', 12.5]]);
    expect((await Project.getByCustomerId(cust)).map((p) => [p.name, Number(p.hourly_rate)])).toEqual([['A', 80], ['B', 0], ['C', 12.5]]);
  });

  test('can run again without an error and without touching the history', async () => {
    const { ids } = await beforeMigration();
    await mockPool.query(migration);
    await Project.update(ids[0], 'A', 95, '2026-05-01');

    await mockPool.query(migration);

    expect(await rateRows(ids[0])).toEqual([['2026-05-01', 95], ['1970-01-01', 80]]);
    expect(await ProjectRate.getAll()).toHaveLength(4);
  });

  test('a project added after the migration, and then a second run, keeps one first row', async () => {
    await beforeMigration();
    await mockPool.query(migration);
    const { id } = await Project.create((await mockPool.query('SELECT id FROM customers')).rows[0].id, 'Neu', 70);

    await mockPool.query(migration);

    expect(await rateRows(id)).toEqual([['1970-01-01', 70]]);
  });

  test('refuses a negative rate with the named check', async () => {
    const { ids } = await beforeMigration();
    await mockPool.query(migration);

    await expect(mockPool.query("INSERT INTO project_rates (project_id, valid_from, hourly_rate) VALUES ($1, '2026-01-01', -0.01)", [ids[0]])).rejects.toThrow(/project_rates_rate_check/);
  });

  test('refuses a date in the middle of a month with the named check, but allows the 1st and 1970-01-01', async () => {
    const { ids } = await beforeMigration();
    await mockPool.query(migration);

    await expect(mockPool.query("INSERT INTO project_rates (project_id, valid_from, hourly_rate) VALUES ($1, '2026-01-02', 10)", [ids[0]])).rejects.toThrow(/project_rates_month_check/);
    await mockPool.query("INSERT INTO project_rates (project_id, valid_from, hourly_rate) VALUES ($1, '2026-01-01', 10)", [ids[0]]);
  });

  test('allows one rate for each project and month only', async () => {
    const { ids } = await beforeMigration();
    await mockPool.query(migration);

    await expect(mockPool.query("INSERT INTO project_rates (project_id, valid_from, hourly_rate) VALUES ($1, '1970-01-01', 10)", [ids[0]])).rejects.toThrow();
  });

  test('refuses a rate for a project that does not exist', async () => {
    await beforeMigration();
    await mockPool.query(migration);

    await expect(mockPool.query("INSERT INTO project_rates (project_id, valid_from, hourly_rate) VALUES (9999, '2026-01-01', 10)")).rejects.toThrow();
  });
});
