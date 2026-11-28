jest.mock('../src/models/Customer');
jest.mock('../src/models/Project');
jest.mock('../src/models/TimeEntry');
jest.mock('../src/models/ProjectRate');
jest.mock('../src/models/ReportStatus');

const Customer = require('../src/models/Customer');
const Project = require('../src/models/Project');
const TimeEntry = require('../src/models/TimeEntry');
const ProjectRate = require('../src/models/ProjectRate');
const ReportStatus = require('../src/models/ReportStatus');
const { currentMonth } = require('../src/utils/period');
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
    expect(Project.create).toHaveBeenCalledWith(1, 'Web', 0, undefined);
    expect(res.status).toHaveBeenCalledWith(201);
  });

  test('update passes a missing rate on, so the stored one is kept', async () => {
    Project.update.mockResolvedValue({ id: 3 });
    await call(projects.update, { params: { id: '3' }, body: { name: 'Web' } });
    expect(Project.update).toHaveBeenCalledWith('3', 'Web', undefined, expect.stringMatching(/^\d{4}-\d{2}-01$/), undefined);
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

describe('projectController: the month a changed rate applies from', () => {
  const update = (body) => call(projects.update, { params: { id: '3' }, body: { name: 'Web', hourlyRate: 95, ...body } });

  beforeEach(() => {
    Project.update.mockResolvedValue({ id: 3 });
  });

  test('is the current month without a validFrom (also null)', async () => {
    await update({});
    await update({ validFrom: null });

    expect(Project.update).toHaveBeenNthCalledWith(1, '3', 'Web', 95, `${currentMonth()}-01`, undefined);
    expect(Project.update).toHaveBeenNthCalledWith(2, '3', 'Web', 95, `${currentMonth()}-01`, undefined);
  });

  test.each([['2026-11', '2026-11-01'], ['2027-01', '2027-01-01'], ['2026-12', '2026-12-01']])(
    'takes the month %s and passes %s on',
    async (validFrom, month) => {
      const res = await update({ validFrom });

      expect(Project.update).toHaveBeenCalledWith('3', 'Web', 95, month, undefined);
      expect(res.status).not.toHaveBeenCalled();
    }
  );

  test.each([
    ['2026-11-01'], ['2026-13'], ['2026-00'], ['1969-12'], ['1970-01'], ['2101-01'], ['2026-1'], ['26-11'], [' 2026-11'], ['2026-11 '], ['november'], [''],
    [202611], [true], [{}], [['2026-11']], [0],
  ])('answers 400 for validFrom %j and changes nothing', async (validFrom) => {
    const res = await update({ validFrom });

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: 'validFrom must be a month as YYYY-MM' });
    expect(Project.update).not.toHaveBeenCalled();
  });

  test('a rename without a rate still passes the month on', async () => {
    await call(projects.update, { params: { id: '3' }, body: { name: 'Neu', validFrom: '2026-05' } });

    expect(Project.update).toHaveBeenCalledWith('3', 'Neu', undefined, '2026-05-01', undefined);
  });

  test('the name and the rate are checked before the month', async () => {
    const noName = await call(projects.update, { params: { id: '3' }, body: { name: '', validFrom: 'x' } });
    const badRate = await update({ hourlyRate: -1, validFrom: 'x' });

    expect(noName.json).toHaveBeenCalledWith({ error: 'Name is required' });
    expect(badRate.json).toHaveBeenCalledWith({ error: 'hourlyRate must be a number of at least 0' });
  });

  test('answers 500 when the database fails', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    Project.update.mockRejectedValue(new Error('db down'));

    const res = await update({ validFrom: '2026-05' });

    expect(res.status).toHaveBeenCalledWith(500);
    console.error.mockRestore();
  });
});

describe('projectController.update: the sent reports a changed rate reaches', () => {
  const update = (body) => call(projects.update, { params: { id: '3' }, body: { name: 'Web', hourlyRate: 95, validFrom: '2026-09', ...body } });
  const sent = (customer_id, year, month, status = 'sent') => ({ customer_id, year, month, status });

  beforeEach(() => {
    Project.update.mockResolvedValue({ id: 3, customer_id: 1, name: 'Web' });
    ProjectRate.effectiveAt.mockResolvedValue('80.00');
    ProjectRate.forProject.mockResolvedValue([{ valid_from: '2026-09-01', hourly_rate: '95.00' }]);
    TimeEntry.startTimesOfProject.mockResolvedValue([new Date('2026-10-05T08:00:00Z')]);
    ReportStatus.list.mockResolvedValue([sent(1, 2026, 10)]);
  });

  test('adds sentReports to the project when the rate changed and a sent month has entries', async () => {
    const res = await update({});

    expect(res.json).toHaveBeenCalledWith({ id: 3, customer_id: 1, name: 'Web', sentReports: [{ year: 2026, month: 10 }] });
  });

  test('looks up the rate valid in the month before saving it', async () => {
    await update({});

    expect(ProjectRate.effectiveAt).toHaveBeenCalledWith('3', '2026-09-01');
    expect(ProjectRate.effectiveAt.mock.invocationCallOrder[0]).toBeLessThan(Project.update.mock.invocationCallOrder[0]);
  });

  test.each([['95.00', 95], ['95', 95.0], ['80.50', 80.5]])('answers the project only when the rate stays %s', async (before, rate) => {
    ProjectRate.effectiveAt.mockResolvedValue(before);

    const res = await update({ hourlyRate: rate });

    expect(res.json).toHaveBeenCalledWith({ id: 3, customer_id: 1, name: 'Web' });
    expect(ReportStatus.list).not.toHaveBeenCalled();
  });

  test('answers the project only when the rate changed but no sent report is reached', async () => {
    ReportStatus.list.mockResolvedValue([sent(1, 2026, 11)]);

    const res = await update({});

    expect(res.json).toHaveBeenCalledWith({ id: 3, customer_id: 1, name: 'Web' });
  });

  test('without a rate it looks up nothing and answers the project', async () => {
    const res = await call(projects.update, { params: { id: '3' }, body: { name: 'Neu', validFrom: '2026-09' } });

    expect(res.json).toHaveBeenCalledWith({ id: 3, customer_id: 1, name: 'Web' });
    expect(ProjectRate.effectiveAt).not.toHaveBeenCalled();
    expect(ProjectRate.forProject).not.toHaveBeenCalled();
    expect(TimeEntry.startTimesOfProject).not.toHaveBeenCalled();
    expect(ReportStatus.list).not.toHaveBeenCalled();
  });

  test('a rate of null counts as no rate', async () => {
    await update({ hourlyRate: null });

    expect(ProjectRate.effectiveAt).not.toHaveBeenCalled();
    expect(ReportStatus.list).not.toHaveBeenCalled();
  });

  test('a project without a rate before counts as unchanged (nothing to compare with)', async () => {
    ProjectRate.effectiveAt.mockResolvedValue(undefined);

    const res = await update({});

    expect(res.json).toHaveBeenCalledWith({ id: 3, customer_id: 1, name: 'Web' });
  });

  test('a rate of 0 against 80 counts as changed', async () => {
    const res = await update({ hourlyRate: 0 });

    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ sentReports: [{ year: 2026, month: 10 }] }));
  });

  test('ignores the sent reports of other customers', async () => {
    ReportStatus.list.mockResolvedValue([sent(2, 2026, 10)]);

    const res = await update({});

    expect(res.json).toHaveBeenCalledWith({ id: 3, customer_id: 1, name: 'Web' });
  });

  test('ignores reports that are draft or ready', async () => {
    ReportStatus.list.mockResolvedValue([sent(1, 2026, 10, 'draft'), sent(1, 2026, 10, 'ready')]);

    const res = await update({});

    expect(res.json).toHaveBeenCalledWith({ id: 3, customer_id: 1, name: 'Web' });
  });

  test('lists the months oldest first', async () => {
    TimeEntry.startTimesOfProject.mockResolvedValue([new Date('2026-11-05T08:00:00Z'), new Date('2026-10-05T08:00:00Z')]);
    ReportStatus.list.mockResolvedValue([sent(1, 2026, 11), sent(1, 2026, 10)]);

    const res = await update({});

    expect(res.json.mock.calls[0][0].sentReports).toEqual([{ year: 2026, month: 10 }, { year: 2026, month: 11 }]);
  });

  test('a later rate of the project ends the range', async () => {
    ProjectRate.forProject.mockResolvedValue([{ valid_from: '2026-09-01' }, { valid_from: '2026-11-01' }]);
    ReportStatus.list.mockResolvedValue([sent(1, 2026, 10), sent(1, 2026, 11)]);
    TimeEntry.startTimesOfProject.mockResolvedValue([new Date('2026-10-05T08:00:00Z'), new Date('2026-11-05T08:00:00Z')]);

    const res = await update({});

    expect(res.json.mock.calls[0][0].sentReports).toEqual([{ year: 2026, month: 10 }]);
  });

  test('passes the time zone on: the month of an entry follows it', async () => {
    TimeEntry.startTimesOfProject.mockResolvedValue([new Date('2026-10-31T23:30:00Z')]);
    ReportStatus.list.mockResolvedValue([sent(1, 2026, 10)]);

    const utc = await update({});
    const berlin = await update({ tz: 'Europe/Berlin' });

    expect(utc.json.mock.calls[0][0].sentReports).toEqual([{ year: 2026, month: 10 }]);
    expect(berlin.json).toHaveBeenCalledWith({ id: 3, customer_id: 1, name: 'Web' });
  });

  test('reads the entries from one day before the month starts', async () => {
    await update({ validFrom: '2026-09' });

    expect(TimeEntry.startTimesOfProject).toHaveBeenCalledWith(3, '2026-08-31T00:00:00.000Z');
  });

  test('the day before works across a year boundary', async () => {
    await update({ validFrom: '2027-01' });

    expect(TimeEntry.startTimesOfProject).toHaveBeenCalledWith(3, '2026-12-31T00:00:00.000Z');
  });

  test('answers 404 for an unknown project without looking for reports', async () => {
    Project.update.mockResolvedValue(undefined);

    const res = await update({});

    expect(res.status).toHaveBeenCalledWith(404);
    expect(ReportStatus.list).not.toHaveBeenCalled();
  });

  test('answers 500 when the lookup of the sent reports fails', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    ReportStatus.list.mockRejectedValue(new Error('db down'));

    const res = await update({});

    expect(res.status).toHaveBeenCalledWith(500);
    console.error.mockRestore();
  });
});

describe('projectController.getRates', () => {
  test('answers the history newest first as validFrom and hourlyRate', async () => {
    Project.getById.mockResolvedValue({ id: 3 });
    ProjectRate.forProject.mockResolvedValue([
      { project_id: 3, valid_from: '2026-11-01', hourly_rate: '95.00' },
      { project_id: 3, valid_from: '1970-01-01', hourly_rate: '80.00' },
    ]);

    const res = await call(projects.getRates, { params: { id: '3' } });

    expect(ProjectRate.forProject).toHaveBeenCalledWith('3');
    expect(res.json).toHaveBeenCalledWith([
      { validFrom: '2026-11-01', hourlyRate: '95.00' },
      { validFrom: '1970-01-01', hourlyRate: '80.00' },
    ]);
  });

  test.each([['abc'], ['1e0'], ['-1'], ['99999999999'], ['1.5']])('answers 404 for the id %p without a lookup', async (id) => {
    const res = await call(projects.getRates, { params: { id } });

    expect(res.status).toHaveBeenCalledWith(404);
    expect(Project.getById).not.toHaveBeenCalled();
    expect(ProjectRate.forProject).not.toHaveBeenCalled();
  });

  test('answers 404 for a project that does not exist', async () => {
    Project.getById.mockResolvedValue(undefined);

    const res = await call(projects.getRates, { params: { id: '9' } });

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: 'Project not found' });
  });

  test('answers 500 when the database fails', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    Project.getById.mockResolvedValue({ id: 3 });
    ProjectRate.forProject.mockRejectedValue(new Error('db down'));

    const res = await call(projects.getRates, { params: { id: '3' } });

    expect(res.status).toHaveBeenCalledWith(500);
    console.error.mockRestore();
  });
});

describe('projectController: the budget', () => {
  const create = (body) => call(projects.create, { body: { customerId: 1, name: 'Web', ...body } });
  const update = (body) => call(projects.update, { params: { id: '3' }, body: { name: 'Web', ...body } });

  beforeEach(() => {
    Customer.getById.mockResolvedValue({ id: 1 });
    Project.create.mockResolvedValue({ id: 3 });
    Project.update.mockResolvedValue({ id: 3 });
  });

  test('create passes hours or an amount on, the other side null', async () => {
    await create({ budgetHours: 40 });
    await create({ budgetAmount: '3000.50' });

    expect(Project.create).toHaveBeenNthCalledWith(1, 1, 'Web', 0, { hours: 40, amount: null });
    expect(Project.create).toHaveBeenNthCalledWith(2, 1, 'Web', 0, { hours: null, amount: 3000.5 });
  });

  test('update keeps the budget when the body names neither side', async () => {
    await update({ hourlyRate: 80 });

    expect(Project.update.mock.calls[0][4]).toBeUndefined();
  });

  test.each([
    [{ budgetHours: null }, { hours: null, amount: null }],
    [{ budgetHours: '' , budgetAmount: '' }, { hours: null, amount: null }],
    [{ budgetAmount: 500 }, { hours: null, amount: 500 }],
    [{ budgetHours: 12.25, budgetAmount: null }, { hours: 12.25, amount: null }],
  ])('update with %j replaces the budget as a whole', async (body, budget) => {
    await update(body);

    expect(Project.update.mock.calls[0][4]).toEqual(budget);
  });

  test.each([
    [{ budgetHours: 0 }, 'budgetHours'],
    [{ budgetHours: -5 }, 'budgetHours'],
    [{ budgetHours: 'abc' }, 'budgetHours'],
    [{ budgetHours: '1e3' }, 'budgetHours'],
    [{ budgetHours: 1.234 }, 'budgetHours'],
    [{ budgetHours: 1000001 }, 'budgetHours'],
    [{ budgetAmount: 0 }, 'budgetAmount'],
    [{ budgetAmount: [5] }, 'budgetAmount'],
    [{ budgetAmount: true }, 'budgetAmount'],
  ])('answers 400 for %j', async (body, name) => {
    for (const request of [create, update]) {
      const res = await request(body);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json.mock.calls[0][0].error).toContain(name);
    }
    expect(Project.create).not.toHaveBeenCalled();
    expect(Project.update).not.toHaveBeenCalled();
  });

  test('answers 400 when hours and an amount are both set', async () => {
    const res = await update({ budgetHours: 10, budgetAmount: 100 });

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: 'Set either budgetHours or budgetAmount, not both' });
  });
});

describe('projectController.getBudgetUse', () => {
  test('answers 500 when the database fails', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    Project.getByCustomerId.mockRejectedValue(new Error('db down'));

    const res = await call(projects.getBudgetUse, { params: { customerId: '1' }, query: {} });

    expect(res.status).toHaveBeenCalledWith(500);
    console.error.mockRestore();
  });

  test('answers an empty list without loading entries when no project has a budget', async () => {
    Project.getByCustomerId.mockResolvedValue([{ id: 1, budget_hours: null, budget_amount: null }]);

    const res = await call(projects.getBudgetUse, { params: { customerId: '1' }, query: {} });

    expect(res.json).toHaveBeenCalledWith([]);
    expect(TimeEntry.getByCustomerId).not.toHaveBeenCalled();
  });
});
