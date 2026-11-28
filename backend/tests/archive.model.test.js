const fs = require('fs');
const path = require('path');
const { createTestPool } = require('./helpers/testDb');

let mockPool;
jest.mock('../src/config/database', () => ({
  query: (...args) => mockPool.query(...args),
}));

const Customer = require('../src/models/Customer');
const Project = require('../src/models/Project');

let customer;
let project;

beforeEach(async () => {
  mockPool = createTestPool();
  customer = (await mockPool.query("INSERT INTO customers (name) VALUES ('Muster GmbH') RETURNING id")).rows[0];
  project = (await mockPool.query("INSERT INTO projects (customer_id, name) VALUES ($1, 'Website') RETURNING id", [customer.id])).rows[0];
});

describe('archiving a customer', () => {
  test('is active until it is archived', async () => {
    expect((await Customer.getById(customer.id)).archived_at).toBeNull();
    expect((await Customer.getAll())[0].archived_at).toBeNull();
  });

  test('sets archived_at, and restoring clears it again', async () => {
    const archived = await Customer.setArchived(customer.id, true);
    expect(archived.archived_at).toBeInstanceOf(Date);
    expect(archived.name).toBe('Muster GmbH');

    const restored = await Customer.setArchived(customer.id, false);
    expect(restored.archived_at).toBeNull();
  });

  test('keeps the first archived_at when it is archived again', async () => {
    const first = await Customer.setArchived(customer.id, true);
    await mockPool.query("UPDATE customers SET archived_at = '2020-01-01 00:00:00' WHERE id = $1", [customer.id]);

    const again = await Customer.setArchived(customer.id, true);

    expect(first.archived_at).toBeInstanceOf(Date);
    expect(again.archived_at.toISOString()).toBe('2020-01-01T00:00:00.000Z');
  });

  test('restoring an active customer changes nothing', async () => {
    expect((await Customer.setArchived(customer.id, false)).archived_at).toBeNull();
  });

  test('answers undefined for an unknown customer', async () => {
    expect(await Customer.setArchived(9999, true)).toBeUndefined();
  });

  test('leaves the projects and their own flag alone', async () => {
    await Customer.setArchived(customer.id, true);

    expect((await Project.getById(project.id)).archived_at).toBeNull();
  });
});

describe('archiving a project', () => {
  test('sets archived_at, and restoring clears it again', async () => {
    expect((await Project.getById(project.id)).archived_at).toBeNull();

    expect((await Project.setArchived(project.id, true)).archived_at).toBeInstanceOf(Date);
    expect((await Project.setArchived(project.id, false)).archived_at).toBeNull();
  });

  test('answers undefined for an unknown project', async () => {
    expect(await Project.setArchived(9999, true)).toBeUndefined();
  });

  test('keeps the name and the hourly rate', async () => {
    await mockPool.query('UPDATE projects SET hourly_rate = 95 WHERE id = $1', [project.id]);

    const archived = await Project.setArchived(project.id, true);

    expect(archived.name).toBe('Website');
    expect(Number(archived.hourly_rate)).toBe(95);
  });

  test('is listed with the customer and whether the customer is archived', async () => {
    expect((await Project.getAllWithCustomer())[0]).toMatchObject({ customer_name: 'Muster GmbH', customer_archived_at: null, archived_at: null });

    await Customer.setArchived(customer.id, true);

    expect((await Project.getAllWithCustomer())[0].customer_archived_at).toBeInstanceOf(Date);
    expect((await Project.getByCustomerId(customer.id))).toHaveLength(1);
  });
});

describe('Project.isArchived', () => {
  test('is false for an active project of an active customer', async () => {
    expect(await Project.isArchived(project.id)).toBe(false);
  });

  test('is true when the project is archived', async () => {
    await Project.setArchived(project.id, true);

    expect(await Project.isArchived(project.id)).toBe(true);
  });

  test('is true when the customer is archived, and false again when it is restored', async () => {
    await Customer.setArchived(customer.id, true);
    expect(await Project.isArchived(project.id)).toBe(true);

    await Customer.setArchived(customer.id, false);
    expect(await Project.isArchived(project.id)).toBe(false);
  });

  test('stays true after the customer is restored while the project itself is archived', async () => {
    await Project.setArchived(project.id, true);
    await Customer.setArchived(customer.id, true);
    await Customer.setArchived(customer.id, false);

    expect(await Project.isArchived(project.id)).toBe(true);
  });

  test('is undefined for an unknown project', async () => {
    expect(await Project.isArchived(9999)).toBeUndefined();
  });
});

describe('the migration', () => {
  test('leaves existing rows active', async () => {
    const rows = await mockPool.query('SELECT archived_at FROM customers UNION ALL SELECT archived_at FROM projects');

    expect(rows.rows.every((row) => row.archived_at === null)).toBe(true);
  });

  test('can run again without an error, and keeps the archived rows archived', async () => {
    await Customer.setArchived(customer.id, true);
    const sql = fs.readFileSync(path.join(__dirname, '..', 'migrations', '019_archive.sql'), 'utf8');

    await mockPool.query(sql);

    expect((await Customer.getById(customer.id)).archived_at).not.toBeNull();
  });
});
