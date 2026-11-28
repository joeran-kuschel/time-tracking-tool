jest.mock('../src/models/Customer');
jest.mock('../src/models/Session');
jest.mock('../src/models/Settings');
jest.mock('../src/models/Logo');
jest.mock('../src/models/Invoice');
jest.mock('../src/models/InvoiceCounter');
jest.mock('../src/models/TimeEntry');

const Customer = require('../src/models/Customer');
const Session = require('../src/models/Session');
const Settings = require('../src/models/Settings');
const Logo = require('../src/models/Logo');
const Invoice = require('../src/models/Invoice');
const InvoiceCounter = require('../src/models/InvoiceCounter');
const TimeEntry = require('../src/models/TimeEntry');
const { png, upload } = require('./helpers/images');
const { createApp, parseOrigins } = require('../src/app');

const FRONTEND = 'http://localhost';
const LOGGED_IN = { Cookie: 'session=abc' };
let server;
let baseUrl;

beforeAll((done) => {
  server = createApp({ corsOrigins: [FRONTEND, 'http://localhost:5173'] }).listen(0, () => {
    baseUrl = `http://127.0.0.1:${server.address().port}`;
    done();
  });
});

afterAll((done) => {
  server.close(done);
});

beforeEach(() => {
  jest.clearAllMocks();
  Session.findUser.mockResolvedValue({ id: 1, email: 'me@example.com' });
  Customer.create.mockResolvedValue({ id: 1, name: 'Muster' });
  Customer.delete.mockResolvedValue({ id: 1 });
});

describe('CORS', () => {
  test('lets the frontend\'s origin read answers and the download file name', async () => {
    const response = await fetch(`${baseUrl}/health`, { headers: { Origin: FRONTEND } });

    expect(response.headers.get('access-control-allow-origin')).toBe(FRONTEND);
    expect(response.headers.get('access-control-expose-headers')).toBe('Content-Disposition');
  });

  test('lets the frontend send the login cookie', async () => {
    const response = await fetch(`${baseUrl}/health`, { headers: { Origin: FRONTEND } });

    expect(response.headers.get('access-control-allow-credentials')).toBe('true');
  });

  test('gives other origins no permission to read answers', async () => {
    const response = await fetch(`${baseUrl}/health`, { headers: { Origin: 'https://evil.example' } });

    expect(response.headers.get('access-control-allow-origin')).toBeNull();
  });

  test('allows a DELETE from the frontend in the preflight, but not from other origins', async () => {
    const preflight = (origin) => fetch(`${baseUrl}/api/customers/1`, {
      method: 'OPTIONS',
      headers: { Origin: origin, 'Access-Control-Request-Method': 'DELETE' },
    });

    expect((await preflight(FRONTEND)).headers.get('access-control-allow-origin')).toBe(FRONTEND);
    expect((await preflight('https://evil.example')).headers.get('access-control-allow-origin')).toBeNull();
  });
});

describe('request bodies', () => {
  test('reads JSON', async () => {
    const response = await fetch(`${baseUrl}/api/customers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...LOGGED_IN },
      body: JSON.stringify({ name: 'Muster' }),
    });

    expect(response.status).toBe(201);
    expect(Customer.create).toHaveBeenCalledWith('Muster', null, undefined, undefined, {}, undefined);
  });

  test('ignores form data, which other sites can send without a CORS check', async () => {
    const response = await fetch(`${baseUrl}/api/customers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...LOGGED_IN },
      body: 'name=Spam',
    });

    expect(response.status).toBe(400);
    expect(Customer.create).not.toHaveBeenCalled();
  });

  test('refuses a change that comes from a page on another origin, even with a valid session', async () => {
    const response = await fetch(`${baseUrl}/api/customers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: 'https://evil.example', ...LOGGED_IN },
      body: 'name=Spam',
    });

    expect(response.status).toBe(403);
    expect(Customer.create).not.toHaveBeenCalled();
  });

  test('accepts a change from the frontend\'s origin', async () => {
    const response = await fetch(`${baseUrl}/api/customers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: FRONTEND, ...LOGGED_IN },
      body: JSON.stringify({ name: 'Muster' }),
    });

    expect(response.status).toBe(201);
  });
});

describe('settings', () => {
  const send = (method, body, headers = {}) => fetch(`${baseUrl}/api/settings`, {
    method,
    headers: { 'Content-Type': 'application/json', ...LOGGED_IN, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  test('GET answers with the settings of a logged-in user', async () => {
    Settings.get.mockResolvedValue({});

    const response = await send('GET');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({});
  });

  test('PUT saves and answers with all settings', async () => {
    Settings.update.mockResolvedValue({});

    const response = await send('PUT', {});

    expect(response.status).toBe(200);
    expect(Settings.update).toHaveBeenCalledWith({});
  });

  test('PUT with an unknown setting answers 400 and saves nothing', async () => {
    const response = await send('PUT', { rounding: 15 });

    expect(response.status).toBe(400);
    expect(Settings.update).not.toHaveBeenCalled();
  });

  test.each([true, false])('PUT saves showAmounts %p and answers with the stored settings', async (value) => {
    Settings.update.mockResolvedValue({ showAmounts: value });

    const response = await send('PUT', { showAmounts: value });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ showAmounts: value });
    expect(Settings.update).toHaveBeenCalledWith({ showAmounts: value });
  });

  test.each(['true', 1, null, {}])('PUT with showAmounts %p answers 400 and saves nothing', async (value) => {
    const response = await send('PUT', { showAmounts: value });

    expect(response.status).toBe(400);
    expect(Settings.update).not.toHaveBeenCalled();
  });

  test.each([
    [{ roundingMinutes: 0 }], [{ roundingMinutes: 5 }], [{ roundingMinutes: 10 }], [{ roundingMinutes: 15 }], [{ roundingMinutes: 30 }], [{ roundingMinutes: 60 }],
    [{ roundingDirection: 'up' }], [{ roundingDirection: 'nearest' }],
    [{ showRoundingNote: true }], [{ showRoundingNote: false }],
    [{ roundingMinutes: 15, roundingDirection: 'nearest', showRoundingNote: true }],
  ])('PUT saves the rounding setting %j', async (change) => {
    Settings.update.mockResolvedValue(change);

    const response = await send('PUT', change);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(change);
    expect(Settings.update).toHaveBeenCalledWith(change);
  });

  test.each([
    [{ roundingMinutes: 20 }], [{ roundingMinutes: 45 }], [{ roundingMinutes: 120 }], [{ roundingMinutes: -15 }], [{ roundingMinutes: '15' }], [{ roundingMinutes: 15.5 }],
    [{ roundingMinutes: null }], [{ roundingDirection: 'down' }], [{ roundingDirection: 'UP' }], [{ roundingDirection: 15 }],
    [{ showRoundingNote: 'true' }], [{ showRoundingNote: 1 }],
    [{ roundingMinutes: 15, roundingDirection: 'sideways' }],
  ])('PUT with the invalid rounding setting %j answers 400 and saves nothing', async (change) => {
    const response = await send('PUT', change);

    expect(response.status).toBe(400);
    expect(Settings.update).not.toHaveBeenCalled();
  });

  test.each([[{ weekStart: 'sunday' }], [{ weekStart: 'monday' }]])('PUT saves the first day of the week %j', async (change) => {
    Settings.update.mockResolvedValue(change);

    const response = await send('PUT', change);

    expect(response.status).toBe(200);
    expect(Settings.update).toHaveBeenCalledWith(change);
  });

  test.each([['friday'], [''], [null], [0]])('PUT with the first day of the week %j answers 400 and saves nothing', async (value) => {
    const response = await send('PUT', { weekStart: value });

    expect(response.status).toBe(400);
    expect(Settings.update).not.toHaveBeenCalled();
  });

  test.each([[{ defaultHourlyRate: 80 }], [{ defaultHourlyRate: 0 }], [{ defaultHourlyRate: null }]])('PUT saves the default rate %j', async (change) => {
    Settings.update.mockResolvedValue(change);

    const response = await send('PUT', change);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(change);
    expect(Settings.update).toHaveBeenCalledWith(change);
  });

  test.each([[-1], ['80'], [80.555], [1e8]])('PUT with the default rate %j answers 400 and saves nothing', async (value) => {
    const response = await send('PUT', { defaultHourlyRate: value });

    expect(response.status).toBe(400);
    expect(Settings.update).not.toHaveBeenCalled();
  });

  test('PUT with a valid and an unknown setting saves neither', async () => {
    const response = await send('PUT', { showAmounts: true, rounding: 15 });

    expect(response.status).toBe(400);
    expect(Settings.update).not.toHaveBeenCalled();
  });

  test('PUT with a JSON array answers 400', async () => {
    expect((await send('PUT', [])).status).toBe(400);
  });

  test('PUT from another origin is refused', async () => {
    const response = await send('PUT', {}, { Origin: 'https://evil.example' });

    expect(response.status).toBe(403);
    expect(Settings.update).not.toHaveBeenCalled();
  });
});

describe('parseOrigins', () => {
  test('splits a comma-separated list and trims it', () => {
    expect(parseOrigins(' http://localhost , https://zeit.example.de ')).toEqual(['http://localhost', 'https://zeit.example.de']);
  });

  test.each([undefined, '', ' , '])('has no origins for %p', (value) => {
    expect(parseOrigins(value)).toEqual([]);
  });
});

describe('the logo', () => {
  const logoRequest = (method, body, headers = {}) => fetch(`${baseUrl}/api/settings/logo`, {
    method,
    headers: { 'Content-Type': 'application/json', ...LOGGED_IN, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  test('PUT stores an image whose JSON body is far larger than the default limit of 100 kB', async () => {
    const big = Buffer.concat([png(4, 2), Buffer.alloc(900 * 1024)]);

    const response = await logoRequest('PUT', upload('image/png', big));

    expect(response.status).toBe(200);
    expect(Logo.set).toHaveBeenCalledWith('image/png', big);
  });

  test('PUT of a body above 1.5 MB answers 413 and stores nothing', async () => {
    const response = await logoRequest('PUT', { contentType: 'image/png', data: 'A'.repeat(1.6 * 1024 * 1024) });

    expect(response.status).toBe(413);
    expect(Logo.set).not.toHaveBeenCalled();
  });

  test('every other route keeps the small body limit', async () => {
    const response = await fetch(`${baseUrl}/api/customers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...LOGGED_IN },
      body: JSON.stringify({ name: 'x'.repeat(200 * 1024) }),
    });

    expect(response.status).toBe(413);
    expect(Customer.create).not.toHaveBeenCalled();
  });

  test('the settings route keeps it too', async () => {
    const response = await fetch(`${baseUrl}/api/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...LOGGED_IN },
      body: JSON.stringify({ senderName: 'x'.repeat(200 * 1024) }),
    });

    expect(response.status).toBe(413);
  });

  test.each([['GET'], ['PUT'], ['DELETE']])('%s needs a login, and a large body is not read without one', async (method) => {
    Session.findUser.mockResolvedValue(null);
    const body = method === 'PUT' ? upload('image/png', Buffer.concat([png(), Buffer.alloc(500 * 1024)])) : undefined;

    const response = await logoRequest(method, body, { Cookie: '' });

    expect(response.status).toBe(401);
    expect(Logo.get).not.toHaveBeenCalled();
    expect(Logo.set).not.toHaveBeenCalled();
    expect(Logo.remove).not.toHaveBeenCalled();
  });

  test('PUT refuses a request from another origin', async () => {
    const response = await logoRequest('PUT', upload('image/png', png()), { Origin: 'https://evil.example' });

    expect(response.status).toBe(403);
    expect(Logo.set).not.toHaveBeenCalled();
  });

  test('GET sends the stored image with its type, nosniff and no caching', async () => {
    const image = png(40, 20);
    Logo.get.mockResolvedValue({ contentType: 'image/png', data: image });

    const response = await logoRequest('GET');

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(Buffer.from(await response.arrayBuffer()).equals(image)).toBe(true);
  });

  test('GET answers 404 without a logo, and DELETE answers 204', async () => {
    Logo.get.mockResolvedValue(null);

    expect((await logoRequest('GET')).status).toBe(404);
    expect((await logoRequest('DELETE')).status).toBe(204);
    expect(Logo.remove).toHaveBeenCalled();
  });

  test('PUT with a body that is not JSON answers 400', async () => {
    const response = await fetch(`${baseUrl}/api/settings/logo`, {
      method: 'PUT',
      headers: { 'Content-Type': 'text/plain', ...LOGGED_IN },
      body: 'hello',
    });

    expect(response.status).toBe(400);
    expect(Logo.set).not.toHaveBeenCalled();
  });
});

describe('the billable unit of a customer, through the routes', () => {
  const send = (method, path, body) => fetch(`${baseUrl}/api/customers${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...LOGGED_IN },
    body: JSON.stringify(body),
  });

  test.each([[null], [0], [30], [60]])('POST and PUT pass %j on to the model', async (minutes) => {
    Customer.update.mockResolvedValue({ id: 1 });

    expect((await send('POST', '', { name: 'Muster', billableUnitMinutes: minutes })).status).toBe(201);
    expect((await send('PUT', '/1', { name: 'Muster', billableUnitMinutes: minutes })).status).toBe(200);

    expect(Customer.create).toHaveBeenCalledWith('Muster', null, undefined, undefined, {}, minutes);
    expect(Customer.update).toHaveBeenCalledWith('1', 'Muster', null, undefined, undefined, {}, minutes);
  });

  test.each([[15], ['30'], [true], [30.5], [[30]]])('refuses %j with 400', async (minutes) => {
    const created = await send('POST', '', { name: 'Muster', billableUnitMinutes: minutes });
    const changed = await send('PUT', '/1', { name: 'Muster', billableUnitMinutes: minutes });

    expect(created.status).toBe(400);
    expect(changed.status).toBe(400);
    expect((await created.json()).error).toMatch(/billableUnitMinutes/);
    expect(Customer.create).not.toHaveBeenCalled();
    expect(Customer.update).not.toHaveBeenCalled();
  });
});

describe('the address and tax ID of a customer, through the routes', () => {
  const send = (method, path, body) => fetch(`${baseUrl}/api/customers${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...LOGGED_IN },
    body: JSON.stringify(body),
  });

  test('POST passes them on to the model', async () => {
    const response = await send('POST', '', { name: 'Muster', address: 'Musterweg 1\n12345 Beispielstadt', taxId: 'DE123456789' });

    expect(response.status).toBe(201);
    expect(Customer.create).toHaveBeenCalledWith('Muster', null, undefined, undefined, { address: 'Musterweg 1\n12345 Beispielstadt', taxId: 'DE123456789' }, undefined);
  });

  test('PUT with only a name leaves them out, so the stored ones stay', async () => {
    Customer.update.mockResolvedValue({ id: 1, name: 'Neu' });

    const response = await send('PUT', '/1', { name: 'Neu' });

    expect(response.status).toBe(200);
    expect(Customer.update).toHaveBeenCalledWith('1', 'Neu', null, undefined, undefined, {}, undefined);
  });

  test('PUT with null removes them', async () => {
    Customer.update.mockResolvedValue({ id: 1, name: 'Neu' });

    await send('PUT', '/1', { name: 'Neu', address: null, taxId: null });

    expect(Customer.update).toHaveBeenCalledWith('1', 'Neu', null, undefined, undefined, { address: null, taxId: null }, undefined);
  });

  test.each([
    ['an address of 7 lines', { address: '1\n2\n3\n4\n5\n6\n7' }],
    ['an address with a tab', { address: 'a\tb' }],
    ['an address that is too long', { address: 'x'.repeat(301) }],
    ['a tax ID of two lines', { taxId: 'a\nb' }],
    ['a tax ID with spaces at the ends', { taxId: ' DE1 ' }],
  ])('refuses %s with 400 and saves nothing', async (_, extra) => {
    const post = await send('POST', '', { name: 'Muster', ...extra });
    const put = await send('PUT', '/1', { name: 'Muster', ...extra });

    expect(post.status).toBe(400);
    expect(put.status).toBe(400);
    expect(Customer.create).not.toHaveBeenCalled();
    expect(Customer.update).not.toHaveBeenCalled();
  });

  test('without a login nothing is saved', async () => {
    const response = await fetch(`${baseUrl}/api/customers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Muster', address: 'x' }),
    });

    expect(response.status).toBe(401);
    expect(Customer.create).not.toHaveBeenCalled();
  });
});

describe('the invoices, through the routes', () => {
  const url = (path) => `${baseUrl}/api/invoices${path}`;
  const json = (method, path, body, headers = LOGGED_IN) => fetch(url(path), { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const BODY = { customerId: 1, from: '2026-02-01', to: '2026-02-28', tz: 'Europe/Berlin', invoiceDate: '2026-03-05' };

  beforeEach(() => {
    Customer.getById.mockResolvedValue({ id: 1, name: 'Muster', address: 'Weg 1', tax_id: null, report_language: null });
    Settings.get.mockResolvedValue({ senderName: 'Jana', senderAddress: 'Weg 5', senderEmail: null, senderTaxId: '1', senderBankDetails: null, vatMode: 'regular', vatRate: 19, invoiceNumberPattern: '{YYYY}-{NNNN}', roundingMinutes: 0 });
    TimeEntry.getByCustomerIdInRange.mockResolvedValue([{ project_id: 1, project_name: 'Website', hourly_rate: '80.00', start_time: '2026-02-02T08:00:00Z', end_time: '2026-02-02T09:00:00Z' }]);
    InvoiceCounter.next.mockResolvedValue(1);
  });

  test.each([
    ['POST', '/preview', BODY], ['POST', '', BODY], ['GET', '', undefined], ['GET', '/1/pdf', undefined], ['DELETE', '/1', undefined],
  ])('%s /api/invoices%s needs a login and does nothing without one', async (method, path, body) => {
    Session.findUser.mockResolvedValue(null);

    const response = await json(method, path, body, {});

    expect(response.status).toBe(401);
    expect(Invoice.create).not.toHaveBeenCalled();
    expect(Invoice.getAll).not.toHaveBeenCalled();
    expect(Invoice.getPdf).not.toHaveBeenCalled();
    expect(Invoice.delete).not.toHaveBeenCalled();
    expect(TimeEntry.getByCustomerIdInRange).not.toHaveBeenCalled();
  });

  test('POST /preview answers with the lines and totals', async () => {
    const response = await json('POST', '/preview', BODY);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ number: '2026-0001', net: '80.00', vat: '15.20', gross: '95.20', missing: [] });
  });

  test('POST creates the invoice and answers 201; the PDF is made inside the model call', async () => {
    Invoice.create.mockImplementation(async (data, render) => {
      const pdf = await render('2026-0001');
      expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
      return { id: 1, number: '2026-0001', customer_id: 1, customer_name: 'Muster', invoice_date: '2026-03-05', period_from: '2026-02-01', period_to: '2026-02-28', language: 'de', vat_mode: 'regular', vat_rate: 19, net_cents: 8000, vat_cents: 1520, gross_cents: 9520, created_at: 'now' };
    });
    Logo.get.mockResolvedValue(null);

    const response = await json('POST', '', BODY);

    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ id: 1, number: '2026-0001', gross: '95.20' });
  });

  test('POST answers 422 with what is missing', async () => {
    Customer.getById.mockResolvedValue({ id: 1, name: 'Muster', address: null });

    const response = await json('POST', '', BODY);

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: 'Details for the invoice are missing', missing: ['customerAddress'] });
  });

  test('POST answers 400 for a body that is not JSON-valid for the request, and ignores form data', async () => {
    const form = await fetch(url(''), { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...LOGGED_IN }, body: 'customerId=1&from=2026-02-01&to=2026-02-28' });

    expect(form.status).toBe(400);
    expect(Invoice.create).not.toHaveBeenCalled();
  });

  test('GET lists them, GET /:id/pdf sends the stored file, DELETE answers 204', async () => {
    Invoice.getAll.mockResolvedValue([]);
    Invoice.getPdf.mockResolvedValue({ number: '2026-0001', pdf: Buffer.from('%PDF-stored') });
    Invoice.delete.mockResolvedValue('2026-0001');

    const list = await json('GET', '', undefined);
    const pdf = await json('GET', '/1/pdf', undefined);
    const removed = await json('DELETE', '/1', undefined);

    expect(await list.json()).toEqual([]);
    expect(pdf.headers.get('content-type')).toBe('application/pdf');
    expect(pdf.headers.get('content-disposition')).toBe('attachment; filename=invoice-2026-0001.pdf');
    expect(await pdf.text()).toBe('%PDF-stored');
    expect(removed.status).toBe(204);
  });

  test('a path with something other than an id is a 404 and does not reach the model', async () => {
    const pdf = await json('GET', '/abc/pdf', undefined);
    const removed = await json('DELETE', '/1%3B%20DROP', undefined);

    expect(pdf.status).toBe(404);
    expect(removed.status).toBe(404);
    expect(Invoice.getPdf).not.toHaveBeenCalled();
    expect(Invoice.delete).not.toHaveBeenCalled();
  });

  test('another origin gets no permission to read the list in a browser (no CORS header)', async () => {
    Invoice.getAll.mockResolvedValue([]);

    const response = await fetch(url(''), { headers: { ...LOGGED_IN, Origin: 'https://evil.example' } });

    expect(response.headers.get('access-control-allow-origin')).toBeNull();
  });
});
