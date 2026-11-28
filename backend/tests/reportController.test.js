jest.mock('../src/models/TimeEntry');
jest.mock('../src/models/Customer');
jest.mock('../src/models/Project');
jest.mock('../src/models/Settings');
jest.mock('../src/models/Logo');
jest.mock('../src/models/ReportStatus', () => ({
  get: jest.fn(),
  set: jest.fn(),
  STATUSES: ['draft', 'ready', 'sent'],
}));
jest.mock('../src/utils/pdfGenerator', () => ({
  ...jest.requireActual('../src/utils/pdfGenerator'),
  generateReportPDF: jest.fn().mockResolvedValue(Buffer.from('%PDF-')),
}));

const TimeEntry = require('../src/models/TimeEntry');
const Customer = require('../src/models/Customer');
const Project = require('../src/models/Project');
const ReportStatus = require('../src/models/ReportStatus');
const Settings = require('../src/models/Settings');
const Logo = require('../src/models/Logo');
const { generateReportPDF } = require('../src/utils/pdfGenerator');
const controller = require('../src/controllers/reportController');
const router = require('../src/routes/reports');

function mockResponse() {
  const res = { headers: {} };
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  res.contentType = jest.fn(() => res);
  res.setHeader = jest.fn((name, value) => { res.headers[name] = value; });
  res.send = jest.fn(() => res);
  return res;
}

// No rounding unless a test sets a rule
const NO_ROUNDING = { showAmounts: false, roundingMinutes: 0, roundingDirection: 'up', showRoundingNote: false }
beforeEach(() => {
  Settings.get.mockResolvedValue(NO_ROUNDING);
});

describe('reportController.generatePDF', () => {
  beforeEach(() => {
    Customer.getById.mockResolvedValue({ id: 1, name: 'Muster' });
    TimeEntry.getByCustomerIdInRange.mockResolvedValue([{ id: 1 }]);
  });

  test('generates the PDF and its file name in the requested language', async () => {
    const res = mockResponse();

    await controller.generatePDF({ params: { customerId: '1' }, query: { month: '3', year: '2026', lang: 'en' } }, res);

    expect(generateReportPDF).toHaveBeenCalledWith([{ id: 1 }], { customerName: 'Muster', month: 3, year: 2026, locale: 'en', timeZone: 'UTC', rounding: null, unit: 0, sender: { name: undefined, address: undefined, email: undefined, logo: null } });
    expect(res.headers['Content-Disposition']).toBe('attachment; filename=time-report-Muster-2026-3.pdf');
  });

  test('passes your own details of the settings to the PDF, and nothing for a customer', async () => {
    Settings.get.mockResolvedValue({ ...NO_ROUNDING, senderName: 'Jana Beispiel', senderAddress: 'Musterweg 1\n12345 Beispielstadt', senderEmail: 'jana@example.test' });

    await controller.generatePDF({ params: { customerId: '1' }, query: { month: '3', year: '2026', lang: 'de' } }, mockResponse());

    expect(generateReportPDF.mock.calls.at(-1)[1].sender).toEqual({ name: 'Jana Beispiel', address: 'Musterweg 1\n12345 Beispielstadt', email: 'jana@example.test', logo: null });
  });

  test('passes your logo to the PDF, and null without one', async () => {
    const image = Buffer.from('logo bytes');
    const run = () => controller.generatePDF({ params: { customerId: '1' }, query: { month: '3', year: '2026', lang: 'de' } }, mockResponse());
    Logo.get.mockResolvedValue({ contentType: 'image/png', data: image });

    await run();
    expect(generateReportPDF.mock.calls.at(-1)[1].sender.logo).toBe(image);

    Logo.get.mockResolvedValue(null);
    await run();
    expect(generateReportPDF.mock.calls.at(-1)[1].sender.logo).toBeNull();
  });

  test('the JSON report and the CSV never load your logo', async () => {
    Logo.get.mockClear();
    TimeEntry.getByCustomerIdInRange.mockResolvedValue([
      { id: 1, project_id: 7, project_name: 'Web', hourly_rate: '80.00', description: 'Konzept', start_time: '2026-03-02T08:00:00Z', end_time: '2026-03-02T09:30:00Z' },
    ]);

    await controller.getMonthlyReport({ params: { customerId: '1' }, query: { month: '3', year: '2026' } }, mockResponse());
    await controller.exportCsv({ params: { customerId: '1' }, query: { month: '3', year: '2026', lang: 'en' } }, mockResponse());

    expect(Logo.get).not.toHaveBeenCalled();
  });

  test('the JSON report and the CSV do not carry your details', async () => {
    Settings.get.mockResolvedValue({ ...NO_ROUNDING, senderName: 'Jana Beispiel', senderAddress: 'Musterweg 1', senderEmail: 'jana@example.test' });
    const json = mockResponse();
    const csv = mockResponse();
    TimeEntry.getByCustomerIdInRange.mockResolvedValue([
      { id: 1, project_id: 7, project_name: 'Web', hourly_rate: '80.00', description: 'Konzept', start_time: '2026-03-02T08:00:00Z', end_time: '2026-03-02T09:30:00Z' },
    ]);

    await controller.getMonthlyReport({ params: { customerId: '1' }, query: { month: '3', year: '2026' } }, json);
    await controller.exportCsv({ params: { customerId: '1' }, query: { month: '3', year: '2026', lang: 'en' } }, csv);

    expect(JSON.stringify(json.json.mock.calls[0][0])).not.toContain('Jana');
    expect(String(csv.send.mock.calls[0][0])).not.toContain('Jana');
  });

  test('keeps the German file name without a language', async () => {
    const res = mockResponse();

    await controller.generatePDF({ params: { customerId: '1' }, query: { month: '3', year: '2026' } }, res);

    expect(res.headers['Content-Disposition']).toBe('attachment; filename=abrechnung-Muster-2026-3.pdf');
  });

  test.each([
    ['Łódź Media', `attachment; filename="abrechnung-??d? Media-2026-3.pdf"; filename*=UTF-8''abrechnung-%C5%81%C3%B3d%C5%BA%20Media-2026-3.pdf`],
    ['Café "Zur Post"', `attachment; filename="abrechnung-Caf? \\"Zur Post\\"-2026-3.pdf"; filename*=UTF-8''abrechnung-Caf%C3%A9%20%22Zur%20Post%22-2026-3.pdf`],
  ])('sends a valid file name for the customer %p', async (name, header) => {
    Customer.getById.mockResolvedValue({ id: 1, name });
    const res = mockResponse();

    await controller.generatePDF({ params: { customerId: '1' }, query: { month: '3', year: '2026' } }, res);

    expect(res.headers['Content-Disposition']).toBe(header);
    expect(res.send).toHaveBeenCalled();
  });

  test('takes the month and the dates in the browser\'s time zone', async () => {
    const res = mockResponse();

    await controller.generatePDF({ params: { customerId: '1' }, query: { month: '10', year: '2026', tz: 'Europe/Berlin' } }, res);

    expect(TimeEntry.getByCustomerIdInRange).toHaveBeenCalledWith('1', { from: '2026-09-30T22:00:00.000Z', to: '2026-10-31T23:00:00.000Z' }, 'Europe/Berlin');
    expect(generateReportPDF).toHaveBeenCalledWith([{ id: 1 }], expect.objectContaining({ timeZone: 'Europe/Berlin' }));
  });

  test.each([
    { month: 'abc' }, { month: '13' }, { year: undefined },
  ])('answers 400 for %p', async (change) => {
    Customer.getById.mockClear();
    const res = mockResponse();

    await controller.generatePDF({ params: { customerId: '1' }, query: { month: '3', year: '2026', ...change } }, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(Customer.getById).not.toHaveBeenCalled();
  });
});

describe('reportController.generatePDF preview', () => {
  beforeEach(() => {
    Customer.getById.mockResolvedValue({ id: 1, name: 'Muster' });
    TimeEntry.getByCustomerIdInRange.mockResolvedValue([{ id: 1 }]);
  });

  test('sends the PDF inline with inline=1, so the browser shows it', async () => {
    const res = mockResponse();

    await controller.generatePDF({ params: { customerId: '1' }, query: { month: '3', year: '2026', lang: 'en', inline: '1' } }, res);

    expect(res.headers['Content-Disposition']).toBe('inline; filename=time-report-Muster-2026-3.pdf');
  });
});

describe('reportController.exportCsv', () => {
  const entry = { id: 1, start_time: '2026-03-02T08:00:00Z', end_time: '2026-03-02T09:30:00Z', project_name: 'Web', description: 'x' };
  const request = (query = {}) => ({ params: { customerId: '1' }, query: { month: '3', year: '2026', ...query } });

  beforeEach(() => {
    Customer.getById.mockReset().mockResolvedValue({ id: 1, name: 'Muster' });
    TimeEntry.getByCustomerIdInRange.mockReset().mockResolvedValue([entry]);
  });

  test('sends the CSV as an attachment in the requested language', async () => {
    const res = mockResponse();

    await controller.exportCsv(request({ lang: 'en' }), res);

    expect(res.contentType).toHaveBeenCalledWith('text/csv; charset=utf-8');
    expect(res.headers['Content-Disposition']).toBe('attachment; filename=time-report-Muster-2026-3.csv');
    expect(res.send.mock.calls[0][0]).toBe(
      '﻿Date,Start,End,Customer,Project,Description,Hours\r\n2026-03-02,08:00,09:30,Muster,Web,x,1.50\r\n'
    );
  });

  test('is German without a language', async () => {
    const res = mockResponse();

    await controller.exportCsv(request(), res);

    expect(res.headers['Content-Disposition']).toBe('attachment; filename=abrechnung-Muster-2026-3.csv');
    expect(res.send.mock.calls[0][0]).toBe(
      '﻿Datum;Beginn;Ende;Kunde;Projekt;Beschreibung;Stunden\r\n2026-03-02;08:00;09:30;Muster;Web;x;1,50\r\n'
    );
  });

  test('takes the month and the times in the browser\'s time zone', async () => {
    const res = mockResponse();

    await controller.exportCsv(request({ month: '10', tz: 'Europe/Berlin' }), res);

    expect(TimeEntry.getByCustomerIdInRange).toHaveBeenCalledWith('1', { from: '2026-09-30T22:00:00.000Z', to: '2026-10-31T23:00:00.000Z' }, 'Europe/Berlin');
    expect(res.send.mock.calls[0][0]).toContain('2026-03-02;09:00;10:30;');
  });

  test.each([
    ['Łódź Media', `attachment; filename="abrechnung-??d? Media-2026-3.csv"; filename*=UTF-8''abrechnung-%C5%81%C3%B3d%C5%BA%20Media-2026-3.csv`],
    ['Café "Zur Post"', `attachment; filename="abrechnung-Caf? \\"Zur Post\\"-2026-3.csv"; filename*=UTF-8''abrechnung-Caf%C3%A9%20%22Zur%20Post%22-2026-3.csv`],
  ])('sends a valid file name for the customer %p', async (name, header) => {
    Customer.getById.mockResolvedValue({ id: 1, name });
    const res = mockResponse();

    await controller.exportCsv(request(), res);

    expect(res.headers['Content-Disposition']).toBe(header);
    expect(res.send).toHaveBeenCalled();
  });

  test.each([
    { month: undefined }, { month: 'abc' }, { month: '13' }, { month: '0' }, { year: undefined }, { year: 'abc' },
  ])('answers 400 for %p without looking anything up', async (change) => {
    const res = mockResponse();

    await controller.exportCsv(request(change), res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: 'month (1-12) and year are required' });
    expect(Customer.getById).not.toHaveBeenCalled();
    expect(res.send).not.toHaveBeenCalled();
  });

  test('answers 404 for an unknown customer', async () => {
    Customer.getById.mockResolvedValue(undefined);
    const res = mockResponse();

    await controller.exportCsv(request(), res);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: 'Customer not found' });
    expect(TimeEntry.getByCustomerIdInRange).not.toHaveBeenCalled();
  });

  test('answers 404 for a month without entries', async () => {
    TimeEntry.getByCustomerIdInRange.mockResolvedValue([]);
    const res = mockResponse();

    await controller.exportCsv(request(), res);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: 'No time entries found for the specified month' });
    expect(res.send).not.toHaveBeenCalled();
  });

  test('answers 500 when the entries cannot be loaded', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    TimeEntry.getByCustomerIdInRange.mockRejectedValue(new Error('db down'));
    const res = mockResponse();

    await controller.exportCsv(request(), res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'Failed to export CSV report' });
  });

  test('is routed next to the PDF', () => {
    const paths = router.stack.filter((layer) => layer.route?.methods.get).map((layer) => layer.route.path);

    expect(paths).toContain('/customer/:customerId/csv');
  });
});

describe('reportController.exportCsv for a free period and one project', () => {
  const work = (extra) => ({ id: 1, project_id: 5, project_name: 'Web', hourly_rate: '60.00', description: null, start_time: '2026-09-21T08:00:00Z', end_time: '2026-09-21T08:20:00Z', ...extra });
  const request = (query = {}) => ({ params: { customerId: '1' }, query: { from: '2026-09-01', to: '2026-10-31', lang: 'en', ...query } });
  const csv = async (query, entries = [work()], customer = {}) => {
    Customer.getById.mockResolvedValue({ id: 1, name: 'Muster', ...customer });
    TimeEntry.getByCustomerIdInRange.mockResolvedValue(entries);
    const res = mockResponse();
    await controller.exportCsv(request(query), res);
    return res;
  };

  beforeEach(() => {
    Customer.getById.mockReset();
    Project.getById.mockReset().mockResolvedValue({ id: 5, customer_id: 1 });
    TimeEntry.getByCustomerIdInRange.mockReset();
  });

  test('looks up the days in the browser\'s time zone, to included, and names the file from_to', async () => {
    const res = await csv({ from: '2026-10-25', to: '2026-10-25', tz: 'Europe/Berlin' });

    // The 25th of October 2026 has 25 hours (end of daylight saving time), so the range is 25 hours long
    expect(TimeEntry.getByCustomerIdInRange).toHaveBeenCalledWith('1', { from: '2026-10-24T22:00:00.000Z', to: '2026-10-25T23:00:00.000Z' }, 'Europe/Berlin');
    expect(res.headers['Content-Disposition']).toBe('attachment; filename=time-report-Muster-2026-10-25_2026-10-25.csv');
  });

  test('has only 23 hours on the day daylight saving time starts', async () => {
    await csv({ from: '2026-03-29', to: '2026-03-29', tz: 'Europe/Berlin' });

    expect(TimeEntry.getByCustomerIdInRange.mock.calls[0][1]).toEqual({ from: '2026-03-28T23:00:00.000Z', to: '2026-03-29T22:00:00.000Z' });
  });

  test('takes a range over the end of a year and a leap day', async () => {
    await csv({ from: '2027-12-31', to: '2028-02-29' });

    expect(TimeEntry.getByCustomerIdInRange.mock.calls[0][1]).toEqual({ from: '2027-12-31T00:00:00.000Z', to: '2028-03-01T00:00:00.000Z' });
  });

  test('passes the project as a number after checking it belongs to the customer', async () => {
    await csv({ projectId: '5' });

    expect(Project.getById).toHaveBeenCalledWith('5');
    expect(TimeEntry.getByCustomerIdInRange.mock.calls[0][3]).toBe(5);
  });

  test('does not pass a project without projectId', async () => {
    await csv({});

    expect(TimeEntry.getByCustomerIdInRange.mock.calls[0]).toHaveLength(3);
    expect(Project.getById).not.toHaveBeenCalled();
  });

  test('takes projectId with a month too', async () => {
    const res = mockResponse();
    Customer.getById.mockResolvedValue({ id: 1, name: 'Muster' });
    TimeEntry.getByCustomerIdInRange.mockResolvedValue([work()]);

    await controller.exportCsv({ params: { customerId: '1' }, query: { month: '9', year: '2026', projectId: '5', lang: 'en' } }, res);

    expect(TimeEntry.getByCustomerIdInRange.mock.calls[0][3]).toBe(5);
    expect(res.headers['Content-Disposition']).toBe('attachment; filename=time-report-Muster-2026-9.csv');
  });

  test.each([
    ['a project of another customer', { id: 5, customer_id: 2 }],
    ['an unknown project', undefined],
  ])('answers 404 for %s, before loading any entries', async (_name, project) => {
    Project.getById.mockResolvedValue(project);

    const res = await csv({ projectId: '5' });

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: 'Project not found' });
    expect(TimeEntry.getByCustomerIdInRange).not.toHaveBeenCalled();
  });

  test('answers 404 for an unknown customer before looking the project up', async () => {
    Customer.getById.mockResolvedValue(undefined);
    const res = mockResponse();

    await controller.exportCsv(request({ projectId: '5' }), res);

    expect(res.json).toHaveBeenCalledWith({ error: 'Customer not found' });
    expect(Project.getById).not.toHaveBeenCalled();
  });

  test.each(['abc', '0', '-1', '1.5', '', ' 5', '2147483648'])('answers 400 for the project id %p without looking anything up', async (projectId) => {
    const res = mockResponse();

    await controller.exportCsv(request({ projectId }), res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: 'projectId must be a positive whole number' });
    expect(Customer.getById).not.toHaveBeenCalled();
  });

  test('checks amounts and group before the period', async () => {
    const res = mockResponse();

    await controller.exportCsv(request({ amounts: 'x', from: undefined }), res);

    expect(res.json).toHaveBeenCalledWith({ error: 'amounts must be 0 or 1' });
  });

  test.each([
    ['both given', { month: '9', year: '2026' }, 'Use either month and year or from and to, not both'],
    ['from after to', { from: '2026-10-02', to: '2026-10-01' }, 'from must not be after to'],
    ['to missing', { to: undefined }, 'from and to are required as dates (YYYY-MM-DD)'],
    ['an impossible date', { to: '2026-02-30' }, 'from and to are required as dates (YYYY-MM-DD)'],
    ['a year before 1000', { from: '0999-01-01' }, 'from and to are required as dates (YYYY-MM-DD)'],
    ['a year after 9998', { to: '9999-12-31' }, 'from and to are required as dates (YYYY-MM-DD)'],
    ['a date as a list', { from: ['2026-09-01', '2026-09-02'] }, 'from and to are required as dates (YYYY-MM-DD)'],
  ])('answers 400 for %s without looking anything up', async (_name, change, error) => {
    const res = mockResponse();

    await controller.exportCsv(request(change), res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error });
    expect(Customer.getById).not.toHaveBeenCalled();
  });

  test('answers 404 with the word period for a period without entries', async () => {
    const res = await csv({}, []);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: 'No time entries found for the specified period' });
    expect(res.send).not.toHaveBeenCalled();
  });

  test('accepts the same day as from and to, and a time zone it does not know as UTC', async () => {
    await csv({ from: '2026-09-21', to: '2026-09-21', tz: 'Mars/Base' });

    expect(TimeEntry.getByCustomerIdInRange).toHaveBeenCalledWith('1', { from: '2026-09-21T00:00:00.000Z', to: '2026-09-22T00:00:00.000Z' }, 'UTC');
  });

  describe('with a billable unit', () => {
    const october = work({ id: 2, start_time: '2026-10-02T08:00:00Z', end_time: '2026-10-02T08:20:00Z' });
    const rows = (res) => res.send.mock.calls[0][0].split('\r\n').slice(1, -1);

    test('rounds up each month of the period, naming the month in the adjustment row', async () => {
      const res = await csv({}, [october, work()], { billable_unit_minutes: 60 });

      expect(rows(res).slice(2)).toEqual(['2026-09,,,Muster,Web,Rounding up to 1 hour,0.67', '2026-10,,,Muster,Web,Rounding up to 1 hour,0.67']);
    });

    test('rounds the month of a month export once, with no month in the row', async () => {
      const res = mockResponse();
      Customer.getById.mockResolvedValue({ id: 1, name: 'Muster', billable_unit_minutes: 60 });
      TimeEntry.getByCustomerIdInRange.mockResolvedValue([work()]);

      await controller.exportCsv({ params: { customerId: '1' }, query: { month: '9', year: '2026', lang: 'en' } }, res);

      expect(rows(res)[1]).toBe(',,,Muster,Web,Rounding up to 1 hour,0.67');
    });

    test('in the table grouped by task with amounts, each month has its own adjustment with its amount', async () => {
      const task = { task: 'Concept', end_time: '2026-09-21T08:20:00Z' };
      const entries = [
        work({ id: 3, ...task, start_time: '2026-10-02T09:00:00Z', end_time: '2026-10-02T09:10:00Z' }),
        work({ id: 2, ...task, start_time: '2026-10-02T08:00:00Z', end_time: '2026-10-02T08:10:00Z' }),
        work({ id: 1, ...task }),
      ];

      const res = await csv({ group: 'task', amounts: '1' }, entries, { billable_unit_minutes: 60 });

      // September: 20 min -> 1 hour (40 more minutes, 40.00 EUR at 60 per hour); October: two entries of 10 min on one day are one row of 20 min
      expect(rows(res)).toEqual([
        expect.stringMatching(/^2026-10-02,/),
        expect.stringMatching(/^2026-09-21,/),
        '2026-09,Muster,Web,,Rounding up to 1 hour,0.67,,40.00',
        '2026-10,Muster,Web,,Rounding up to 1 hour,0.67,,40.00',
      ]);
    });
  });
});

describe('reportController.getMonthlyReport', () => {
  test('includes the status of the report', async () => {
    TimeEntry.getByCustomerIdInRange.mockResolvedValue([]);
    ReportStatus.get.mockResolvedValue('ready');
    const res = mockResponse();

    await controller.getMonthlyReport({ params: { customerId: '1' }, query: { month: '8', year: '2026' } }, res);

    expect(ReportStatus.get).toHaveBeenCalledWith('1', 2026, 8);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ status: 'ready', month: 8, year: 2026 }));
  });

  test('loads the month in the browser\'s time zone', async () => {
    TimeEntry.getByCustomerIdInRange.mockResolvedValue([]);
    const res = mockResponse();

    await controller.getMonthlyReport({ params: { customerId: '1' }, query: { month: '10', year: '2026', tz: 'Europe/Berlin' } }, res);

    expect(TimeEntry.getByCustomerIdInRange).toHaveBeenCalledWith('1', { from: '2026-09-30T22:00:00.000Z', to: '2026-10-31T23:00:00.000Z' }, 'Europe/Berlin');
  });

  test.each([
    { month: 'abc' }, { month: '0' }, { year: '20x6' },
  ])('answers 400 for %p', async (change) => {
    TimeEntry.getByCustomerIdInRange.mockClear();
    const res = mockResponse();

    await controller.getMonthlyReport({ params: { customerId: '1' }, query: { month: '8', year: '2026', ...change } }, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(TimeEntry.getByCustomerIdInRange).not.toHaveBeenCalled();
  });
});

describe('reportController.setStatus', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Customer.getById.mockResolvedValue({ id: 1, name: 'Muster' });
    ReportStatus.set.mockImplementation(async (customerId, year, month, status) => ({ customer_id: 1, year, month, status }));
  });

  test('stores the status of a customer\'s month', async () => {
    const res = mockResponse();

    await controller.setStatus({ params: { customerId: '1' }, body: { month: 8, year: 2026, status: 'sent' } }, res);

    expect(ReportStatus.set).toHaveBeenCalledWith('1', 2026, 8, 'sent');
    expect(res.json).toHaveBeenCalledWith({ customer_id: 1, year: 2026, month: 8, status: 'sent' });
  });

  test.each([
    { status: 'paid' }, { status: undefined }, { month: 13 }, { year: undefined },
  ])('answers 400 for %p', async (change) => {
    const res = mockResponse();

    await controller.setStatus({ params: { customerId: '1' }, body: { month: 8, year: 2026, status: 'sent', ...change } }, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(ReportStatus.set).not.toHaveBeenCalled();
  });

  test('answers 404 for an unknown customer', async () => {
    Customer.getById.mockResolvedValue(undefined);
    const res = mockResponse();

    await controller.setStatus({ params: { customerId: '9' }, body: { month: 8, year: 2026, status: 'sent' } }, res);

    expect(res.status).toHaveBeenCalledWith(404);
  });

  test('is served as PUT /customer/:customerId/status', () => {
    const route = router.stack.find((layer) => layer.route?.path === '/customer/:customerId/status');
    expect(route.route.methods.put).toBe(true);
  });
});

describe('reportController amounts flag', () => {
  const entries = [
    { id: 1, project_id: 1, project_name: 'Web', hourly_rate: '80.00', start_time: '2026-03-02T08:00:00Z', end_time: '2026-03-02T09:30:00Z', description: 'x' },
    { id: 2, project_id: 2, project_name: 'Free', hourly_rate: '0.00', start_time: '2026-03-03T08:00:00Z', end_time: '2026-03-03T08:20:00Z', description: null },
    { id: 3, project_id: 1, project_name: 'Web', hourly_rate: '80.00', start_time: '2026-03-04T08:00:00Z', end_time: null, description: null },
  ];
  const request = (query = {}) => ({ params: { customerId: '1' }, query: { month: '3', year: '2026', ...query } });
  const BAD = [{ amounts: '2' }, { amounts: '' }, { amounts: 'abc' }, { amounts: ['1', '1'] }, { amounts: ['0', '1'] }];

  beforeEach(() => {
    Customer.getById.mockReset().mockResolvedValue({ id: 1, name: 'Muster' });
    TimeEntry.getByCustomerIdInRange.mockReset().mockResolvedValue(entries);
    ReportStatus.get.mockReset().mockResolvedValue('draft');
    generateReportPDF.mockClear();
  });

  test.each(BAD)('answers 400 for %p on the PDF, the CSV and the JSON report', async (change) => {
    for (const handler of [controller.generatePDF, controller.exportCsv, controller.getMonthlyReport]) {
      const res = mockResponse();

      await handler(request(change), res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ error: 'amounts must be 0 or 1' });
      expect(res.send).not.toHaveBeenCalled();
    }
    expect(generateReportPDF).not.toHaveBeenCalled();
  });

  test('checks the flag before the period everywhere: month=13&amounts=2 answers the amounts error', async () => {
    for (const handler of [controller.generatePDF, controller.exportCsv, controller.getMonthlyReport]) {
      const res = mockResponse();

      await handler(request({ month: '13', amounts: '2' }), res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ error: 'amounts must be 0 or 1' });
    }
    expect(Customer.getById).not.toHaveBeenCalled();
    expect(TimeEntry.getByCustomerIdInRange).not.toHaveBeenCalled();
  });

  test('passes the flag to the PDF only when it is on', async () => {
    await controller.generatePDF(request({ amounts: '1' }), mockResponse());
    await controller.generatePDF(request({ amounts: '0' }), mockResponse());
    await controller.generatePDF(request(), mockResponse());

    expect(generateReportPDF.mock.calls[0][1]).toEqual(expect.objectContaining({ amounts: true }));
    expect(generateReportPDF.mock.calls[1][1]).not.toHaveProperty('amounts');
    expect(generateReportPDF.mock.calls[2][1]).not.toHaveProperty('amounts');
  });

  test('adds the columns to the CSV only when the flag is on', async () => {
    const on = mockResponse();
    const off = mockResponse();

    await controller.exportCsv(request({ lang: 'en', amounts: '1' }), on);
    await controller.exportCsv(request({ lang: 'en', amounts: '0' }), off);

    expect(on.send.mock.calls[0][0].split('\r\n')[0]).toBe('﻿Date,Start,End,Customer,Project,Description,Hours,Rate (EUR/h),Amount (EUR)');
    expect(off.send.mock.calls[0][0].split('\r\n')[0]).toBe('﻿Date,Start,End,Customer,Project,Description,Hours');
  });

  test('the JSON report has amounts, currency, total and projects with the flag', async () => {
    const res = mockResponse();

    await controller.getMonthlyReport(request({ amounts: '1' }), res);

    const body = res.json.mock.calls[0][0];
    expect(body.currency).toBe('EUR');
    expect(body.totalAmount).toBe('120.00');
    expect(body.entries.map((entry) => entry.amount)).toEqual(['120.00', '0.00', '0.00']);
    expect(body.entries[0]).toEqual({ ...entries[0], amount: '120.00' });
    expect(body.projects).toEqual([
      { projectId: 1, name: 'Web', hours: '1.50', hourlyRate: '80.00', amount: '120.00' },
      { projectId: 2, name: 'Free', hours: '0.33', hourlyRate: '0.00', amount: '0.00' },
    ]);
    expect(body.totalHours).toBe('1.83');
  });

  test('the JSON report is unchanged without the flag, or with 0', async () => {
    for (const query of [request(), request({ amounts: '0' })]) {
      const res = mockResponse();

      await controller.getMonthlyReport(query, res);

      const body = res.json.mock.calls[0][0];
      expect(Object.keys(body)).toEqual(['customerId', 'month', 'year', 'status', 'entries', 'totalHours']);
      expect(body.entries).toBe(entries);
    }
  });
});

describe('reportController amounts flag: parsing and order of checks', () => {
  const request = (query) => ({ params: { customerId: '1' }, query: { month: '3', year: '2026', ...query } });
  const entries = [{ id: 1, project_id: 1, project_name: 'Web', hourly_rate: '80.00', start_time: '2026-03-02T08:00:00Z', end_time: '2026-03-02T09:00:00Z', description: null }];

  beforeEach(() => {
    jest.resetAllMocks();
    Settings.get.mockResolvedValue(NO_ROUNDING);
    Customer.getById.mockResolvedValue({ id: 1, name: 'Muster' });
    TimeEntry.getByCustomerIdInRange.mockResolvedValue(entries);
    ReportStatus.get.mockResolvedValue('draft');
    generateReportPDF.mockResolvedValue(Buffer.from('%PDF-'));
  });

  test.each(['01', 'true', 'TRUE', '1 ', ' 1', 'yes', 'on', '-1', '1.0'])('rejects %p with 400 and reads nothing from the database', async (amounts) => {
    for (const handler of [controller.generatePDF, controller.exportCsv, controller.getMonthlyReport]) {
      const res = mockResponse();

      await handler(request({ amounts }), res);

      expect(res.status).toHaveBeenCalledWith(400);
    }
    expect(Customer.getById).not.toHaveBeenCalled();
    expect(TimeEntry.getByCustomerIdInRange).not.toHaveBeenCalled();
    expect(ReportStatus.get).not.toHaveBeenCalled();
  });

  test('rejects the flag before it answers 404 for an unknown customer or an empty month', async () => {
    Customer.getById.mockResolvedValue(undefined);
    const unknown = mockResponse();
    await controller.exportCsv(request({ amounts: 'x' }), unknown);
    TimeEntry.getByCustomerIdInRange.mockResolvedValue([]);
    const empty = mockResponse();
    await controller.generatePDF(request({ amounts: '2' }), empty);

    expect(unknown.status).toHaveBeenCalledWith(400);
    expect(empty.status).toHaveBeenCalledWith(400);
  });

  test('still answers 404 with a valid flag for an unknown customer or an empty month', async () => {
    Customer.getById.mockResolvedValueOnce(undefined);
    const unknown = mockResponse();
    await controller.exportCsv(request({ amounts: '1' }), unknown);
    TimeEntry.getByCustomerIdInRange.mockResolvedValue([]);
    const empty = mockResponse();
    await controller.generatePDF(request({ amounts: '1' }), empty);

    expect(unknown.status).toHaveBeenCalledWith(404);
    expect(empty.status).toHaveBeenCalledWith(404);
  });

  test('answers a bad period with the period error, not the flag error, when the flag is fine', async () => {
    const res = mockResponse();

    await controller.getMonthlyReport(request({ month: '13', amounts: '1' }), res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: 'month (1-12) and year are required' });
  });

  test('gives the JSON report amounts as strings with two decimals, also for thousands', async () => {
    TimeEntry.getByCustomerIdInRange.mockResolvedValue([
      { ...entries[0], end_time: '2026-03-02T17:30:00Z', hourly_rate: '165.89' },
      { ...entries[0], id: 2, start_time: '2026-03-03T08:00:00Z', end_time: '2026-03-03T18:00:00Z', hourly_rate: '165.89' },
    ]);
    const res = mockResponse();

    await controller.getMonthlyReport(request({ amounts: '1' }), res);

    const body = res.json.mock.calls[0][0];
    // 9.50 h x 165.89 = 1575.955 -> 1575.96, 10 h = 1658.90
    expect(body.entries.map((e) => e.amount)).toEqual(['1575.96', '1658.90']);
    expect(body.totalAmount).toBe('3234.86');
    expect(body.projects).toEqual([{ projectId: 1, name: 'Web', hours: '19.50', hourlyRate: '165.89', amount: '3234.86' }]);
  });

  test('the JSON report of an empty month with the flag has a total of 0.00 and no projects', async () => {
    TimeEntry.getByCustomerIdInRange.mockResolvedValue([]);
    const res = mockResponse();

    await controller.getMonthlyReport(request({ amounts: '1' }), res);

    expect(res.json.mock.calls[0][0]).toEqual(expect.objectContaining({ totalAmount: '0.00', projects: [], currency: 'EUR' }));
  });
});

describe('reportController with an entry that ends before it starts', () => {
  const backwards = { id: 1, project_id: 1, project_name: 'Web', hourly_rate: '80.00', start_time: '2026-03-02T09:00:00Z', end_time: '2026-03-02T08:00:00Z', description: null };
  const normal = { id: 2, project_id: 1, project_name: 'Web', hourly_rate: '80.00', start_time: '2026-03-03T08:00:00Z', end_time: '2026-03-03T09:30:00Z', description: null };
  const request = (query = {}) => ({ params: { customerId: '1' }, query: { month: '3', year: '2026', lang: 'en', ...query } });

  beforeEach(() => {
    Customer.getById.mockReset().mockResolvedValue({ id: 1, name: 'Muster' });
    TimeEntry.getByCustomerIdInRange.mockReset().mockResolvedValue([backwards, normal]);
    ReportStatus.get.mockReset().mockResolvedValue('draft');
  });

  test('the JSON amounts count it as 0 hours and 0 amount', async () => {
    const res = mockResponse();

    await controller.getMonthlyReport(request({ amounts: '1' }), res);

    const body = res.json.mock.calls[0][0];
    expect(body.entries.map((entry) => entry.amount)).toEqual(['0.00', '120.00']);
    expect(body.projects).toEqual([{ projectId: 1, name: 'Web', hours: '1.50', hourlyRate: '80.00', amount: '120.00' }]);
    expect(body.totalAmount).toBe('120.00');
  });

  test('the JSON without the flag is unchanged: the entries as they are and the negative hour in totalHours', async () => {
    const res = mockResponse();

    await controller.getMonthlyReport(request(), res);

    const body = res.json.mock.calls[0][0];
    expect(body.entries).toEqual([backwards, normal]);
    expect(body.totalHours).toBe('0.50');
    expect(body).not.toHaveProperty('projects');
  });

  test('the CSV without the flag still prints the negative hours', async () => {
    const res = mockResponse();

    await controller.exportCsv(request(), res);

    expect(res.send.mock.calls[0][0].split('\r\n')[1]).toBe('2026-03-02,09:00,08:00,Muster,Web,,-1.00');
  });

  test('the CSV with amounts prints the negative hours but an amount of 0', async () => {
    const res = mockResponse();

    await controller.exportCsv(request({ amounts: '1' }), res);

    expect(res.send.mock.calls[0][0].split('\r\n')[1]).toBe('2026-03-02,09:00,08:00,Muster,Web,,-1.00,80.00,0.00');
  });
});

describe('reportController with a rounding rule', () => {
  const at = (minutes) => ({
    id: minutes, project_id: 7, project_name: 'Web', hourly_rate: '80.00', description: `E${minutes}`,
    start_time: '2026-03-02T08:00:00Z', end_time: new Date(Date.UTC(2026, 2, 2, 8, minutes)).toISOString(),
  });
  const entries = [at(65), at(20)]; // 65 min is 1.25 h and 20 min is 0.50 h when rounded up to a quarter hour
  const request = (query = {}) => ({ params: { customerId: '1' }, query: { month: '3', year: '2026', lang: 'en', ...query } });
  const rule = (roundingMinutes, roundingDirection, showRoundingNote = false) =>
    Settings.get.mockResolvedValue({ showAmounts: false, roundingMinutes, roundingDirection, showRoundingNote });

  beforeEach(() => {
    Customer.getById.mockReset().mockResolvedValue({ id: 1, name: 'Muster' });
    TimeEntry.getByCustomerIdInRange.mockReset().mockResolvedValue(entries);
    ReportStatus.get.mockReset().mockResolvedValue('draft');
    Settings.get.mockClear();
  });

  test('the JSON report has billed_hours per entry, names the rule and totals the rounded hours', async () => {
    rule(15, 'up');
    const res = mockResponse();

    await controller.getMonthlyReport(request(), res);

    const body = res.json.mock.calls[0][0];
    expect(body.rounding).toEqual({ minutes: 15, direction: 'up' });
    expect(body.entries.map((e) => e.billed_hours)).toEqual(['1.25', '0.50']);
    expect(body.totalHours).toBe('1.75');
  });

  test.each([[10, 6], [5, 12]])('a step of %p minutes: %p entries of 1 to the step add up to exactly 1.00 hours', async (step, count) => {
    rule(step, 'up');
    TimeEntry.getByCustomerIdInRange.mockResolvedValue(Array.from({ length: count }, () => ({ ...at(step - 1), id: 1 })));
    const res = mockResponse();

    await controller.getMonthlyReport(request({ amounts: '1' }), res);

    const body = res.json.mock.calls[0][0];
    expect(body.totalHours).toBe('1.00');
    expect(body.projects[0].hours).toBe('1.00');
    // each entry's amount is rounded to cents (13.33 and 6.67), and the total adds those up
    expect(body.totalAmount).toBe(step === 10 ? '79.98' : '80.04');
  });

  test('a step of 5 minutes: the billed hours are printed with two decimals and the amounts use exactly those', async () => {
    rule(5, 'up');
    const res = mockResponse();

    await controller.getMonthlyReport(request({ amounts: '1' }), res);

    const body = res.json.mock.calls[0][0];
    // 65 min is 13 steps = 1.0833 h, printed 1.08; 20 min is 4 steps = 0.3333 h, printed 0.33; the amounts use 65 and 20 whole minutes
    expect(body.rounding).toEqual({ minutes: 5, direction: 'up' });
    expect(body.entries.map((e) => e.billed_hours)).toEqual(['1.08', '0.33']);
    expect(body.entries.map((e) => e.amount)).toEqual(['86.67', '26.67']);
    expect(body.totalHours).toBe('1.42'); // 85 minutes
    expect(body.totalAmount).toBe('113.34');
  });

  test('a step of a full hour', async () => {
    rule(60, 'nearest');
    const res = mockResponse();

    await controller.getMonthlyReport(request(), res);

    const body = res.json.mock.calls[0][0];
    expect(body.rounding).toEqual({ minutes: 60, direction: 'nearest' });
    expect(body.entries.map((e) => e.billed_hours)).toEqual(['1.00', '1.00']);
    expect(body.totalHours).toBe('2.00');
  });

  test('the amounts count the rounded hours, so hours x rate equals the amount on every row', async () => {
    rule(15, 'up');
    const res = mockResponse();

    await controller.getMonthlyReport(request({ amounts: '1' }), res);

    const body = res.json.mock.calls[0][0];
    expect(body.entries.map((e) => e.amount)).toEqual(['100.00', '40.00']);
    expect(body.projects).toEqual([{ projectId: 7, name: 'Web', hours: '1.75', hourlyRate: '80.00', amount: '140.00' }]);
    expect(body.totalAmount).toBe('140.00');
  });

  test('the rule "to the nearest half hour" is applied and named', async () => {
    rule(30, 'nearest');
    const res = mockResponse();

    await controller.getMonthlyReport(request(), res);

    const body = res.json.mock.calls[0][0];
    expect(body.rounding).toEqual({ minutes: 30, direction: 'nearest' });
    expect(body.entries.map((e) => e.billed_hours)).toEqual(['1.00', '0.50']);
    expect(body.totalHours).toBe('1.50');
  });

  test('without a rule the JSON report is as before: no billed_hours, no rounding, the exact total', async () => {
    rule(0, 'up');
    const res = mockResponse();

    await controller.getMonthlyReport(request(), res);

    const body = res.json.mock.calls[0][0];
    expect(body).not.toHaveProperty('rounding');
    expect(body.entries).toEqual(entries);
    expect(body.totalHours).toBe('1.42');
  });

  test('a running entry and one that ends before it starts are not rounded and count as before', async () => {
    rule(15, 'up');
    const running = { ...at(10), id: 90, end_time: null };
    const backwards = { ...at(10), id: 91, start_time: '2026-03-02T12:00:00Z', end_time: '2026-03-02T11:30:00Z' };
    TimeEntry.getByCustomerIdInRange.mockResolvedValue([at(65), running, backwards]);
    const res = mockResponse();

    await controller.getMonthlyReport(request(), res);

    const body = res.json.mock.calls[0][0];
    expect(body.entries.map((e) => e.billed_hours)).toEqual(['1.25', null, null]);
    // like before: the running entry counts 0 and the backwards one its negative 0.50 h
    expect(body.totalHours).toBe('0.75');
  });

  test('the PDF gets the rounded entries, and the rule to name only when the setting says so', async () => {
    rule(15, 'nearest', true);
    const res = mockResponse();

    await controller.generatePDF(request(), res);

    const [pdfEntries, options] = generateReportPDF.mock.calls.at(-1);
    expect(pdfEntries.map((e) => e.billed_hours)).toEqual(['1.00', '0.25']);
    expect(options.rounding).toEqual({ minutes: 15, direction: 'nearest' });
  });

  test('the PDF has the rounded hours but is not told to name the rule while the sentence is off', async () => {
    rule(15, 'nearest', false);
    const res = mockResponse();

    await controller.generatePDF(request(), res);

    const [pdfEntries, options] = generateReportPDF.mock.calls.at(-1);
    expect(pdfEntries.map((e) => e.billed_hours)).toEqual(['1.00', '0.25']);
    expect(options.rounding).toBeNull();
  });

  test('the PDF names nothing without a rounding rule, even with the sentence switched on', async () => {
    rule(0, 'up', true);
    const res = mockResponse();

    await controller.generatePDF(request(), res);

    expect(generateReportPDF.mock.calls.at(-1)[1].rounding).toBeNull();
  });

  test('the JSON report keeps naming the rule as data, whatever the sentence setting says', async () => {
    rule(15, 'up', false);
    const res = mockResponse();

    await controller.getMonthlyReport(request(), res);

    expect(res.json.mock.calls[0][0].rounding).toEqual({ minutes: 15, direction: 'up' });
  });

  test('the CSV has the rounded hours and the exact start and end times', async () => {
    rule(15, 'up');
    const res = mockResponse();

    await controller.exportCsv(request(), res);

    const csv = res.send.mock.calls[0][0];
    expect(csv).toContain('2026-03-02,08:00,09:05,Muster,Web,E65,1.25\r\n');
    expect(csv).toContain('2026-03-02,08:00,08:20,Muster,Web,E20,0.50\r\n');
    expect(csv).not.toMatch(/rounded|gerundet/i);
  });

  test('the CSV with amounts uses the rounded hours for the amount too', async () => {
    rule(15, 'up');
    const res = mockResponse();

    await controller.exportCsv(request({ amounts: '1' }), res);

    expect(res.send.mock.calls[0][0]).toContain('E65,1.25,80.00,100.00\r\n');
  });

  test('the CSV with a 5-minute step and amounts: the amount is the whole minutes x the rate / 60', async () => {
    rule(5, 'up');
    const res = mockResponse();

    await controller.exportCsv(request({ amounts: '1' }), res);

    const csv = res.send.mock.calls[0][0];
    // 65 min = 13 steps = 1.08 h (65 x 80 / 60 = 86.67); 20 min = 4 steps = 0.33 h (20 x 80 / 60 = 26.67)
    expect(csv).toContain('E65,1.08,80.00,86.67\r\n');
    expect(csv).toContain('E20,0.33,80.00,26.67\r\n');
    expect(csv).toContain('2026-03-02,08:00,09:05,');
  });

  test('the CSV with a full-hour step has whole hours', async () => {
    rule(60, 'up');
    const res = mockResponse();

    await controller.exportCsv(request(), res);

    const csv = res.send.mock.calls[0][0];
    expect(csv).toContain('E65,2.00\r\n');
    expect(csv).toContain('E20,1.00\r\n');
  });

  test('a 10-minute step in the PDF gives the PDF the rounded hours and the rule', async () => {
    rule(10, 'nearest', true);
    const res = mockResponse();

    await controller.generatePDF(request(), res);

    const [pdfEntries, options] = generateReportPDF.mock.calls.at(-1);
    expect(pdfEntries.map((e) => e.billed_hours)).toEqual(['1.17', '0.33']);
    expect(options.rounding).toEqual({ minutes: 10, direction: 'nearest' });
  });

  test('reads the settings once per report', async () => {
    rule(15, 'up');

    await controller.getMonthlyReport(request(), mockResponse());

    expect(Settings.get).toHaveBeenCalledTimes(1);
  });
});

describe('reportController with the rounding rule of a customer', () => {
  const at = (minutes, own = {}) => ({
    id: minutes, project_id: 7, project_name: 'Web', hourly_rate: '80.00', description: `E${minutes}`,
    start_time: '2026-03-02T08:00:00Z', end_time: new Date(Date.UTC(2026, 2, 2, 8, minutes)).toISOString(),
    customer_rounding_minutes: null, customer_rounding_direction: null, ...own,
  });
  const request = (query = {}) => ({ params: { customerId: '1' }, query: { month: '3', year: '2026', lang: 'en', ...query } });
  // The customer row and its entries both carry the rule (the entry queries join the customer)
  const customer = (minutes, direction, entryMinutes = [65, 20], globalMinutes = 15, showRoundingNote = true) => {
    Customer.getById.mockReset().mockResolvedValue({ id: 1, name: 'Muster', rounding_minutes: minutes, rounding_direction: direction });
    TimeEntry.getByCustomerIdInRange.mockReset().mockResolvedValue(
      entryMinutes.map((m) => at(m, { customer_rounding_minutes: minutes, customer_rounding_direction: direction }))
    );
    Settings.get.mockResolvedValue({ showAmounts: false, roundingMinutes: globalMinutes, roundingDirection: 'up', showRoundingNote });
  };

  beforeEach(() => {
    ReportStatus.get.mockReset().mockResolvedValue('draft');
  });

  test('the JSON report uses the own rule instead of the global one', async () => {
    customer(60, 'up');
    const res = mockResponse();

    await controller.getMonthlyReport(request(), res);

    const body = res.json.mock.calls[0][0];
    expect(body.rounding).toEqual({ minutes: 60, direction: 'up' });
    expect(body.entries.map((e) => e.billed_hours)).toEqual(['2.00', '1.00']);
    expect(body.totalHours).toBe('3.00');
  });

  test('the JSON report rounds by the own rule although the global setting is off', async () => {
    customer(30, 'nearest', [65, 20], 0);
    const res = mockResponse();

    await controller.getMonthlyReport(request(), res);

    const body = res.json.mock.calls[0][0];
    expect(body.rounding).toEqual({ minutes: 30, direction: 'nearest' });
    expect(body.totalHours).toBe('1.50');
  });

  test('a customer set to no rounding gets an exact JSON report without a rule', async () => {
    customer(0, 'up');
    const res = mockResponse();

    await controller.getMonthlyReport(request(), res);

    const body = res.json.mock.calls[0][0];
    expect(body).not.toHaveProperty('rounding');
    expect(body.entries.map((e) => e.billed_hours)).toEqual([null, null]);
    expect(body.totalHours).toBe('1.42');
  });

  test('the PDF is made with the own rule and names it while the sentence is on', async () => {
    customer(10, 'nearest');
    const res = mockResponse();

    await controller.generatePDF(request(), res);

    const [pdfEntries, options] = generateReportPDF.mock.calls.at(-1);
    expect(pdfEntries.map((e) => e.billed_hours)).toEqual(['1.17', '0.33']);
    expect(options.rounding).toEqual({ minutes: 10, direction: 'nearest' });
  });

  test('the PDF of a customer set to no rounding has exact hours and names no rule although the global rule rounds', async () => {
    customer(0, 'up');
    const res = mockResponse();

    await controller.generatePDF(request(), res);

    const [pdfEntries, options] = generateReportPDF.mock.calls.at(-1);
    expect(pdfEntries.map((e) => e.billed_hours)).toEqual([null, null]);
    expect(options.rounding).toBeNull();
  });

  test('the PDF does not name the own rule while the sentence is off', async () => {
    customer(10, 'nearest', [65, 20], 15, false);
    const res = mockResponse();

    await controller.generatePDF(request(), res);

    expect(generateReportPDF.mock.calls.at(-1)[1].rounding).toBeNull();
    expect(generateReportPDF.mock.calls.at(-1)[0].map((e) => e.billed_hours)).toEqual(['1.17', '0.33']);
  });

  test('the CSV has the hours of the own rule and the amounts count them', async () => {
    customer(60, 'up');
    const res = mockResponse();

    await controller.exportCsv(request({ amounts: '1' }), res);

    const csv = res.send.mock.calls[0][0];
    expect(csv).toContain('E65,2.00,80.00,160.00\r\n');
    expect(csv).toContain('E20,1.00,80.00,80.00\r\n');
  });

  test('a customer without entries in the month answers 404 for PDF and CSV, whatever its rule', async () => {
    customer(60, 'up', []);
    const pdf = mockResponse();
    const csv = mockResponse();

    await controller.generatePDF(request(), pdf);
    await controller.exportCsv(request(), csv);

    expect(pdf.status).toHaveBeenCalledWith(404);
    expect(csv.status).toHaveBeenCalledWith(404);
  });

  test('the JSON report of an empty month has no entries and total 0.00', async () => {
    customer(60, 'up', []);
    const res = mockResponse();

    await controller.getMonthlyReport(request(), res);

    expect(res.json.mock.calls[0][0]).toMatchObject({ entries: [], totalHours: '0.00' });
  });

  test('the PDF and the JSON agree on the rule when the customer row and its entries carry the same rule', async () => {
    customer(30, 'up');
    const json = mockResponse();

    await controller.getMonthlyReport(request(), json);
    await controller.generatePDF(request(), mockResponse());

    expect(generateReportPDF.mock.calls.at(-1)[1].rounding).toEqual(json.json.mock.calls[0][0].rounding);
  });
});

// Durations are whole minutes everywhere; the JSON and the CSV stay decimal (data, not display)
describe('reportController with whole minutes', () => {
  const at = (minutes, extra = {}) => ({
    id: 1, project_id: 1, project_name: 'Web', hourly_rate: '95.00', description: null,
    start_time: '2026-03-02T08:00:00Z', end_time: new Date(Date.parse('2026-03-02T08:00:00Z') + minutes * 60000).toISOString(), ...extra,
  });
  const request = (query = {}) => ({ params: { customerId: '1' }, query: { month: '3', year: '2026', lang: 'en', ...query } });
  const report = async (list, query) => {
    TimeEntry.getByCustomerIdInRange.mockResolvedValue(list);
    const res = mockResponse();
    await controller.getMonthlyReport(request(query), res);
    return res.json.mock.calls[0][0];
  };

  beforeEach(() => {
    Customer.getById.mockReset().mockResolvedValue({ id: 1, name: 'Muster' });
    TimeEntry.getByCustomerIdInRange.mockReset();
    ReportStatus.get.mockReset().mockResolvedValue('draft');
  });

  test('1:05 h at 95.00 per hour is 102.92 with the hours 1.08, in the JSON and the CSV', async () => {
    const body = await report([at(65)], { amounts: '1' });
    TimeEntry.getByCustomerIdInRange.mockResolvedValue([at(65)]);
    const res = mockResponse();
    await controller.exportCsv(request({ amounts: '1' }), res);

    expect(body.entries[0].amount).toBe('102.92');
    expect(body.totalAmount).toBe('102.92');
    expect(body.projects).toEqual([{ projectId: 1, name: 'Web', hours: '1.08', hourlyRate: '95.00', amount: '102.92' }]);
    expect(body.totalHours).toBe('1.08');
    expect(res.send.mock.calls[0][0].split('\r\n')[1]).toBe('2026-03-02,08:00,09:05,Muster,Web,,1.08,95.00,102.92');
  });

  test('totalHours is the sum of the entries\' whole minutes / 60, not the sum of rounded decimals', async () => {
    // three entries of 20 minutes: 3 x 0.33 would be 0.99 h, but 60 minutes are 1.00 h
    const body = await report([at(20), at(20), at(20)]);

    expect(body.totalHours).toBe('1.00');
  });

  test('29 seconds count as no minute and 30 seconds as one in totalHours', async () => {
    const plus = (seconds) => at(0, { end_time: new Date(Date.parse('2026-03-02T08:00:00Z') + seconds * 1000).toISOString() });

    expect((await report([plus(29)])).totalHours).toBe('0.00');
    expect((await report([plus(30)])).totalHours).toBe('0.02');
    expect((await report([plus(29), plus(29), plus(29)])).totalHours).toBe('0.00');
  });

  test('a running entry counts 0 in totalHours and the project hours', async () => {
    const body = await report([at(60), at(0, { end_time: null })], { amounts: '1' });

    expect(body.totalHours).toBe('1.00');
    expect(body.projects[0].hours).toBe('1.00');
  });

  test('a backwards entry keeps its negative minutes in totalHours but counts 0 in the project line', async () => {
    const body = await report([at(-60), at(90)], { amounts: '1' });

    expect(body.totalHours).toBe('0.50');
    expect(body.projects[0].hours).toBe('1.50');
  });

  test.each([
    [6, '0.17', 10],
    [12, '0.08', 5],
  ])('%p entries rounded to %p billed hours (%p minutes) total 1.00 hours in the JSON', async (count, billed) => {
    const list = Array.from({ length: count }, () => at(7, { billed_hours: billed }));
    const body = await report(list);

    expect(body.totalHours).toBe('1.00');
  });

  test('the CSV hours of each entry are its whole minutes / 60: 5 minutes 0,08 in German and 0.08 in English', async () => {
    TimeEntry.getByCustomerIdInRange.mockResolvedValue([at(5)]);
    const de = mockResponse();
    const en = mockResponse();

    await controller.exportCsv(request({ lang: 'de' }), de);
    await controller.exportCsv(request({ lang: 'en' }), en);

    expect(de.send.mock.calls[0][0].split('\r\n')[1]).toMatch(/;0,08$/);
    expect(en.send.mock.calls[0][0].split('\r\n')[1]).toMatch(/,0\.08$/);
  });
});

describe('reportController with the report language of a customer', () => {
  const entry = { id: 1, start_time: '2026-03-02T08:00:00Z', end_time: '2026-03-02T09:30:00Z', project_name: 'Web', description: 'x', hourly_rate: '80.00' };
  const request = (query = {}) => ({ params: { customerId: '1' }, query: { month: '3', year: '2026', ...query } });

  const customer = (reportLanguage) => {
    Customer.getById.mockReset().mockResolvedValue({ id: 1, name: 'Muster', report_language: reportLanguage });
    TimeEntry.getByCustomerIdInRange.mockReset().mockResolvedValue([entry]);
  };

  beforeEach(() => {
    generateReportPDF.mockClear();
  });

  test.each([
    ['de', 'en', 'abrechnung-Muster-2026-3'],
    ['en', 'de', 'time-report-Muster-2026-3'],
    ['en', undefined, 'time-report-Muster-2026-3'],
    ['de', 'fr', 'abrechnung-Muster-2026-3'],
  ])('the PDF of a customer with the language %s ignores the app language %s', async (own, app, fileName) => {
    customer(own);
    const res = mockResponse();

    await controller.generatePDF(request({ lang: app }), res);

    expect(generateReportPDF).toHaveBeenCalledWith(expect.any(Array), expect.objectContaining({ locale: own }));
    expect(res.headers['Content-Disposition']).toBe(`attachment; filename=${fileName}.pdf`);
  });

  test.each([['en'], ['de'], [undefined]])('the PDF of a customer without a language follows the app language %s', async (app) => {
    customer(null);
    const res = mockResponse();

    await controller.generatePDF(request({ lang: app }), res);

    expect(generateReportPDF).toHaveBeenCalledWith(expect.any(Array), expect.objectContaining({ locale: app }));
  });

  test.each([['en'], ['de']])('a customer record without the field (undefined) follows the app language %s in PDF and CSV', async (app) => {
    customer(undefined);
    const res = mockResponse();
    const csv = mockResponse();

    await controller.generatePDF(request({ lang: app }), res);
    await controller.exportCsv(request({ lang: app }), csv);

    expect(generateReportPDF).toHaveBeenCalledWith(expect.any(Array), expect.objectContaining({ locale: app }));
    expect(csv.send.mock.calls[0][0]).toContain(app === 'en' ? 'Date,Start,End' : 'Datum;Beginn;Ende');
  });

  test('the preview of the PDF uses the customer language too', async () => {
    customer('en');
    const res = mockResponse();

    await controller.generatePDF(request({ lang: 'de', inline: '1' }), res);

    expect(generateReportPDF).toHaveBeenCalledWith(expect.any(Array), expect.objectContaining({ locale: 'en' }));
    expect(res.headers['Content-Disposition']).toBe('inline; filename=time-report-Muster-2026-3.pdf');
  });

  test('the CSV of an English customer has English titles, decimal points and file name although the app is German', async () => {
    customer('en');
    const res = mockResponse();

    await controller.exportCsv(request({ lang: 'de' }), res);

    expect(res.headers['Content-Disposition']).toBe('attachment; filename=time-report-Muster-2026-3.csv');
    expect(res.send.mock.calls[0][0]).toBe(
      '\uFEFFDate,Start,End,Customer,Project,Description,Hours\r\n2026-03-02,08:00,09:30,Muster,Web,x,1.50\r\n'
    );
  });

  test('the CSV of a German customer has German titles and decimal commas although the app is English', async () => {
    customer('de');
    const res = mockResponse();

    await controller.exportCsv(request({ lang: 'en' }), res);

    expect(res.headers['Content-Disposition']).toBe('attachment; filename=abrechnung-Muster-2026-3.csv');
    expect(res.send.mock.calls[0][0]).toBe(
      '\uFEFFDatum;Beginn;Ende;Kunde;Projekt;Beschreibung;Stunden\r\n2026-03-02;08:00;09:30;Muster;Web;x;1,50\r\n'
    );
  });

  test('the CSV of a customer without a language follows the app language', async () => {
    customer(null);
    const english = mockResponse();
    const german = mockResponse();

    await controller.exportCsv(request({ lang: 'en' }), english);
    await controller.exportCsv(request({ lang: 'de' }), german);

    expect(english.send.mock.calls[0][0]).toContain('Date,Start,End');
    expect(german.send.mock.calls[0][0]).toContain('Datum;Beginn;Ende');
  });

  test('two reports in a row in different languages do not mix them', async () => {
    const englishRes = mockResponse();
    const germanRes = mockResponse();

    customer('en');
    await controller.exportCsv(request({ lang: 'de' }), englishRes);
    customer('de');
    await controller.exportCsv(request({ lang: 'en' }), germanRes);

    expect(englishRes.send.mock.calls[0][0]).toContain('Date,Start,End');
    expect(germanRes.send.mock.calls[0][0]).toContain('Datum;Beginn;Ende');
  });

  test('the report data of the JSON report does not depend on the language', async () => {
    customer('en');
    ReportStatus.get.mockResolvedValue('draft');
    const res = mockResponse();

    await controller.getMonthlyReport(request({ lang: 'de' }), res);

    expect(res.status).not.toHaveBeenCalledWith(500);
    expect(res.json.mock.calls[0][0]).not.toHaveProperty('lang');
  });
});

describe('reportController with a billable unit', () => {
  const work = (id, projectId, name, rate, start, end, extra = {}) => ({ id, project_id: projectId, project_name: name, hourly_rate: rate, description: null, start_time: `2026-03-${start}Z`, end_time: end ? `2026-03-${end}Z` : null, ...extra });
  const entries = [
    work(1, 1, 'Web', '90.00', '02T08:00:00', '02T08:40:00'),
    work(2, 2, 'App', '50.00', '03T08:00:00', '03T08:10:00'),
    work(3, 1, 'Web', '90.00', '04T08:00:00', '04T08:30:00'),
  ];
  const request = (query = {}) => ({ params: { customerId: '1' }, query: { month: '3', year: '2026', ...query } });
  const withUnit = (unit, extra = {}) => Settings.get.mockResolvedValue({ ...NO_ROUNDING, billableUnitMinutes: unit, ...extra });
  const json = async (query, list = entries) => {
    TimeEntry.getByCustomerIdInRange.mockResolvedValue(list);
    const res = mockResponse();
    await controller.getMonthlyReport(request(query), res);
    return res.json.mock.calls[0][0];
  };

  beforeEach(() => {
    Customer.getById.mockResolvedValue({ id: 1, name: 'Muster' });
    ReportStatus.get.mockResolvedValue('draft');
    TimeEntry.getByCustomerIdInRange.mockResolvedValue(entries);
    generateReportPDF.mockClear();
  });

  test('the JSON report is unchanged with a unit of 0', async () => {
    withUnit(0);

    const body = await json();

    expect(Object.keys(body)).toEqual(['customerId', 'month', 'year', 'status', 'entries', 'totalHours']);
    expect(body.totalHours).toBe('1.33');
  });

  test('without amounts, it names the unit and has projects with hours and adjustment only; the total is the billed hours', async () => {
    withUnit(60);

    const body = await json();

    expect(body.billableUnit).toBe(60);
    expect(body.projects).toEqual([
      { projectId: 1, name: 'Web', hours: '2.00', adjustmentHours: '0.83' },
      { projectId: 2, name: 'App', hours: '1.00', adjustmentHours: '0.83' },
    ]);
    // 70 minutes -> 120 and 10 -> 60: 3 hours
    expect(body.totalHours).toBe('3.00');
    expect(body).not.toHaveProperty('totalAmount');
    expect(body.entries).toBe(entries);
  });

  test('with amounts, the amount of a project is the billed hours x its rate and the total is the sum of the projects', async () => {
    withUnit(60);

    const body = await json({ amounts: '1' });

    expect(body.projects).toEqual([
      { projectId: 1, name: 'Web', hours: '2.00', adjustmentHours: '0.83', hourlyRate: '90.00', amount: '180.00', adjustmentAmount: '75.00' },
      { projectId: 2, name: 'App', hours: '1.00', adjustmentHours: '0.83', hourlyRate: '50.00', amount: '50.00', adjustmentAmount: '41.67' },
    ]);
    expect(body.totalAmount).toBe('230.00');
    expect(body.entries.map((entry) => entry.amount)).toEqual(['60.00', '8.33', '45.00']);
    const entryTotal = body.entries.reduce((sum, entry) => sum + Number(entry.amount), 0);
    const adjustments = body.projects.reduce((sum, p) => sum + Number(p.adjustmentAmount), 0);
    expect(entryTotal + adjustments).toBeCloseTo(230, 2);
  });

  test('a half hour unit', async () => {
    withUnit(30);

    const body = await json({ amounts: '1' });

    expect(body.billableUnit).toBe(30);
    expect(body.projects.map((p) => p.hours)).toEqual(['1.50', '0.50']);
    expect(body.totalHours).toBe('2.00');
  });

  test('a project exactly on the unit has an adjustment of 0.00', async () => {
    withUnit(60);

    const body = await json({ amounts: '1' }, [work(1, 1, 'Web', '80.00', '02T08:00:00', '02T09:00:00')]);

    expect(body.projects).toEqual([{ projectId: 1, name: 'Web', hours: '1.00', adjustmentHours: '0.00', hourlyRate: '80.00', amount: '80.00', adjustmentAmount: '0.00' }]);
    expect(body.totalHours).toBe('1.00');
  });

  test('a month without entries has the unit, no projects and 0 hours', async () => {
    withUnit(60);

    const body = await json({ amounts: '1' }, []);

    expect(body).toMatchObject({ billableUnit: 60, projects: [], totalHours: '0.00', totalAmount: '0.00' });
  });

  test('only a running entry has 0 hours and no adjustment', async () => {
    withUnit(60);

    const body = await json({}, [work(1, 1, 'Web', '80.00', '02T08:00:00', null)]);

    expect(body.projects).toEqual([{ projectId: 1, name: 'Web', hours: '0.00', adjustmentHours: '0.00' }]);
    expect(body.totalHours).toBe('0.00');
  });

  test('an entry that ends before it starts counts 0 hours toward its project', async () => {
    withUnit(60);

    const body = await json({}, [work(1, 1, 'Web', '80.00', '02T09:00:00', '02T08:00:00'), work(2, 1, 'Web', '80.00', '03T08:00:00', '03T08:10:00')]);

    expect(body.projects[0]).toMatchObject({ hours: '1.00', adjustmentHours: '0.83' });
  });

  test('rounds the entries first and then the project', async () => {
    withUnit(60, { roundingMinutes: 15, roundingDirection: 'up' });
    // 10 minutes each, three entries: 3 x 0:15 = 0:45 -> 1:00
    const three = [2, 3, 4].map((day) => work(day, 1, 'Web', '80.00', `0${day}T08:00:00`, `0${day}T08:10:00`));

    const body = await json({ amounts: '1' }, three);

    expect(body.rounding).toEqual({ minutes: 15, direction: 'up' });
    expect(body.projects[0]).toMatchObject({ hours: '1.00', adjustmentHours: '0.25', amount: '80.00', adjustmentAmount: '20.00' });
    expect(body.totalHours).toBe('1.00');
  });

  test('sums the hours per task before the unit with group=task', async () => {
    withUnit(60);
    const tasks = [
      work(1, 1, 'Web', '80.00', '02T08:00:00', '02T08:20:00', { task: 'Fix' }),
      work(2, 1, 'Web', '80.00', '02T10:00:00', '02T10:20:00', { task: 'fix' }),
    ];

    const grouped = await json({ group: 'task', amounts: '1' }, tasks);
    const detailed = await json({ amounts: '1' }, tasks);

    expect(grouped.entries).toHaveLength(1);
    // The project's hours and amount are the same; only the cents of the entry rows (and so of the adjustment) may differ by rounding
    expect(grouped.projects.map(({ hours, amount }) => ({ hours, amount }))).toEqual(detailed.projects.map(({ hours, amount }) => ({ hours, amount })));
    expect(grouped.totalHours).toBe(detailed.totalHours);
    expect(grouped.totalAmount).toBe(detailed.totalAmount);
  });

  test('the PDF gets the unit of the settings, also without amounts', async () => {
    withUnit(30);

    await controller.generatePDF(request(), mockResponse());

    expect(generateReportPDF.mock.calls[0][1]).toEqual(expect.objectContaining({ unit: 30 }));
    expect(generateReportPDF.mock.calls[0][1]).not.toHaveProperty('amounts');
  });

  test('the PDF gets unit 0 when the setting is off or missing', async () => {
    withUnit(0);
    await controller.generatePDF(request(), mockResponse());
    withUnit(undefined);
    await controller.generatePDF(request(), mockResponse());

    expect(generateReportPDF.mock.calls.map((call) => call[1].unit)).toEqual([0, 0]);
  });

  test('the CSV has the adjustment rows only with a unit', async () => {
    const csv = async () => {
      const res = mockResponse();
      await controller.exportCsv(request({ lang: 'en' }), res);
      return res.send.mock.calls[0][0].split('\r\n');
    };
    withUnit(0);
    const plain = await csv();
    withUnit(60);
    const rounded = await csv();

    expect(plain.filter(Boolean)).toHaveLength(4);
    expect(rounded.filter(Boolean).slice(4)).toEqual([',,,Muster,Web,Rounding up to 1 hour,0.83', ',,,Muster,App,Rounding up to 1 hour,0.83']);
  });

  test('the hours of the JSON report equal the hours of the CSV', async () => {
    withUnit(60);
    const res = mockResponse();
    await controller.exportCsv(request({ lang: 'en' }), res);
    const lines = res.send.mock.calls[0][0].split('\r\n').slice(1).filter(Boolean);
    const csvHours = lines.reduce((sum, line) => sum + Number(line.split(',').at(-1)), 0);

    const body = await json();

    expect(csvHours).toBeCloseTo(Number(body.totalHours), 1);
  });
});

describe('reportController.exportAllCsv', () => {
  const entry = (id, customer, own = {}) => ({
    id, customer_id: customer, customer_name: `K${customer}`, project_id: id, project_name: `P${id}`, description: `E${id}`,
    start_time: `2026-03-0${id}T08:00:00Z`, end_time: `2026-03-0${id}T09:10:00Z`, ...own,
  });
  const request = (query = {}) => ({ query: { month: '3', year: '2026', lang: 'en', ...query } });
  const call = async (entries, query, settings = {}) => {
    TimeEntry.getInRange.mockReset().mockResolvedValue(entries);
    Settings.get.mockResolvedValue({ ...NO_ROUNDING, ...settings });
    const res = mockResponse();
    await controller.exportAllCsv(request(query), res);
    return res;
  };
  const rows = (res) => res.send.mock.calls[0][0].slice(1).split('\r\n').slice(1, -1);

  beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => {}));
  afterEach(() => console.error.mockRestore());

  test('asks for the month in the time zone of the browser', async () => {
    await call([entry(1, 1)], { month: '10', tz: 'Europe/Berlin' });

    expect(TimeEntry.getInRange).toHaveBeenCalledWith('2026-09-30T22:00:00.000Z', '2026-10-31T23:00:00.000Z', 'Europe/Berlin');
  });

  test.each([{ month: '13' }, { month: undefined }, { year: 'x' }])('answers 400 for an invalid month %p', async (query) => {
    const res = await call([entry(1, 1)], query);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(TimeEntry.getInRange).not.toHaveBeenCalled();
  });

  test('answers 404 for a month without entries', async () => {
    const res = await call([]);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.send).not.toHaveBeenCalled();
  });

  test('answers 500 when the entries cannot be read', async () => {
    TimeEntry.getInRange.mockReset().mockRejectedValue(new Error('db down'));
    const res = mockResponse();

    await controller.exportAllCsv(request(), res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'Failed to export CSV report' });
  });

  test('answers 500 when the settings cannot be read', async () => {
    TimeEntry.getInRange.mockReset().mockResolvedValue([entry(1, 1)]);
    Settings.get.mockRejectedValue(new Error('db down'));
    const res = mockResponse();

    await controller.exportAllCsv(request(), res);

    expect(res.status).toHaveBeenCalledWith(500);
  });

  test('lists the entries newest first, each with the name of its customer', async () => {
    const res = await call([entry(1, 1), entry(2, 2), entry(3, 1)]);

    expect(rows(res).map((r) => r.split(',').slice(0, 4).join(','))).toEqual([
      '2026-03-03,08:00,09:10,K1', '2026-03-02,08:00,09:10,K2', '2026-03-01,08:00,09:10,K1',
    ]);
  });

  test('rounds by the global rule for customers without their own', async () => {
    const res = await call([entry(1, 1)], {}, { roundingMinutes: 30, roundingDirection: 'up' });

    expect(rows(res)[0]).toMatch(/,1\.50$/);
  });

  test('rounds each customer by its own rule, also when the global rule is off', async () => {
    const own = { customer_rounding_minutes: 60, customer_rounding_direction: 'up' };
    const res = await call([entry(1, 1), entry(2, 2, own)]);

    expect(rows(res).map((r) => r.split(',').pop())).toEqual(['2.00', '1.17']);
  });

  test('a customer rule of its own wins over the global rule', async () => {
    const own = { customer_rounding_minutes: 15, customer_rounding_direction: 'nearest' };
    const res = await call([entry(1, 1, own), entry(2, 2)], {}, { roundingMinutes: 60, roundingDirection: 'up' });

    expect(rows(res).map((r) => r.split(',').pop())).toEqual(['2.00', '1.25']);
  });

  test('adds an adjustment row per customer and project with the global billable unit', async () => {
    const res = await call([entry(1, 1), entry(2, 2)], {}, { billableUnitMinutes: 60 });

    const adjustments = rows(res).filter((r) => r.includes('Rounding up to 1 hour'));
    expect(adjustments.map((r) => r.split(',')[3])).toEqual(['K2', 'K1']);
  });

  test('a customer without a unit of its own gets the global one, one with unit 0 gets none', async () => {
    const res = await call([entry(1, 1), entry(2, 2, { customer_billable_unit_minutes: 0 })], {}, { billableUnitMinutes: 60 });

    const adjustments = rows(res).filter((r) => r.includes('Rounding up'));
    expect(adjustments).toHaveLength(1);
    expect(adjustments[0]).toContain(',K1,');
  });

  test('the unit of a customer is applied to its own projects only', async () => {
    const res = await call([entry(1, 1, { customer_billable_unit_minutes: 30 }), entry(2, 2)]);

    const adjustments = rows(res).filter((r) => r.includes('Rounding up'));
    expect(adjustments).toHaveLength(1);
    expect(adjustments[0]).toContain('Rounding up to 0.5 hours');
  });

  test('keeps a running entry with an empty end and 0 hours', async () => {
    const res = await call([entry(1, 1, { end_time: null })]);

    expect(rows(res)).toEqual(['2026-03-01,08:00,,K1,P1,E1,0.00']);
  });

  test('a customer without entries in the month does not appear', async () => {
    Customer.getAll = jest.fn();
    const res = await call([entry(1, 1)]);

    expect(res.send.mock.calls[0][0]).not.toContain('K2');
    expect(Customer.getAll).not.toHaveBeenCalled();
  });
});
