// A fake pdfkit document on A4 that records every text() call with its page and position.
// A text is 10 points high per line, with one line per 5 points of width per character.
jest.mock('pdfkit', () => {
  const { EventEmitter } = require('events');
  return class FakeDocument extends EventEmitter {
    constructor() {
      super();
      this.y = 100;
      this.page = { width: 595, height: 842, margins: { top: 50, bottom: 50, left: 50, right: 50 } };
      this.pageNumber = 1;
      FakeDocument.last = this;
      this.texts = [];
      this.calls = [];
      this.registered = {};
      this.fontsUsed = new Set();
    }
    registerFont(name, file) { this.registered[name] = file; return this; }
    fontSize() { return this; }
    font(name) { this.fontsUsed.add(name); this.currentFont = name; return this; }
    // An image is 300 x 100, or 100 x 400 when the bytes are 'tall', and unreadable when they are 'broken'
    openImage(buffer) {
      if (String(buffer) === 'broken') throw new Error('Unknown image format.');
      return String(buffer) === 'tall' ? { width: 100, height: 400 } : String(buffer) === 'small' ? { width: 60, height: 30 } : { width: 300, height: 100 };
    }
    image(buffer, x, y, options) { this.images = [...(this.images ?? []), { x, y, ...options }]; return this; }
    text(value, x, y, options) {
      this.texts.push(String(value));
      this.calls.push({ value: String(value), x, y, options, page: this.pageNumber, font: this.currentFont });
      return this;
    }
    heightOfString(value, { width }) { return Math.max(1, Math.ceil((String(value).length * 5) / width)) * 10; }
    moveDown() { return this; }
    moveTo() { return this; }
    lineTo() { return this; }
    stroke() { return this; }
    addPage() { this.pageNumber += 1; return this; }
    end() { this.emit('data', Buffer.from('pdf')); this.emit('end'); }
  };
});

const PDFDocument = require('pdfkit');
const { generateReportPDF, reportFileName } = require('../src/utils/pdfGenerator');

const entries = [
  { start_time: '2026-03-02T08:00:00Z', end_time: '2026-03-02T09:30:00Z', project_name: 'Website', description: 'Konzept' },
  { start_time: '2026-03-03T08:00:00Z', end_time: '2026-03-03T10:15:00Z', project_name: 'Website', description: null },
];

async function texts(locale) {
  await generateReportPDF(entries, { customerName: 'Muster GmbH', month: 3, year: 2026, locale });
  return PDFDocument.last.texts;
}

describe('the sender block', () => {
  const sender = { name: 'Jana Beispiel', address: 'Musterweg 1\n12345 Beispielstadt', email: 'jana@example.test' }
  const run = async (options) => {
    await generateReportPDF(entries, { customerName: 'Muster GmbH', month: 3, year: 2026, locale: 'en', ...options })
    return PDFDocument.last
  }

  test('writes the name, the lines of the address and the email at the top right, before the title', async () => {
    const doc = await run({ sender })

    expect(doc.texts.slice(0, 5)).toEqual(['Jana Beispiel', 'Musterweg 1', '12345 Beispielstadt', 'jana@example.test', 'TIME REPORT'])
    const block = doc.calls.slice(0, 4)
    expect(block.every((call) => call.options.align === 'right' && call.options.width === 495 && call.x === 50)).toBe(true)
    expect(block[0].y).toBe(50) // the top margin
    expect(block[0].font).toBe('Plex-SemiBold') // the name in bold
    expect(block.slice(1).every((call) => call.font === 'Plex')).toBe(true)
  })

  test('writes only the details that are set', async () => {
    expect((await run({ sender: { name: null, address: null, email: 'jana@example.test' } })).texts.slice(0, 2)).toEqual(['jana@example.test', 'TIME REPORT'])
    expect((await run({ sender: { name: 'Jana Beispiel', address: null, email: null } })).texts.slice(0, 2)).toEqual(['Jana Beispiel', 'TIME REPORT'])
  })

  test.each([[undefined], [null], [{ name: null, address: null, email: null }], [{}]])('draws nothing without details (%j): the report is as it was', async (value) => {
    const without = await run({})
    const doc = await run({ sender: value })

    expect(doc.calls).toEqual(without.calls)
    expect(doc.texts[0]).toBe('TIME REPORT')
  })

  test('leaves out an empty line inside the address', async () => {
    const doc = await run({ sender: { name: null, address: 'Musterweg 1\n\n   \n12345 Beispielstadt', email: null } })

    expect(doc.texts.slice(0, 3)).toEqual(['Musterweg 1', '12345 Beispielstadt', 'TIME REPORT'])
  })

  describe('with a logo', () => {
    const logo = (name) => Buffer.from(name)

    test('draws it at the top left, scaled into the room of 150 x 70, and moves the text to its right', async () => {
      const doc = await run({ sender: { ...sender, logo: logo('wide') } })

      expect(doc.images).toEqual([{ x: 50, y: 50, width: 150, height: 50 }])
      const block = doc.calls.slice(0, 4)
      expect(block.every((call) => call.x === 220 && call.options.width === 325 && call.options.align === 'right')).toBe(true)
    })

    test('scales a tall logo by its height, and keeps a small one at its size', async () => {
      expect((await run({ sender: { ...sender, logo: logo('tall') } })).images).toEqual([{ x: 50, y: 50, width: 17.5, height: 70 }])
      expect((await run({ sender: { ...sender, logo: logo('small') } })).images).toEqual([{ x: 50, y: 50, width: 60, height: 30 }])
    })

    test('draws only the logo when there are no details, and the title starts below it', async () => {
      const doc = await run({ sender: { name: null, address: null, email: null, logo: logo('tall') } })

      expect(doc.images).toHaveLength(1)
      expect(doc.texts[0]).toBe('TIME REPORT')
      expect(doc.y).toBeGreaterThanOrEqual(120)
    })

    test('gives the text the whole width without a logo, as before', async () => {
      const doc = await run({ sender })

      expect(doc.images).toBeUndefined()
      expect(doc.calls[0].x).toBe(50)
      expect(doc.calls[0].options.width).toBe(495)
    })

    test('leaves out a logo that cannot be drawn, and the report is the same as without it', async () => {
      const doc = await run({ sender: { ...sender, logo: logo('broken') } })
      const without = await run({ sender })

      expect(doc.images).toBeUndefined()
      expect(doc.calls).toEqual(without.calls)
    })

    test('a logo that cannot be drawn and no details draws nothing at all', async () => {
      const doc = await run({ sender: { name: null, address: null, email: null, logo: logo('broken') } })
      const without = await run({})

      expect(doc.images).toBeUndefined()
      expect(doc.calls).toEqual(without.calls)
    })
  })

  test('is the same in German', async () => {
    const doc = await run({ sender, locale: 'de' })

    expect(doc.texts.slice(0, 5)).toEqual(['Jana Beispiel', 'Musterweg 1', '12345 Beispielstadt', 'jana@example.test', 'ZEITABRECHNUNG'])
  })
})

describe('generateReportPDF', () => {
  test('writes the report in English', async () => {
    const written = await texts('en');
    expect(written).toEqual(expect.arrayContaining([
      'TIME REPORT', 'March 2026', 'Customer: Muster GmbH', 'Date', 'Project', 'Hours', 'Description',
      '3/2/2026', '1:30 h', '2:15 h', 'TOTAL HOURS:', '3:45 h',
    ]));
  });

  test('writes the report in German', async () => {
    const written = await texts('de');
    expect(written).toEqual(expect.arrayContaining([
      'ZEITABRECHNUNG', 'März 2026', 'Kunde: Muster GmbH', 'Datum', 'Projekt', 'Stunden', 'Beschreibung',
      '2.3.2026', '1:30 h', '2:15 h', 'GESAMTSTUNDEN:', '3:45 h',
    ]));
  });

  test.each([
    [{ minutes: 15, direction: 'up' }, 'en', 'Hours rounded up to quarter hours.'],
    [{ minutes: 30, direction: 'up' }, 'en', 'Hours rounded up to half hours.'],
    [{ minutes: 15, direction: 'nearest' }, 'en', 'Hours rounded to the nearest quarter hour.'],
    [{ minutes: 30, direction: 'nearest' }, 'en', 'Hours rounded to the nearest half hour.'],
    [{ minutes: 15, direction: 'up' }, 'de', 'Stunden auf Viertelstunden aufgerundet.'],
    [{ minutes: 30, direction: 'up' }, 'de', 'Stunden auf halbe Stunden aufgerundet.'],
    [{ minutes: 15, direction: 'nearest' }, 'de', 'Stunden auf die nächstgelegene Viertelstunde gerundet.'],
    [{ minutes: 30, direction: 'nearest' }, 'de', 'Stunden auf die nächstgelegene halbe Stunde gerundet.'],
    [{ minutes: 60, direction: 'up' }, 'en', 'Hours rounded up to full hours.'],
    [{ minutes: 60, direction: 'nearest' }, 'en', 'Hours rounded to the nearest full hour.'],
    [{ minutes: 60, direction: 'up' }, 'de', 'Stunden auf volle Stunden aufgerundet.'],
    [{ minutes: 60, direction: 'nearest' }, 'de', 'Stunden auf die nächstgelegene volle Stunde gerundet.'],
    [{ minutes: 5, direction: 'up' }, 'en', 'Hours rounded up to steps of 5 minutes.'],
    [{ minutes: 10, direction: 'up' }, 'en', 'Hours rounded up to steps of 10 minutes.'],
    [{ minutes: 5, direction: 'nearest' }, 'en', 'Hours rounded to the nearest 5 minutes.'],
    [{ minutes: 10, direction: 'nearest' }, 'en', 'Hours rounded to the nearest 10 minutes.'],
    [{ minutes: 5, direction: 'up' }, 'de', 'Stunden auf Schritte von 5 Minuten aufgerundet.'],
    [{ minutes: 10, direction: 'up' }, 'de', 'Stunden auf Schritte von 10 Minuten aufgerundet.'],
    [{ minutes: 5, direction: 'nearest' }, 'de', 'Stunden auf die nächstgelegenen 5 Minuten gerundet.'],
    [{ minutes: 10, direction: 'nearest' }, 'de', 'Stunden auf die nächstgelegenen 10 Minuten gerundet.'],
  ])('names the rounding rule %j in %s', async (rounding, locale, sentence) => {
    await generateReportPDF(entries, { customerName: 'Muster GmbH', month: 3, year: 2026, locale, rounding });

    expect(PDFDocument.last.texts).toContain(sentence);
  });

  // A step added to config/settingsOptions.js (and the database check) needs a sentence in the PDF and the catalogs
  describe('every rounding step the settings allow has a sentence', () => {
    const OPTIONS = require('../src/config/settingsOptions');
    const steps = Array.from({ length: 181 }, (_, minutes) => minutes).filter((minutes) => minutes > 0 && OPTIONS.roundingMinutes.isValid(minutes));

    test('lists the steps of the settings', () => {
      expect(steps).toEqual([5, 10, 15, 30, 60]);
    });

    test.each(steps.flatMap((minutes) => ['up', 'nearest'].flatMap((direction) => [['en', minutes, direction], ['de', minutes, direction]])))(
      'in %s: %s minutes, %s', async (locale, minutes, direction) => {
        await generateReportPDF(entries, { customerName: 'Muster GmbH', month: 3, year: 2026, locale, rounding: { minutes, direction } });

        const sentences = PDFDocument.last.texts.filter((text) => /^(Hours rounded|Stunden auf)/.test(text));
        expect(sentences).toHaveLength(1);
        expect(sentences[0]).not.toMatch(/\{|undefined/);
        if ([5, 10].includes(minutes)) expect(sentences[0]).toContain(String(minutes));
      }
    );

    test('writes no sentence for a step it has none for, instead of a wrong one', async () => {
      await generateReportPDF(entries, { customerName: 'Muster GmbH', month: 3, year: 2026, locale: 'en', rounding: { minutes: 20, direction: 'up' } });

      expect(PDFDocument.last.texts.filter((text) => /rounded/i.test(text))).toEqual([]);
    });
  });

  test('names no rounding rule without one', async () => {
    const written = await texts('en');

    expect(written.filter((text) => /rounded/i.test(text))).toEqual([]);
  });

  test('counts the billed hours of the entries in the rows and the total', async () => {
    const rounded = entries.map((entry, index) => ({ ...entry, billed_hours: ['1.50', '2.50'][index] }));

    await generateReportPDF(rounded, { customerName: 'Muster GmbH', month: 3, year: 2026, locale: 'en', rounding: { minutes: 30, direction: 'up' } });

    expect(PDFDocument.last.texts).toEqual(expect.arrayContaining(['1:30 h', '2:30 h', '4:00 h']));
  });

  // billed_hours is a decimal rounded to hundredths (10 min = 0.17 h, 5 min = 0.08 h); the report counts whole minutes
  test.each([[6, '0.17', 10], [12, '0.08', 5]])('%p entries of %p billed hours (%p minutes) add up to 1:00 h, the same in both languages', async (count, billed, minutes) => {
    const list = Array.from({ length: count }, (_, i) => ({
      start_time: `2026-03-02T${String(8 + i).padStart(2, '0')}:00:00Z`, end_time: `2026-03-02T${String(8 + i).padStart(2, '0')}:07:00Z`,
      project_name: 'Website', description: null, billed_hours: billed,
    }));

    for (const locale of ['en', 'de']) {
      await generateReportPDF(list, { customerName: 'Muster GmbH', month: 3, year: 2026, locale, rounding: { minutes, direction: 'up' } });

      const written = PDFDocument.last.texts;
      expect(written.filter((text) => text === `0:${String(minutes).padStart(2, '0')} h`)).toHaveLength(count);
      expect(written.filter((text) => text === '1:00 h')).toHaveLength(1);
    }
  });

  test.each([
    [29, '0:00 h'],
    [30, '0:01 h'],
  ])('counts an entry of %p seconds as %p', async (seconds, text) => {
    const entry = { start_time: '2026-03-02T08:00:00Z', end_time: new Date(Date.parse('2026-03-02T08:00:00Z') + seconds * 1000).toISOString(), project_name: 'Website' };

    await generateReportPDF([entry], { customerName: 'Muster GmbH', month: 3, year: 2026, locale: 'en' });

    expect(PDFDocument.last.texts.filter((value) => value === text)).toHaveLength(2); // row and total
  });

  test('counts a running entry as 0:00 h, the same in the row and the total', async () => {
    await generateReportPDF([{ ...entries[0], end_time: null }], { customerName: 'Muster GmbH', month: 3, year: 2026, locale: 'en' });

    expect(PDFDocument.last.texts.filter((value) => value === '0:00 h')).toHaveLength(2);
  });

  test('writes more than 99 hours with as many digits as needed', async () => {
    const long = { ...entries[0], end_time: '2026-03-06T12:45:00Z' }; // 4 days 4:45 h

    await generateReportPDF([long], { customerName: 'Muster GmbH', month: 3, year: 2026, locale: 'en' });

    expect(PDFDocument.last.texts).toContain('100:45 h');
  });

  test('stays German without a language, like before', async () => {
    expect(await texts(undefined)).toContain('ZEITABRECHNUNG');
  });

  test('dates the entries in the given time zone', async () => {
    const lateEntry = { start_time: '2026-02-28T23:30:00Z', end_time: '2026-03-01T00:30:00Z', project_name: 'Website' };

    await generateReportPDF([lateEntry], { customerName: 'Muster GmbH', month: 3, year: 2026, locale: 'de', timeZone: 'Europe/Berlin' });

    expect(PDFDocument.last.texts).toContain('1.3.2026');
  });
});

describe('generateReportPDF fonts', () => {
  test('writes everything in IBM Plex Sans, regular and semibold, never in Helvetica', async () => {
    await texts('de');
    const doc = PDFDocument.last;

    expect(Object.keys(doc.registered)).toEqual(['Plex', 'Plex-SemiBold']);
    expect(doc.registered.Plex).toMatch(/assets\/fonts\/IBMPlexSans-Regular\.woff$/);
    expect(doc.registered['Plex-SemiBold']).toMatch(/assets\/fonts\/IBMPlexSans-SemiBold\.woff$/);
    expect([...doc.fontsUsed].sort()).toEqual(['Plex', 'Plex-SemiBold']);
  });

  test('ships the font files and their license', () => {
    const fs = jest.requireActual('fs');
    const dir = require('path').join(__dirname, '..', 'assets', 'fonts');
    expect(fs.readdirSync(dir).sort()).toEqual(['IBMPlexSans-Regular.woff', 'IBMPlexSans-SemiBold.woff', 'OFL.txt']);
  });
});

describe('generateReportPDF layout', () => {
  const entry = (day, description) => ({
    start_time: `2026-03-${String(day).padStart(2, '0')}T08:00:00Z`, end_time: `2026-03-${String(day).padStart(2, '0')}T09:00:00Z`,
    project_name: 'Website', description,
  });
  const at = (value) => PDFDocument.last.calls.filter((call) => call.value === value);

  test('makes a row with a long description as tall as its wrapped text', async () => {
    await generateReportPDF([entry(2, 'x'.repeat(200)), entry(3, 'kurz')], { customerName: 'Muster', month: 3, year: 2026, locale: 'de' });

    // 200 characters in the 235 points wide column: 5 lines of 10 points, plus the gap between rows
    const [first] = at('2.3.2026');
    const [second] = at('3.3.2026');
    expect(second.y - first.y).toBe(50 + 6);
  });

  test('starts a new page with the column titles when a row does not fit', async () => {
    const entries = Array.from({ length: 40 }, (_, i) => entry((i % 28) + 1, 'x'.repeat(100)));

    await generateReportPDF(entries, { customerName: 'Muster', month: 3, year: 2026, locale: 'de' });

    const pages = new Set(PDFDocument.last.calls.map((call) => call.page));
    expect(pages.size).toBeGreaterThan(1);
    expect(at('Beschreibung').map((call) => call.page)).toEqual([...pages]);
    expect(PDFDocument.last.calls.every((call) => call.y === undefined || call.y <= 842 - 50)).toBe(true);
  });
});

describe('reportFileName', () => {
  test('names the file in the given language', () => {
    expect(reportFileName('Muster', 3, 2026, 'en')).toBe('time-report-Muster-2026-3.pdf');
    expect(reportFileName('Muster', 3, 2026, 'de')).toBe('abrechnung-Muster-2026-3.pdf');
  });

  test('names a file of all customers without a customer name', () => {
    expect(reportFileName(null, 3, 2026, 'en', 'csv')).toBe('time-report-all-customers-2026-3.csv');
    expect(reportFileName(null, 3, 2026, 'de', 'csv')).toBe('abrechnung-alle-kunden-2026-3.csv');
  });

  test('names a free period from_to instead of the month', () => {
    const range = { from: '2026-09-21', to: '2026-10-02' };

    expect(reportFileName('Muster', undefined, undefined, 'en', 'csv', range)).toBe('time-report-Muster-2026-09-21_2026-10-02.csv');
    expect(reportFileName('Muster', undefined, undefined, 'de', 'csv', range)).toBe('abrechnung-Muster-2026-09-21_2026-10-02.csv');
  });
});

describe('generateReportPDF with amounts', () => {
  const priced = [
    { project_id: 1, hourly_rate: '80.00', start_time: '2026-03-02T08:00:00Z', end_time: '2026-03-02T09:30:00Z', project_name: 'Website', description: 'Konzept' },
    { project_id: 2, hourly_rate: '0.00', start_time: '2026-03-03T08:00:00Z', end_time: '2026-03-03T09:00:00Z', project_name: 'Gratis', description: null },
    { project_id: 3, hourly_rate: '33.33', start_time: '2026-03-04T08:00:00Z', end_time: '2026-03-04T08:20:00Z', project_name: 'App', description: null },
    { project_id: 1, hourly_rate: '80.00', start_time: '2026-03-05T08:00:00Z', end_time: '2026-03-05T09:00:00Z', project_name: 'Website', description: null },
    { project_id: 1, hourly_rate: '80.00', start_time: '2026-03-06T08:00:00Z', end_time: null, project_name: 'Website', description: null },
  ];
  const options = { customerName: 'Muster GmbH', month: 3, year: 2026 };
  const nbsp = (list) => list.map((value) => value.replace(/\s/g, ' '));
  const run = async (overrides, list = priced) => {
    await generateReportPDF(list, { ...options, ...overrides });
    return nbsp(PDFDocument.last.texts);
  };

  test('writes the amount per row, the block per project and the total amount in English', async () => {
    const written = await run({ locale: 'en', amounts: true });

    // 20 minutes at 33.33 per hour are 11.11 (not 11.00 as with hours rounded to hundredths)
    expect(written).toEqual(expect.arrayContaining(['Amount', '€120.00', '€0.00', '€11.11', '€80.00', 'Per project', 'Rate', '€80.00/h', '€33.33/h', 'TOTAL AMOUNT:', '€211.11']));
    // 1:30 + 1:00 + 0:20 + 1:00 + 0 = 3:50 hours
    expect(written).toEqual(expect.arrayContaining(['TOTAL HOURS:', '3:50 h', '0:20 h']));
  });

  test('writes them in German', async () => {
    const written = await run({ locale: 'de', amounts: true });

    expect(written).toEqual(expect.arrayContaining(['Betrag', 'Je Projekt', 'Stundensatz', '80,00 €/h', '0,00 €/h', '33,33 €/h', 'GESAMTBETRAG:', '211,11 €', '2:30 h']));
  });

  test('lists a project once, in the order of its first entry, with the sum of its rounded hours and amounts', async () => {
    await run({ locale: 'de', amounts: true });
    const block = PDFDocument.last.calls.filter((call) => call.y > PDFDocument.last.calls.find((c) => c.value === 'Je Projekt').y);
    const names = block.map((call) => call.value).filter((value) => ['Website', 'Gratis', 'App'].includes(value));

    expect(names).toEqual(['Website', 'Gratis', 'App']);
  });

  test('shows a running entry and a project with rate 0 as 0,00 €', async () => {
    const written = await run({ locale: 'de', amounts: true });

    expect(written.filter((value) => value === '0,00 €').length).toBeGreaterThanOrEqual(3);
  });

  test('puts the total amount line below the total hours line', async () => {
    await run({ locale: 'de', amounts: true });
    const [hours] = PDFDocument.last.calls.filter((call) => call.value === 'GESAMTSTUNDEN:');
    const [amount] = PDFDocument.last.calls.filter((call) => call.value === 'GESAMTBETRAG:');

    expect(amount.y).toBeGreaterThan(hours.y);
  });

  test('makes no new calls without the flag, or with it off', async () => {
    const before = await run({ locale: 'de' });
    const plain = PDFDocument.last.calls.map(({ value, y, page }) => [value, y, page]);
    const off = await run({ locale: 'de', amounts: false });

    expect(PDFDocument.last.calls.map(({ value, y, page }) => [value, y, page])).toEqual(plain);
    expect(off).toEqual(before);
    for (const word of ['Betrag', 'Stundensatz', 'Je Projekt', 'GESAMTBETRAG:', '211,11 €']) expect(before).not.toContain(word);
    expect(before.filter((value) => /€/.test(value))).toEqual([]);
  });

  test('repeats the column titles of both tables on a new page, and keeps every text inside the page', async () => {
    const many = Array.from({ length: 60 }, (_, i) => ({ ...priced[0], start_time: `2026-03-${String((i % 28) + 1).padStart(2, '0')}T08:00:00Z`, end_time: `2026-03-${String((i % 28) + 1).padStart(2, '0')}T09:00:00Z`, project_id: i % 20, project_name: `Projekt ${i % 20}`, description: 'x'.repeat(100) }));

    await run({ locale: 'de', amounts: true }, many);

    const doc = PDFDocument.last;
    const pages = new Set(doc.calls.map((call) => call.page));
    expect(pages.size).toBeGreaterThan(2);
    expect(doc.calls.filter((call) => call.value === 'Betrag').map((call) => call.page).length).toBeGreaterThanOrEqual(pages.size);
    expect(doc.calls.every((call) => call.y === undefined || call.y <= 842 - 50)).toBe(true);
    expect(nbsp(doc.texts)).toContain('GESAMTBETRAG:');
  });
});

describe('generateReportPDF with amounts: page breaks', () => {
  const rowsOf = (count, overrides = {}) => Array.from({ length: count }, (_, i) => ({
    project_id: i % 4,
    project_name: `Projekt ${i % 4}`,
    hourly_rate: '80.00',
    start_time: '2026-03-02T08:00:00Z',
    end_time: '2026-03-02T09:00:00Z',
    description: 'Beschreibung',
    ...overrides,
  }));
  const generate = async (list) => {
    await generateReportPDF(list, { customerName: 'Muster', month: 3, year: 2026, locale: 'de', amounts: true });
    return PDFDocument.last.calls;
  };
  const first = (calls, value) => calls.find((call) => call.value === value);

  test('never leaves the heading of the project block alone at the bottom of a page, for any number of rows', async () => {
    for (let count = 1; count <= 70; count += 1) {
      const calls = await generate(rowsOf(count));
      const heading = first(calls, 'Je Projekt');
      const firstProject = calls.slice(calls.indexOf(heading)).find((call) => /^Projekt \d$/.test(call.value));

      expect(firstProject.page).toBe(heading.page);
    }
  });

  test('keeps the total hours and the total amount on the same page and inside it, for any number of rows', async () => {
    for (let count = 1; count <= 70; count += 1) {
      const calls = await generate(rowsOf(count));

      expect(first(calls, 'GESAMTBETRAG:').page).toBe(first(calls, 'GESAMTSTUNDEN:').page);
      expect(calls.every((call) => call.y === undefined || call.y <= 792)).toBe(true);
    }
  });

  test('puts the total amount on the page of the last text, not on an empty page', async () => {
    for (let count = 1; count <= 70; count += 1) {
      const calls = await generate(rowsOf(count));
      const pagesWithTexts = new Set(calls.map((call) => call.page));

      expect(PDFDocument.last.pageNumber).toBe(pagesWithTexts.size);
    }
  });

  test('wraps a long project name in the project block without overlapping the next row', async () => {
    const calls = await generate([...rowsOf(1, { project_name: 'Ein sehr langer Projektname '.repeat(6) }), ...rowsOf(1, { project_id: 9, project_name: 'Kurz' })]);
    const [longName, short] = [calls.filter((c) => c.value.startsWith('Ein sehr'))[1], calls.filter((c) => c.value === 'Kurz')[1]];

    // 162 characters in a 150 wide column: five lines of 10 points
    expect(short.y - longName.y).toBeGreaterThanOrEqual(50);
  });

  test('lists a thousand projects without losing one', async () => {
    const calls = await generate(rowsOf(1000, { project_id: undefined }).map((e, i) => ({ ...e, project_id: i, project_name: `P${i}` })));

    expect(calls.filter((call) => /^P\d+$/.test(call.value)).length).toBe(2000);
  });
});

describe('generateReportPDF with an entry that ends before it starts', () => {
  const backwards = { project_id: 1, hourly_rate: '80.00', start_time: '2026-03-02T09:00:00Z', end_time: '2026-03-02T08:00:00Z', project_name: 'Website', description: null };
  const normal = { project_id: 1, hourly_rate: '80.00', start_time: '2026-03-03T08:00:00Z', end_time: '2026-03-03T09:30:00Z', project_name: 'Website', description: null };
  const run = async (overrides) => {
    await generateReportPDF([backwards, normal], { customerName: 'Muster', month: 3, year: 2026, locale: 'en', ...overrides });
    return PDFDocument.last.texts.map((value) => value.replace(/\s/g, ' '));
  };

  test('without amounts it still prints the negative hours and the total as before', async () => {
    const written = await run({});

    expect(written).toEqual(expect.arrayContaining(['-1:00 h', '1:30 h', 'TOTAL HOURS:', '0:30 h']));
  });

  test('with amounts the row keeps its hours, the project and the totals count it as 0', async () => {
    const written = await run({ amounts: true });

    expect(written).toEqual(expect.arrayContaining(['-1:00 h', '€0.00', '€120.00', '€80.00/h', 'TOTAL AMOUNT:']));
    // The project block and the total amount: 1:30 h and 120.00, never below zero
    expect(written.filter((value) => value === '1:30 h')).toHaveLength(2); // row and project line
    expect(written.filter((value) => value === '€120.00')).toHaveLength(3);
    expect(written.filter((value) => /^-€|^€-/.test(value))).toEqual([]);
  });
});

describe('generateReportPDF with tasks', () => {
  const rows = [
    { start_time: '2026-03-02T08:00:00Z', end_time: '2026-03-02T09:30:00Z', project_name: 'Website', description: 'Konzept', task: 'Fix login' },
    { start_time: '2026-03-03T08:00:00Z', end_time: '2026-03-03T09:00:00Z', project_name: 'Website', description: null, task: 'Fix login', details: ['review', 'redirect'], count: 2 },
    { start_time: '2026-03-04T08:00:00Z', end_time: '2026-03-04T08:30:00Z', project_name: 'Website', description: null, task: 'Fix login', details: [], count: 2 },
    { start_time: '2026-03-05T08:00:00Z', end_time: null, project_name: 'Website', description: 'Test', task: 'Fix login' },
  ];
  const run = async (locale = 'en') => {
    await generateReportPDF(rows, { customerName: 'Muster GmbH', month: 3, year: 2026, locale });
    return PDFDocument.last.texts;
  };

  test('an entry is written with its description only, as before', async () => {
    const written = await run();

    expect(written).toContain('Konzept');
    expect(written).not.toContain('Fix login: Konzept');
  });

  test('a summed row reads "Task: detail; detail", and without details only the task', async () => {
    const written = await run();

    expect(written).toContain('Fix login: review; redirect');
    expect(written).toContain('Fix login');
  });

  test('a running entry keeps its description', async () => {
    expect(await run()).toContain('Test');
  });

  test('the text of a summed row is the same in German', async () => {
    expect(await run('de')).toContain('Fix login: review; redirect');
  });
});

describe('a report with a billable unit', () => {
  const work = (overrides) => ({ project_id: 1, hourly_rate: '60.00', start_time: '2026-03-02T08:00:00Z', end_time: '2026-03-02T08:20:00Z', project_name: 'Website', description: null, ...overrides });
  const list = [work(), work({ start_time: '2026-03-03T08:00:00Z', end_time: '2026-03-03T08:20:00Z' }), work({ project_id: 2, project_name: 'App', hourly_rate: '30.00', end_time: '2026-03-02T09:00:00Z' })];
  const run = async (overrides, entriesToDraw = list) => {
    await generateReportPDF(entriesToDraw, { customerName: 'Muster GmbH', month: 3, year: 2026, locale: 'en', ...overrides });
    return PDFDocument.last.texts.map((value) => value.replace(/\s/g, ' '));
  };

  test('names the unit under the title, and the report without a unit has no such sentence', async () => {
    expect(await run({ unit: 60 })).toContain('Monthly hours of each project rounded up to full hours.');
    expect(await run({ unit: 30 })).toContain('Monthly hours of each project rounded up to half hours.');
    expect((await run({ unit: 0 })).join('|')).not.toMatch(/each project/);
    expect((await run({})).join('|')).not.toMatch(/each project/);
  });

  test('names the unit in German', async () => {
    expect(await run({ locale: 'de', unit: 60 })).toContain('Monatsstunden je Projekt auf volle Stunden aufgerundet.');
  });

  test('names the rounding rule and the unit, one after the other', async () => {
    const written = await run({ unit: 60, rounding: { minutes: 15, direction: 'up' } });

    expect(written.indexOf('Hours rounded up to quarter hours.')).toBeGreaterThan(-1);
    expect(written.indexOf('Monthly hours of each project rounded up to full hours.')).toBe(written.indexOf('Hours rounded up to quarter hours.') + 1);
  });

  test('without amounts it draws the per project block with the hours only, the adjustment and the billed total', async () => {
    const written = await run({ unit: 60 });

    // Website 40 -> 1:00, App exactly 1:00; the rows 0:20 + 0:20 + 1:00 and the adjustment +0:20 add up to 2:00
    expect(written).toEqual(expect.arrayContaining(['Per project', 'Website', 'App', '1:00 h', 'Rounding up to 1 hour', '+0:20 h', 'TOTAL HOURS:', '2:00 h']));
    expect(written).not.toContain('Rate');
    expect(written).not.toContain('TOTAL AMOUNT:');
    expect(written.filter((text) => text.endsWith('/h'))).toEqual([]);
  });

  test('with amounts it adds rate, amount and the adjustment amount, and the total amount is the billed one', async () => {
    const written = await run({ unit: 60, amounts: true });

    // Website: 60 min x 60.00 = 60.00 (rows 20.00 + 20.00, adjustment +20.00); App: 60 min x 30.00 = 30.00
    expect(written).toEqual(expect.arrayContaining(['Per project', 'Rate', '€60.00/h', '€30.00/h', '€60.00', '€30.00', 'Rounding up to 1 hour', '+0:20 h', '+€20.00', 'TOTAL AMOUNT:', '€90.00', '2:00 h']));
  });

  test('a project exactly on the unit has no adjustment line', async () => {
    const written = await run({ unit: 60 }, [work({ end_time: '2026-03-02T09:00:00Z' })]);

    expect(written).not.toContain('Rounding up to 1 hour');
    expect(written).toEqual(expect.arrayContaining(['Per project', '1:00 h', 'TOTAL HOURS:']));
  });

  test('writes the adjustment line in German', async () => {
    const written = await run({ locale: 'de', unit: 30, amounts: true });

    expect(written).toEqual(expect.arrayContaining(['Aufrundung auf 0,5 Stunden']));
  });

  test('a report without a unit and without amounts has no per project block and its total is the sum of the entries', async () => {
    const written = await run({});

    expect(written).not.toContain('Per project');
    expect(written).toEqual(expect.arrayContaining(['TOTAL HOURS:', '1:40 h']));
  });

  test('a running entry only gives a total of 0:00 h and no adjustment', async () => {
    const written = await run({ unit: 60 }, [work({ end_time: null })]);

    expect(written).toEqual(expect.arrayContaining(['TOTAL HOURS:', '0:00 h']));
    expect(written).not.toContain('Rounding up to 1 hour');
  });
});
