jest.mock('../src/models/Customer');
jest.mock('../src/models/Project');
jest.mock('../src/models/TimeEntry');

const Customer = require('../src/models/Customer');
const Project = require('../src/models/Project');
const TimeEntry = require('../src/models/TimeEntry');
const customers = require('../src/controllers/customerController');
const projects = require('../src/controllers/projectController');

function mockResponse() {
  const res = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res;
}

async function call(handler, req) {
  const res = mockResponse();
  await handler(req, res);
  return res;
}

beforeEach(() => {
  jest.resetAllMocks();
});

describe('customerController', () => {
  test('update answers 404 for an unknown customer', async () => {
    Customer.update.mockResolvedValue(undefined);
    const res = await call(customers.update, { params: { id: '9' }, body: { name: 'Neu' } });
    expect(res.status).toHaveBeenCalledWith(404);
  });

  test('update saves name and email', async () => {
    Customer.update.mockResolvedValue({ id: 1, name: 'Neu', email: 'a@b.de' });
    const res = await call(customers.update, { params: { id: '1' }, body: { name: 'Neu', email: 'a@b.de' } });
    expect(Customer.update).toHaveBeenCalledWith('1', 'Neu', 'a@b.de', undefined, undefined, {}, undefined);
    expect(res.json).toHaveBeenCalledWith({ id: 1, name: 'Neu', email: 'a@b.de' });
  });

  describe('the details for invoices of a customer', () => {
    test.each([
      [{ address: 'Musterweg 1\n12345 Beispielstadt', taxId: 'DE123456789' }, { address: 'Musterweg 1\n12345 Beispielstadt', taxId: 'DE123456789' }],
      [{ address: null, taxId: null }, { address: null, taxId: null }],
      [{ taxId: 'DE1' }, { taxId: 'DE1' }],
      [{ address: 'x'.repeat(300) }, { address: 'x'.repeat(300) }],
      [{ address: '1\n2\n3\n4\n5\n6' }, { address: '1\n2\n3\n4\n5\n6' }],
    ])('create and update save %j', async (body, details) => {
      Customer.create.mockResolvedValue({ id: 1 });
      Customer.update.mockResolvedValue({ id: 1 });

      await call(customers.create, { body: { name: 'Neu', ...body } });
      await call(customers.update, { params: { id: '1' }, body: { name: 'Neu', ...body } });

      expect(Customer.create).toHaveBeenCalledWith('Neu', null, undefined, undefined, details, undefined);
      expect(Customer.update).toHaveBeenCalledWith('1', 'Neu', null, undefined, undefined, details, undefined);
    });

    test.each([
      ['address', ''], ['address', ' x'], ['address', 'x '], ['address', 'x'.repeat(301)], ['address', '1\n2\n3\n4\n5\n6\n7'], ['address', 'a\tb'],
      ['address', 5], ['address', undefined], ['address', ['a']], ['address', {}],
      ['taxId', ''], ['taxId', ' DE1'], ['taxId', 'x'.repeat(31)], ['taxId', 'a\nb'], ['taxId', 5], ['taxId', undefined], ['taxId', true],
    ])('rejects %s %j with 400 and saves nothing', async (name, value) => {
      const created = await call(customers.create, { body: { name: 'Neu', [name]: value } });
      const updated = await call(customers.update, { params: { id: '1' }, body: { name: 'Neu', [name]: value } });

      for (const res of [created, updated]) {
        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({ error: expect.stringContaining(name) });
      }
      expect(Customer.create).not.toHaveBeenCalled();
      expect(Customer.update).not.toHaveBeenCalled();
    });
  });

  describe('the report language of a customer', () => {
    test.each([['de'], ['en'], [null]])('create saves %j', async (language) => {
      Customer.create.mockResolvedValue({ id: 1 });
      const res = await call(customers.create, { body: { name: 'Neu', reportLanguage: language } });

      expect(Customer.create).toHaveBeenCalledWith('Neu', null, undefined, language, {}, undefined);
      expect(res.status).toHaveBeenCalledWith(201);
    });

    test('create without the field leaves the language to the model (the language of the app)', async () => {
      Customer.create.mockResolvedValue({ id: 1 });
      await call(customers.create, { body: { name: 'Neu' } });

      expect(Customer.create).toHaveBeenCalledWith('Neu', null, undefined, undefined, {}, undefined);
    });

    test.each([['de'], ['en'], [null]])('update saves %j', async (language) => {
      Customer.update.mockResolvedValue({ id: 1 });
      await call(customers.update, { params: { id: '1' }, body: { name: 'Neu', reportLanguage: language } });

      expect(Customer.update).toHaveBeenCalledWith('1', 'Neu', null, undefined, language, {}, undefined);
    });

    test('update without the field keeps the stored language', async () => {
      Customer.update.mockResolvedValue({ id: 1 });
      await call(customers.update, { params: { id: '1' }, body: { name: 'Neu' } });

      expect(Customer.update).toHaveBeenCalledWith('1', 'Neu', null, undefined, undefined, {}, undefined);
    });

    test('language and rounding rule can be sent together', async () => {
      Customer.update.mockResolvedValue({ id: 1 });
      await call(customers.update, { params: { id: '1' }, body: { name: 'Neu', roundingMinutes: 15, roundingDirection: 'up', reportLanguage: 'en' } });

      expect(Customer.update).toHaveBeenCalledWith('1', 'Neu', null, { minutes: 15, direction: 'up' }, 'en', {}, undefined);
    });

    test.each([['fr'], ['EN'], [''], [1], [true], [['en']], [undefined]])('rejects %j with 400 and saves nothing', async (language) => {
      const created = await call(customers.create, { body: { name: 'Neu', reportLanguage: language } });
      const updated = await call(customers.update, { params: { id: '1' }, body: { name: 'Neu', reportLanguage: language } });

      for (const res of [created, updated]) {
        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({ error: expect.stringContaining('reportLanguage') });
      }
      expect(Customer.create).not.toHaveBeenCalled();
      expect(Customer.update).not.toHaveBeenCalled();
    });

    test('an invalid rounding rule is still refused first, with its own message', async () => {
      const res = await call(customers.create, { body: { name: 'Neu', roundingMinutes: 20, roundingDirection: 'up', reportLanguage: 'fr' } });

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ error: expect.stringContaining('roundingMinutes') });
    });
  });

  describe('the rounding rule of a customer', () => {
    const own = { roundingMinutes: 15, roundingDirection: 'nearest' };

    test('create saves an own rule', async () => {
      Customer.create.mockResolvedValue({ id: 1 });
      const res = await call(customers.create, { body: { name: 'Neu', ...own } });

      expect(Customer.create).toHaveBeenCalledWith('Neu', null, { minutes: 15, direction: 'nearest' }, undefined, {}, undefined);
      expect(res.status).toHaveBeenCalledWith(201);
    });

    test('create without the fields uses the global setting', async () => {
      Customer.create.mockResolvedValue({ id: 1 });
      await call(customers.create, { body: { name: 'Neu' } });

      expect(Customer.create).toHaveBeenCalledWith('Neu', null, undefined, undefined, {}, undefined);
    });

    test('create with both fields null uses the global setting explicitly', async () => {
      Customer.create.mockResolvedValue({ id: 1 });
      await call(customers.create, { body: { name: 'Neu', roundingMinutes: null, roundingDirection: null } });

      expect(Customer.create).toHaveBeenCalledWith('Neu', null, null, undefined, {}, undefined);
    });

    test.each([[0, 'up'], [5, 'up'], [10, 'nearest'], [30, 'up'], [60, 'nearest']])('update saves the rule %s minutes, %s', async (minutes, direction) => {
      Customer.update.mockResolvedValue({ id: 1 });
      await call(customers.update, { params: { id: '1' }, body: { name: 'Neu', roundingMinutes: minutes, roundingDirection: direction } });

      expect(Customer.update).toHaveBeenCalledWith('1', 'Neu', null, { minutes, direction }, undefined, {}, undefined);
    });

    test('update with both fields null removes the own rule', async () => {
      Customer.update.mockResolvedValue({ id: 1 });
      await call(customers.update, { params: { id: '1' }, body: { name: 'Neu', roundingMinutes: null, roundingDirection: null } });

      expect(Customer.update).toHaveBeenCalledWith('1', 'Neu', null, null, undefined, {}, undefined);
    });

    test.each([
      [{ roundingMinutes: 20, roundingDirection: 'up' }],
      [{ roundingMinutes: -15, roundingDirection: 'up' }],
      [{ roundingMinutes: '15', roundingDirection: 'up' }],
      [{ roundingMinutes: 15, roundingDirection: 'down' }],
      [{ roundingMinutes: 15, roundingDirection: null }],
      [{ roundingMinutes: null, roundingDirection: 'up' }],
      [{ roundingMinutes: 15 }],
      [{ roundingDirection: 'up' }],
      [{ roundingMinutes: undefined, roundingDirection: 'up' }],
      [{ roundingMinutes: true, roundingDirection: 'up' }],
      [{ roundingMinutes: [15], roundingDirection: ['up'] }],
    ])('rejects %j with 400 and saves nothing, on create and update', async (rule) => {
      const created = await call(customers.create, { body: { name: 'Neu', ...rule } });
      const updated = await call(customers.update, { params: { id: '1' }, body: { name: 'Neu', ...rule } });

      expect(created.status).toHaveBeenCalledWith(400);
      expect(updated.status).toHaveBeenCalledWith(400);
      expect(created.json.mock.calls[0][0].error).toMatch(/roundingMinutes and roundingDirection/);
      expect(Customer.create).not.toHaveBeenCalled();
      expect(Customer.update).not.toHaveBeenCalled();
    });
  });

  describe('the billable unit of a customer', () => {
    test.each([[null], [0], [30], [60]])('create and update save %j', async (minutes) => {
      Customer.create.mockResolvedValue({ id: 1 });
      Customer.update.mockResolvedValue({ id: 1 });

      const created = await call(customers.create, { body: { name: 'Neu', billableUnitMinutes: minutes } });
      await call(customers.update, { params: { id: '1' }, body: { name: 'Neu', billableUnitMinutes: minutes } });

      expect(created.status).toHaveBeenCalledWith(201);
      expect(Customer.create).toHaveBeenCalledWith('Neu', null, undefined, undefined, {}, minutes);
      expect(Customer.update).toHaveBeenCalledWith('1', 'Neu', null, undefined, undefined, {}, minutes);
    });

    test('a body without the key keeps the stored unit (undefined)', async () => {
      Customer.update.mockResolvedValue({ id: 1 });
      await call(customers.update, { params: { id: '1' }, body: { name: 'Neu', roundingMinutes: 15, roundingDirection: 'up' } });

      expect(Customer.update.mock.calls[0][6]).toBeUndefined();
    });

    test.each([[15], [45], [-30], ['30'], [true], [30.5], [[30]], [{}]])('rejects %j with 400 and saves nothing', async (minutes) => {
      const body = { name: 'Neu', billableUnitMinutes: minutes };
      const created = await call(customers.create, { body });
      const updated = await call(customers.update, { params: { id: '1' }, body });

      expect(created.status).toHaveBeenCalledWith(400);
      expect(updated.status).toHaveBeenCalledWith(400);
      expect(created.json).toHaveBeenCalledWith({ error: expect.stringContaining('billableUnitMinutes') });
      expect(Customer.create).not.toHaveBeenCalled();
      expect(Customer.update).not.toHaveBeenCalled();
    });

    test('can be sent together with the rounding rule and the language', async () => {
      Customer.update.mockResolvedValue({ id: 1 });
      await call(customers.update, { params: { id: '1' }, body: { name: 'Neu', roundingMinutes: 15, roundingDirection: 'up', reportLanguage: 'en', billableUnitMinutes: 60 } });

      expect(Customer.update).toHaveBeenCalledWith('1', 'Neu', null, { minutes: 15, direction: 'up' }, 'en', {}, 60);
    });
  });

  test('delete refuses while a timer of the customer runs', async () => {
    TimeEntry.getActive.mockResolvedValue({ id: 5, customer_id: 1, project_id: 3 });
    const res = await call(customers.delete, { params: { id: '1' } });
    expect(res.status).toHaveBeenCalledWith(409);
    expect(Customer.delete).not.toHaveBeenCalled();
  });

  test('delete works while a timer of another customer runs', async () => {
    TimeEntry.getActive.mockResolvedValue({ id: 5, customer_id: 2, project_id: 7 });
    Customer.delete.mockResolvedValue({ id: 1 });
    const res = await call(customers.delete, { params: { id: '1' } });
    expect(res.json).toHaveBeenCalledWith({ id: 1 });
  });

  test('delete answers 404 for an unknown customer', async () => {
    TimeEntry.getActive.mockResolvedValue(undefined);
    Customer.delete.mockResolvedValue(undefined);
    const res = await call(customers.delete, { params: { id: '9' } });
    expect(res.status).toHaveBeenCalledWith(404);
  });
});

describe('projectController', () => {
  test.each([[-1], ['abc'], ['']])('refuses the hourly rate %p', async (hourlyRate) => {
    const created = await call(projects.create, { body: { customerId: 1, name: 'Web', hourlyRate } });
    const updated = await call(projects.update, { params: { id: '3' }, body: { name: 'Web', hourlyRate } });
    expect(created.status).toHaveBeenCalledWith(400);
    expect(updated.status).toHaveBeenCalledWith(400);
    expect(Project.create).not.toHaveBeenCalled();
    expect(Project.update).not.toHaveBeenCalled();
  });

  test('create answers 400 for a customer that does not exist', async () => {
    Customer.getById.mockResolvedValue(undefined);
    const res = await call(projects.create, { body: { customerId: 99, name: 'Web', hourlyRate: 80 } });
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: 'Customer not found' });
    expect(Project.create).not.toHaveBeenCalled();
  });

  test.each([['abc'], ['1e0'], [true], [99999999999]])('create answers 400 without a lookup for the customerId %p', async (customerId) => {
    const res = await call(projects.create, { body: { customerId, name: 'Web' } });
    expect(res.status).toHaveBeenCalledWith(400);
    expect(Customer.getById).not.toHaveBeenCalled();
    expect(Project.create).not.toHaveBeenCalled();
  });

  test('create saves the project for an existing customer', async () => {
    Customer.getById.mockResolvedValue({ id: 1 });
    Project.create.mockResolvedValue({ id: 3 });
    const res = await call(projects.create, { body: { customerId: 1, name: 'Web' } });
    expect(Project.create).toHaveBeenCalledWith(1, 'Web', 0);
    expect(res.status).toHaveBeenCalledWith(201);
  });

  test('update passes a missing rate on, so the stored one is kept', async () => {
    Project.update.mockResolvedValue({ id: 3 });
    await call(projects.update, { params: { id: '3' }, body: { name: 'Web' } });
    expect(Project.update).toHaveBeenCalledWith('3', 'Web', undefined);
  });

  test('update answers 404 for an unknown project', async () => {
    Project.update.mockResolvedValue(undefined);
    const res = await call(projects.update, { params: { id: '9' }, body: { name: 'Web', hourlyRate: 80 } });
    expect(res.status).toHaveBeenCalledWith(404);
  });

  test('delete refuses while the project\'s timer runs', async () => {
    TimeEntry.getActive.mockResolvedValue({ id: 5, customer_id: 1, project_id: 3 });
    const res = await call(projects.delete, { params: { id: '3' } });
    expect(res.status).toHaveBeenCalledWith(409);
    expect(Project.delete).not.toHaveBeenCalled();
  });

  test('delete answers 404 for an unknown project', async () => {
    TimeEntry.getActive.mockResolvedValue(undefined);
    Project.delete.mockResolvedValue(undefined);
    const res = await call(projects.delete, { params: { id: '9' } });
    expect(res.status).toHaveBeenCalledWith(404);
  });
});
