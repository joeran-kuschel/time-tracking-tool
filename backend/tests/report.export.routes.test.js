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
let customerId;

const get = (query, headers = LOGGED_IN) =>
  fetch(`${baseUrl}/api/reports/customer/${customerId}/csv?${query}`, { headers });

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

  customerId = (await mockPool.query("INSERT INTO customers (name) VALUES ('Muster GmbH') RETURNING id")).rows[0].id;
  const projectId = (await mockPool.query("INSERT INTO projects (customer_id, name, hourly_rate) VALUES ($1, 'Website', 80) RETURNING id", [customerId])).rows[0].id;
  await mockPool.query(
    `INSERT INTO time_entries (project_id, start_time, end_time, description) VALUES
      ($1, '2026-09-21 08:00:00', '2026-09-21 09:30:00', 'Konzept; "Phase 1"'),
      ($1, '2026-09-22 08:00:00', NULL, '=SUM(A1)')`,
    [projectId]
  );
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('GET /api/reports/customer/:id/csv', () => {
  test('answers 401 without a login', async () => {
    const response = await get('month=9&year=2026', {});

    expect(response.status).toBe(401);
  });

  test('downloads the month as a German CSV with BOM, header and rows', async () => {
    const response = await get('month=9&year=2026&lang=de');
    // response.text() would strip the BOM, so read the bytes
    const bytes = Buffer.from(await response.arrayBuffer());
    const body = bytes.toString('utf8');

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(response.headers.get('content-disposition')).toBe('attachment; filename="abrechnung-Muster GmbH-2026-9.csv"');
    expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(body.slice(1).split('\r\n')).toEqual([
      'Datum;Beginn;Ende;Kunde;Projekt;Beschreibung;Stunden',
      "2026-09-22;08:00;;Muster GmbH;Website;'=SUM(A1);0,00",
      '2026-09-21;08:00;09:30;Muster GmbH;Website;"Konzept; ""Phase 1""";1,50',
      '',
    ]);
  });

  test('downloads the English CSV with commas and decimal points', async () => {
    const response = await get('month=9&year=2026&lang=en');
    const lines = Buffer.from(await response.arrayBuffer()).toString('utf8').slice(1).split('\r\n');

    expect(response.headers.get('content-disposition')).toBe('attachment; filename="time-report-Muster GmbH-2026-9.csv"');
    expect(lines[0]).toBe('Date,Start,End,Customer,Project,Description,Hours');
    expect(lines[2]).toBe('2026-09-21,08:00,09:30,Muster GmbH,Website,"Konzept; ""Phase 1""",1.50');
  });

  test('answers 400 for an invalid month', async () => {
    const response = await get('month=13&year=2026');

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'month (1-12) and year are required' });
  });

  test('answers 404 for a month without entries', async () => {
    const response = await get('month=8&year=2026');

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: 'No time entries found for the specified month' });
  });

  describe('edge cases', () => {
    const lines = async (response) => Buffer.from(await response.arrayBuffer()).toString('utf8').slice(1).split('\r\n');
    const addEntry = async (customer, start, end, description, projectName = 'Edge') => {
      const projectId = (await mockPool.query('INSERT INTO projects (customer_id, name, hourly_rate) VALUES ($1, $2, 80) RETURNING id', [customer, projectName])).rows[0].id;
      await mockPool.query('INSERT INTO time_entries (project_id, start_time, end_time, description) VALUES ($1, $2, $3, $4)', [projectId, start, end, description]);
    };

    test('puts an entry from New Year\'s Eve into January in a time zone ahead of UTC, and into December without one', async () => {
      await addEntry(customerId, '2026-12-31 23:30:00', '2026-12-31 23:45:00', 'Silvester');

      const january = await lines(await get('month=1&year=2027&lang=en&tz=Europe%2FBerlin'));
      const december = await lines(await get('month=12&year=2026&lang=en'));

      expect(january[1]).toBe('2027-01-01,00:30,00:45,Muster GmbH,Edge,Silvester,0.25');
      expect(december).toContain('2026-12-31,23:30,23:45,Muster GmbH,Edge,Silvester,0.25');
      expect((await get('month=1&year=2027&lang=en')).status).toBe(404);
    });

    test('excludes the entry that starts at the end of the month in the time zone', async () => {
      await addEntry(customerId, '2026-09-30 22:00:00', '2026-09-30 23:00:00', 'Next month');

      const september = await lines(await get('month=9&year=2026&lang=en&tz=Europe%2FBerlin'));

      expect(september).toHaveLength(4);
      expect(september.join('\n')).not.toContain('Next month');
    });

    test('falls back to UTC for an invalid time zone and to German for an unknown language', async () => {
      const response = await get('month=9&year=2026&lang=fr&tz=Not%2FAZone');
      const body = await lines(response);

      expect(response.status).toBe(200);
      expect(response.headers.get('content-disposition')).toContain('abrechnung-');
      expect(body[0]).toBe('Datum;Beginn;Ende;Kunde;Projekt;Beschreibung;Stunden');
      expect(body[2]).toContain('2026-09-21;08:00;09:30;');
    });

    test('contains only the entries of the requested customer', async () => {
      const other = (await mockPool.query("INSERT INTO customers (name) VALUES ('Andere AG') RETURNING id")).rows[0].id;
      await addEntry(other, '2026-09-23 08:00:00', '2026-09-23 10:00:00', 'fremd');

      const body = (await lines(await get('month=9&year=2026&lang=en'))).join('\n');

      expect(body).not.toContain('fremd');
      expect(body).not.toContain('Andere AG');
    });

    test('keeps a multi-line and a very long description in one field', async () => {
      const long = 'x'.repeat(5000);
      await addEntry(customerId, '2026-09-24 08:00:00', '2026-09-24 09:00:00', `Zeile 1\nZeile 2\r\n${long}`);

      const body = Buffer.from(await (await get('month=9&year=2026&lang=en')).arrayBuffer()).toString('utf8');

      expect(body).toContain(`"Zeile 1\nZeile 2\r\n${long}"`);
    });

    test.each([
      ['a leading tab', '\tBeschreibung', "'\tBeschreibung"],
      ['a leading minus', '-5 Stunden', "'-5 Stunden"],
      ['an at sign', '@team', "'@team"],
      ['only spaces', '   ', '   '],
    ])('writes a description with %s as plain text', async (_name, description, written) => {
      await addEntry(customerId, '2026-09-25 08:00:00', '2026-09-25 09:00:00', description);

      const body = (await lines(await get('month=9&year=2026&lang=en'))).find((line) => line.startsWith('2026-09-25'));

      expect(body).toBe(`2026-09-25,08:00,09:00,Muster GmbH,Edge,${written},1.00`);
    });

    test('protects a customer and a project name that look like formulas', async () => {
      const evil = (await mockPool.query("INSERT INTO customers (name) VALUES ('=HYPERLINK(1)') RETURNING id")).rows[0].id;
      await addEntry(evil, '2026-09-26 08:00:00', '2026-09-26 09:00:00', 'x', '+cmd');

      const response = await fetch(`${baseUrl}/api/reports/customer/${evil}/csv?month=9&year=2026&lang=en`, { headers: LOGGED_IN });

      expect((await lines(response))[1]).toBe("2026-09-26,08:00,09:00,'=HYPERLINK(1),'+cmd,x,1.00");
    });

    test('writes an empty description as an empty field', async () => {
      await addEntry(customerId, '2026-09-27 08:00:00', '2026-09-27 09:00:00', '');

      const body = (await lines(await get('month=9&year=2026&lang=en'))).find((line) => line.startsWith('2026-09-27'));

      expect(body).toBe('2026-09-27,08:00,09:00,Muster GmbH,Edge,,1.00');
    });

    test('answers 404 for an unknown customer', async () => {
      const response = await fetch(`${baseUrl}/api/reports/customer/99999/csv?month=9&year=2026`, { headers: LOGGED_IN });

      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: 'Customer not found' });
    });
  });
});

describe('GET /api/reports/customer/:id/csv with amounts', () => {
  const lines = async (response) => Buffer.from(await response.arrayBuffer()).toString('utf8').slice(1).split('\r\n');

  test('adds the rate and amount columns with amounts=1', async () => {
    const response = await get('month=9&year=2026&lang=de&amounts=1');

    expect(response.status).toBe(200);
    expect(await lines(response)).toEqual([
      'Datum;Beginn;Ende;Kunde;Projekt;Beschreibung;Stunden;Stundensatz (EUR/h);Betrag (EUR)',
      "2026-09-22;08:00;;Muster GmbH;Website;'=SUM(A1);0,00;80,00;0,00",
      '2026-09-21;08:00;09:30;Muster GmbH;Website;"Konzept; ""Phase 1""";1,50;80,00;120,00',
      '',
    ]);
  });

  test.each(['', '&amounts=0'])('is identical to the file without the flag%s', async (extra) => {
    const plain = Buffer.from(await (await get('month=9&year=2026&lang=en')).arrayBuffer());
    const same = Buffer.from(await (await get(`month=9&year=2026&lang=en${extra}`)).arrayBuffer());

    expect(same.equals(plain)).toBe(true);
  });

  test.each(['amounts=2', 'amounts=', 'amounts=abc', 'amounts=1&amounts=1'])('answers 400 for %s', async (flag) => {
    const response = await get(`month=9&year=2026&${flag}`);

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'amounts must be 0 or 1' });
  });
});

describe('GET /api/reports/customer/:id/csv for a free period and one project', () => {
  const lines = async (response) => Buffer.from(await response.arrayBuffer()).toString('utf8').slice(1).split('\r\n');
  const addEntry = async (customer, start, end, description, projectName = 'Edge') => {
    const projectId = (await mockPool.query('INSERT INTO projects (customer_id, name, hourly_rate) VALUES ($1, $2, 80) RETURNING id', [customer, projectName])).rows[0].id;
    await mockPool.query('INSERT INTO time_entries (project_id, start_time, end_time, description) VALUES ($1, $2, $3, $4)', [projectId, start, end, description]);
    return projectId;
  };
  const projectIdOf = async (name) => (await mockPool.query('SELECT id FROM projects WHERE name = $1', [name])).rows[0].id;

  test('exports exactly the entries starting between from and to, both days included, across a month end', async () => {
    await addEntry(customerId, '2026-08-31 10:00:00', '2026-08-31 11:00:00', 'before');
    await addEntry(customerId, '2026-09-30 10:00:00', '2026-09-30 11:00:00', 'last of september');
    await addEntry(customerId, '2026-10-01 10:00:00', '2026-10-01 11:00:00', 'first of october');
    await addEntry(customerId, '2026-10-02 10:00:00', '2026-10-02 11:00:00', 'after');

    const body = (await lines(await get('from=2026-09-30&to=2026-10-01&lang=en'))).join('\n');

    expect(body).toContain('last of september');
    expect(body).toContain('first of october');
    expect(body).not.toContain('before');
    expect(body).not.toContain('after');
    expect(body).not.toContain('Konzept');
  });

  test('handles the entries around midnight of the first and last day in the browser\'s time zone', async () => {
    await addEntry(customerId, '2026-10-09 21:59:00', '2026-10-09 22:30:00', 'before from');
    await addEntry(customerId, '2026-10-09 22:00:00', '2026-10-09 22:30:00', 'first minute');
    await addEntry(customerId, '2026-10-10 21:59:00', '2026-10-10 22:30:00', 'last minute');
    await addEntry(customerId, '2026-10-10 22:00:00', '2026-10-10 22:30:00', 'after to');

    const berlin = (await lines(await get('from=2026-10-10&to=2026-10-10&lang=en&tz=Europe%2FBerlin'))).join('\n');
    const utc = (await lines(await get('from=2026-10-10&to=2026-10-10&lang=en'))).join('\n');

    expect(berlin).toContain('first minute');
    expect(berlin).toContain('last minute');
    expect(berlin).not.toContain('before from');
    expect(berlin).not.toContain('after to');
    expect(utc).toContain('last minute');
    expect(utc).toContain('after to');
    expect(utc).not.toContain('first minute');
  });

  test('names the file with from_to, in the language of the report', async () => {
    const english = await get('from=2026-09-21&to=2026-09-22&lang=en');
    const german = await get('from=2026-09-21&to=2026-09-22&lang=de');

    expect(english.headers.get('content-disposition')).toContain('time-report-Muster GmbH-2026-09-21_2026-09-22.csv');
    expect(german.headers.get('content-disposition')).toContain('abrechnung-Muster GmbH-2026-09-21_2026-09-22.csv');
  });

  test('exports only the entries of the project, with a month too', async () => {
    const edge = await addEntry(customerId, '2026-09-23 08:00:00', '2026-09-23 09:00:00', 'only edge');

    const range = await lines(await get(`from=2026-09-01&to=2026-09-30&projectId=${edge}&lang=en`));
    const month = await lines(await get(`month=9&year=2026&projectId=${edge}&lang=en`));

    expect(range).toEqual(['Date,Start,End,Customer,Project,Description,Hours', '2026-09-23,08:00,09:00,Muster GmbH,Edge,only edge,1.00', '']);
    expect(month).toEqual(range);
    expect((await lines(await get(`from=2026-09-01&to=2026-09-30&projectId=${await projectIdOf('Website')}&lang=en`))).join('\n')).not.toContain('only edge');
  });

  test('answers 404 for a project of another customer or an unknown project, even with entries in the period', async () => {
    const other = (await mockPool.query("INSERT INTO customers (name) VALUES ('Andere AG') RETURNING id")).rows[0].id;
    const foreign = await addEntry(other, '2026-09-23 08:00:00', '2026-09-23 09:00:00', 'fremd', 'Fremd');

    for (const id of [foreign, 99999]) {
      const response = await get(`from=2026-09-01&to=2026-09-30&projectId=${id}`);

      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: 'Project not found' });
    }
  });

  test('answers 400 for a project id that is not a number', async () => {
    for (const id of ['abc', '0', '-1', '1.5', '99999999999']) {
      expect((await get(`from=2026-09-01&to=2026-09-30&projectId=${id}`)).status).toBe(400);
    }
  });

  test('answers 404 for a period without entries', async () => {
    const response = await get('from=2026-01-01&to=2026-01-31');

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: 'No time entries found for the specified period' });
  });

  test.each([
    ['a month together with a range', 'month=9&year=2026&from=2026-09-01&to=2026-09-30', 'Use either month and year or from and to, not both'],
    ['a year together with a range', 'year=2026&from=2026-09-01&to=2026-09-30', 'Use either month and year or from and to, not both'],
    ['from after to', 'from=2026-09-30&to=2026-09-01', 'from must not be after to'],
    ['only from', 'from=2026-09-01', 'from and to are required as dates (YYYY-MM-DD)'],
    ['only to', 'to=2026-09-01', 'from and to are required as dates (YYYY-MM-DD)'],
    ['a date that does not exist', 'from=2026-02-30&to=2026-03-01', 'from and to are required as dates (YYYY-MM-DD)'],
    ['an empty date', 'from=&to=2026-03-01', 'from and to are required as dates (YYYY-MM-DD)'],
    ['a repeated date', 'from=2026-09-01&from=2026-09-02&to=2026-09-30', 'from and to are required as dates (YYYY-MM-DD)'],
  ])('answers 400 for %s', async (_name, query, error) => {
    const response = await get(query);

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error });
  });

  test('accepts a single day as the period', async () => {
    const body = await lines(await get('from=2026-09-21&to=2026-09-21&lang=en'));

    expect(body).toEqual(['Date,Start,End,Customer,Project,Description,Hours', '2026-09-21,08:00,09:30,Muster GmbH,Website,"Konzept; ""Phase 1""",1.50', '']);
  });

  test('is not available for the PDF and the JSON report, which stay monthly', async () => {
    const pdf = await fetch(`${baseUrl}/api/reports/customer/${customerId}/pdf?from=2026-09-01&to=2026-09-30`, { headers: LOGGED_IN });
    const json = await fetch(`${baseUrl}/api/reports/customer/${customerId}?from=2026-09-01&to=2026-09-30`, { headers: LOGGED_IN });

    expect(pdf.status).toBe(400);
    expect(json.status).toBe(400);
  });
});

describe('GET /api/reports/csv for all customers', () => {
  const getAll = (query, headers = LOGGED_IN) => fetch(`${baseUrl}/api/reports/csv?${query}`, { headers });
  const lines = async (response) => Buffer.from(await response.arrayBuffer()).toString('utf8').slice(1).split('\r\n');
  const addCustomer = async (name, columns = '', values = []) => {
    const marks = values.map((_, index) => `$${index + 2}`).join(', ');
    return (await mockPool.query(`INSERT INTO customers (name${columns}) VALUES ($1${marks ? `, ${marks}` : ''}) RETURNING id`, [name, ...values])).rows[0].id;
  };
  const addEntry = async (customer, start, end, description, projectName = 'Edge') => {
    const projectId = (await mockPool.query('INSERT INTO projects (customer_id, name, hourly_rate) VALUES ($1, $2, 80) RETURNING id', [customer, projectName])).rows[0].id;
    await mockPool.query('INSERT INTO time_entries (project_id, start_time, end_time, description) VALUES ($1, $2, $3, $4)', [projectId, start, end, description]);
  };

  test('answers 401 without a login', async () => {
    expect((await getAll('month=9&year=2026', {})).status).toBe(401);
  });

  test('puts the entries of all customers of the month into one file, newest first, with the Customer column', async () => {
    const other = await addCustomer('Andere AG');
    await addEntry(other, '2026-09-23 08:00:00', '2026-09-23 10:00:00', 'fremd', 'App');
    await addEntry(other, '2026-08-31 08:00:00', '2026-08-31 10:00:00', 'August');

    const response = await getAll('month=9&year=2026&lang=en');

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(await lines(response)).toEqual([
      'Date,Start,End,Customer,Project,Description,Hours',
      '2026-09-23,08:00,10:00,Andere AG,App,fremd,2.00',
      "2026-09-22,08:00,,Muster GmbH,Website,'=SUM(A1),0.00",
      '2026-09-21,08:00,09:30,Muster GmbH,Website,"Konzept; ""Phase 1""",1.50',
      '',
    ]);
  });

  test('names the file all-customers or alle-kunden, with the month', async () => {
    expect((await getAll('month=9&year=2026&lang=en')).headers.get('content-disposition')).toBe('attachment; filename=time-report-all-customers-2026-9.csv');
    expect((await getAll('month=9&year=2026&lang=de')).headers.get('content-disposition')).toBe('attachment; filename=abrechnung-alle-kunden-2026-9.csv');
  });

  test('follows lang, not the report language of a customer, and uses German for an unknown language', async () => {
    const english = await addCustomer('Englisch Ltd', ', report_language', ['en']);
    await addEntry(english, '2026-09-24 08:00:00', '2026-09-24 09:00:00', 'x');

    const body = await lines(await getAll('month=9&year=2026&lang=de'));

    expect(body[0]).toBe('Datum;Beginn;Ende;Kunde;Projekt;Beschreibung;Stunden');
    expect(body[1]).toBe('2026-09-24;08:00;09:00;Englisch Ltd;Edge;x;1,00');
    expect((await lines(await getAll('month=9&year=2026&lang=fr')))[0]).toBe('Datum;Beginn;Ende;Kunde;Projekt;Beschreibung;Stunden');
  });

  test('limits the month by the time zone of the browser', async () => {
    const other = await addCustomer('Andere AG');
    await addEntry(other, '2026-09-30 22:30:00', '2026-09-30 23:00:00', 'Mitternacht');

    const september = (await lines(await getAll('month=9&year=2026&lang=en&tz=Europe%2FBerlin'))).join('\n');
    const october = await lines(await getAll('month=10&year=2026&lang=en&tz=Europe%2FBerlin'));

    expect(september).not.toContain('Mitternacht');
    expect(october[1]).toBe('2026-10-01,00:30,01:00,Andere AG,Edge,Mitternacht,0.50');
  });

  test('applies the rounding rule and the billable unit of each customer, like its own file', async () => {
    const rounded = await addCustomer('Gerundet', ', rounding_minutes, rounding_direction', [60, 'up']);
    const unit = await addCustomer('Einheit', ', billable_unit_minutes', [60]);
    await addEntry(rounded, '2026-09-24 08:00:00', '2026-09-24 08:20:00', 'kurz');
    await addEntry(unit, '2026-09-24 08:00:00', '2026-09-24 08:20:00', 'kurz');

    const body = await lines(await getAll('month=9&year=2026&lang=en'));

    expect(body).toContain('2026-09-24,08:00,08:20,Gerundet,Edge,kurz,1.00');
    expect(body).toContain('2026-09-24,08:00,08:20,Einheit,Edge,kurz,0.33');
    expect(body).toContain(',,,Einheit,Edge,Rounding up to 1 hour,0.67');
    expect(body.filter((line) => line.includes('Rounding up'))).toHaveLength(1);
  });

  test('protects names and descriptions that look like formulas', async () => {
    const evil = await addCustomer('=HYPERLINK(1)');
    await addEntry(evil, '2026-09-26 08:00:00', '2026-09-26 09:00:00', '@team', '+cmd');

    expect(await lines(await getAll('month=9&year=2026&lang=en'))).toContain("2026-09-26,08:00,09:00,'=HYPERLINK(1),'+cmd,'@team,1.00");
  });

  test('answers 404 for a month without entries', async () => {
    const response = await getAll('month=8&year=2026');

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: 'No time entries found for the specified month' });
  });

  test.each(['', 'month=13&year=2026', 'month=9', 'year=2026', 'month=abc&year=2026'])('answers 400 for the period "%s"', async (query) => {
    const response = await getAll(query);

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'month (1-12) and year are required' });
  });

  test('does not shadow the report of a customer', async () => {
    expect((await get('month=9&year=2026&lang=en')).headers.get('content-disposition')).toContain('time-report-Muster GmbH-2026-9.csv');
  });
});
