const { createTestPool } = require('./helpers/testDb');

let mockPool;
jest.mock('../src/config/database', () => ({
  query: (...args) => mockPool.query(...args),
}));

const Project = require('../src/models/Project');

describe('Project.update', () => {
  let project;

  beforeEach(async () => {
    mockPool = createTestPool();
    const customer = await mockPool.query("INSERT INTO customers (name) VALUES ('Kunde') RETURNING id");
    project = await Project.create(customer.rows[0].id, 'Website', 80);
  });

  test('keeps the hourly rate when none is given', async () => {
    const updated = await Project.update(project.id, 'Neue Website');
    expect(updated.name).toBe('Neue Website');
    expect(Number(updated.hourly_rate)).toBe(80);
  });

  test('changes the hourly rate, including to 0', async () => {
    expect(Number((await Project.update(project.id, 'Website', 95.5)).hourly_rate)).toBe(95.5);
    expect(Number((await Project.update(project.id, 'Website', 0)).hourly_rate)).toBe(0);
  });

  test('returns undefined for an unknown project', async () => {
    expect(await Project.update(9999, 'Website', 80)).toBeUndefined();
  });
});

describe('Project.getAllWithCustomer', () => {
  beforeEach(() => {
    mockPool = createTestPool();
  });

  test('returns all projects with their customer, ordered by customer and project', async () => {
    const berger = await mockPool.query("INSERT INTO customers (name) VALUES ('Berger') RETURNING id");
    const anders = await mockPool.query("INSERT INTO customers (name) VALUES ('Anders') RETURNING id");
    await Project.create(berger.rows[0].id, 'Website', 85);
    await Project.create(anders.rows[0].id, 'Shop', 90);
    await Project.create(anders.rows[0].id, 'App', 95);

    const projects = await Project.getAllWithCustomer();

    expect(projects.map((p) => `${p.customer_name} · ${p.name}`)).toEqual(['Anders · App', 'Anders · Shop', 'Berger · Website']);
  });
});

describe('the budget of a project', () => {
  let customerId;

  beforeEach(async () => {
    mockPool = createTestPool();
    customerId = (await mockPool.query("INSERT INTO customers (name) VALUES ('Kunde') RETURNING id")).rows[0].id;
  });

  test('a project has no budget unless one is given', async () => {
    const project = await Project.create(customerId, 'Website', 80);

    expect(project).toMatchObject({ budget_hours: null, budget_amount: null });
  });

  test('is stored on create, as hours or as an amount', async () => {
    const hours = await Project.create(customerId, 'A', 80, { hours: 40, amount: null });
    const amount = await Project.create(customerId, 'B', 80, { amount: 3000.5 });

    expect(Number(hours.budget_hours)).toBe(40);
    expect(hours.budget_amount).toBeNull();
    expect(amount.budget_hours).toBeNull();
    expect(Number(amount.budget_amount)).toBe(3000.5);
    expect((await Project.getByCustomerId(customerId)).map((p) => [p.name, p.budget_hours === null])).toEqual([['A', false], ['B', true]]);
  });

  test('update replaces the budget as a whole, and keeps it when none is given', async () => {
    const project = await Project.create(customerId, 'Website', 80, { hours: 40 });

    expect(Number((await Project.update(project.id, 'Neu', 80)).budget_hours)).toBe(40);
    const switched = await Project.update(project.id, 'Neu', 80, undefined, { hours: null, amount: 900 });
    expect(switched.budget_hours).toBeNull();
    expect(Number(switched.budget_amount)).toBe(900);
    const cleared = await Project.update(project.id, 'Neu', 80, undefined, { hours: null, amount: null });
    expect(cleared).toMatchObject({ budget_hours: null, budget_amount: null });
  });

  test('the database refuses a budget of 0 and both sides at once', async () => {
    await expect(Project.create(customerId, 'X', 80, { hours: 0 })).rejects.toThrow();
    await expect(Project.create(customerId, 'X', 80, { hours: 5, amount: 5 })).rejects.toThrow();
  });
});
