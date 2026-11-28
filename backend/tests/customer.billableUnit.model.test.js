const fs = require('fs');
const path = require('path');
const { createTestPool } = require('./helpers/testDb');
const { BILLABLE_UNITS } = require('../src/utils/billableUnit');

let mockPool;
jest.mock('../src/config/database', () => ({
  query: (...args) => mockPool.query(...args),
}));

const Customer = require('../src/models/Customer');

const migration = fs.readFileSync(path.join(__dirname, '..', 'migrations', '021_customer_billable_unit.sql'), 'utf8');
const unit = async (id) => (await Customer.getById(id)).billable_unit_minutes;

describe('Customer billable unit', () => {
  beforeEach(() => {
    mockPool = createTestPool();
  });

  test('a customer uses the global setting by default: billable_unit_minutes is null', async () => {
    const customer = await Customer.create('Muster', null);

    expect(customer.billable_unit_minutes).toBeNull();
    expect(await unit(customer.id)).toBeNull();
  });

  test('an existing customer (a row without the column set) stays on the global setting', async () => {
    await mockPool.query("INSERT INTO customers (name) VALUES ('Alt')");

    expect((await Customer.getAll()).map((c) => c.billable_unit_minutes)).toEqual([null]);
  });

  test.each([[0], [30], [60]])('create saves the unit %s', async (minutes) => {
    const customer = await Customer.create('Muster', null, undefined, undefined, undefined, minutes);

    expect(customer.billable_unit_minutes).toBe(minutes);
    expect(await unit(customer.id)).toBe(minutes);
  });

  test('create with null means the global setting', async () => {
    expect((await Customer.create('Muster', null, undefined, undefined, undefined, null)).billable_unit_minutes).toBeNull();
  });

  test('update sets, changes, sets to no unit and sets back to the global setting with null', async () => {
    const { id } = await Customer.create('Muster', null);

    expect((await Customer.update(id, 'Muster', null, undefined, undefined, undefined, 30)).billable_unit_minutes).toBe(30);
    expect((await Customer.update(id, 'Muster', null, undefined, undefined, undefined, 60)).billable_unit_minutes).toBe(60);
    expect((await Customer.update(id, 'Muster', null, undefined, undefined, undefined, 0)).billable_unit_minutes).toBe(0);
    expect((await Customer.update(id, 'Muster', null, undefined, undefined, undefined, null)).billable_unit_minutes).toBeNull();
  });

  test('update without a unit keeps the stored one, also 0', async () => {
    const { id } = await Customer.create('Muster', null, undefined, undefined, undefined, 0);

    const updated = await Customer.update(id, 'Neu', 'x@y.de', undefined, undefined, undefined, undefined);

    expect(updated).toMatchObject({ name: 'Neu', email: 'x@y.de', billable_unit_minutes: 0 });
  });

  test('the unit is saved independently of rounding, language and invoice details', async () => {
    const { id } = await Customer.create('Muster', null, { minutes: 15, direction: 'up' }, 'en', { address: 'Weg 1', taxId: 'DE1' }, 30);

    const rest = await Customer.update(id, 'Muster', null, null, null, { address: null, taxId: null }, undefined);
    expect(rest).toMatchObject({ rounding_minutes: null, report_language: null, address: null, tax_id: null, billable_unit_minutes: 30 });

    const onlyUnit = await Customer.update(id, 'Muster', null, undefined, undefined, undefined, 60);
    expect(onlyUnit).toMatchObject({ rounding_minutes: null, report_language: null, billable_unit_minutes: 60 });
  });

  test('update of one customer leaves another one alone', async () => {
    const a = await Customer.create('A', null, undefined, undefined, undefined, 60);
    const b = await Customer.create('B', null);

    await Customer.update(b.id, 'B', null, undefined, undefined, undefined, 30);

    expect(await unit(a.id)).toBe(60);
  });

  test('update refuses an invalid unit and keeps the customer as it was', async () => {
    const { id } = await Customer.create('Muster', null, undefined, undefined, undefined, 30);

    await expect(Customer.update(id, 'Neu', null, undefined, undefined, undefined, 45)).rejects.toThrow();

    expect(await Customer.getById(id)).toMatchObject({ name: 'Muster', billable_unit_minutes: 30 });
  });

  test('update of a customer that does not exist answers nothing', async () => {
    expect(await Customer.update(999, 'Muster', null, undefined, undefined, undefined, 30)).toBeUndefined();
  });

  test.each([[15], [45], [-30], [90]])('the database refuses the unit %s', async (minutes) => {
    await expect(Customer.create('Muster', null, undefined, undefined, undefined, minutes)).rejects.toThrow();
  });

  test('the units the database accepts are exactly BILLABLE_UNITS (null is allowed besides)', async () => {
    const accepted = [];
    for (let minutes = -5; minutes <= 180; minutes++) {
      try {
        await mockPool.query('INSERT INTO customers (name, billable_unit_minutes) VALUES ($1, $2)', ['X', minutes]);
        accepted.push(minutes);
      } catch {
        // refused by the check
      }
    }

    expect(accepted).toEqual(BILLABLE_UNITS);
    await expect(mockPool.query('INSERT INTO customers (name, billable_unit_minutes) VALUES ($1, NULL)', ['Y'])).resolves.toBeDefined();
  });

  test('migration 021 can run twice and keeps the saved units', async () => {
    const own = await Customer.create('Eigen', null, undefined, undefined, undefined, 60);
    const none = await Customer.create('Ohne', null, undefined, undefined, undefined, 0);
    const global = await Customer.create('Global', null);

    await mockPool.query(migration);
    await mockPool.query(migration);

    expect([await unit(own.id), await unit(none.id), await unit(global.id)]).toEqual([60, 0, null]);
    await expect(Customer.create('Y', null, undefined, undefined, undefined, 45)).rejects.toThrow();
  });

  test('migration 021 on a table without the column keeps the existing customers on the global setting', async () => {
    // Postgres drops a column's check with it; pg-mem keeps it, so it goes first
    await mockPool.query('ALTER TABLE customers DROP CONSTRAINT IF EXISTS customers_billable_unit_minutes_check');
    await mockPool.query('ALTER TABLE customers DROP COLUMN billable_unit_minutes');
    const { id } = (await mockPool.query("INSERT INTO customers (name, email) VALUES ('Alt', 'a@b.de') RETURNING id")).rows[0];

    await mockPool.query(migration);

    const customer = await Customer.getById(id);
    expect([customer.name, customer.email]).toEqual(['Alt', 'a@b.de']);
    // Postgres gives the old row NULL; pg-mem may leave it undefined. Both mean "global setting" (unitOfCustomer uses ??)
    expect(customer.billable_unit_minutes ?? null).toBeNull();
    await expect(Customer.create('Y', null, undefined, undefined, undefined, 45)).rejects.toThrow();
  });
});
