const { withRates } = require('../src/utils/rates');

const rate = (project_id, valid_from, hourly_rate) => ({ project_id, valid_from, hourly_rate });
const entry = (project_id, start_time, hourly_rate = '1.00') => ({ id: `${project_id}-${start_time}`, project_id, start_time, hourly_rate });
const ratesOf = (entries, rates, timeZone) => withRates(entries, rates, timeZone).map((e) => e.hourly_rate);

// 80 until October, 95 from November 2026
const RAISED = [rate(1, '1970-01-01', '80.00'), rate(1, '2026-11-01', '95.00')];

describe('withRates', () => {
  test('prices an entry with the rate of the month it starts in', () => {
    const entries = [entry(1, new Date('2026-10-15T10:00:00Z')), entry(1, new Date('2026-11-15T10:00:00Z'))];

    expect(ratesOf(entries, RAISED)).toEqual(['80.00', '95.00']);
  });

  test('the last moment of the old month and the first of the new one belong to their own rates', () => {
    const entries = [entry(1, new Date('2026-10-31T23:59:59.999Z')), entry(1, new Date('2026-11-01T00:00:00.000Z'))];

    expect(ratesOf(entries, RAISED)).toEqual(['80.00', '95.00']);
  });

  test('accepts the start as an ISO string as well as a Date', () => {
    expect(ratesOf([entry(1, '2026-11-01T00:00:00Z')], RAISED)).toEqual(['95.00']);
  });

  test('follows the time zone: the same instant is in November in Berlin and still in October in Los Angeles', () => {
    const start = new Date('2026-10-31T23:30:00Z');

    expect(ratesOf([entry(1, start)], RAISED, 'Europe/Berlin')).toEqual(['95.00']);
    expect(ratesOf([entry(1, start)], RAISED, 'UTC')).toEqual(['80.00']);
    expect(ratesOf([entry(1, start)], RAISED, 'America/Los_Angeles')).toEqual(['80.00']);
  });

  test('Los Angeles reaches the new month only after its own midnight', () => {
    // 06:59 UTC on 1 November is 23:59 on 31 October in Los Angeles (UTC-7 until 1 November 2026 02:00), 07:00 is 00:00 on the 1st (PDT)
    expect(ratesOf([entry(1, new Date('2026-11-01T06:59:00Z'))], RAISED, 'America/Los_Angeles')).toEqual(['80.00']);
    expect(ratesOf([entry(1, new Date('2026-11-01T07:00:00Z'))], RAISED, 'America/Los_Angeles')).toEqual(['95.00']);
  });

  test('Berlin follows daylight saving time: the winter offset is one hour, the summer offset two', () => {
    const june = [rate(1, '1970-01-01', '80.00'), rate(1, '2026-07-01', '95.00')];

    // 22:00 UTC on 30 June is midnight on 1 July in Berlin (UTC+2); 22:00 UTC on 31 October is 23:00 on 31 October (UTC+1)
    expect(ratesOf([entry(1, new Date('2026-06-30T22:00:00Z'))], june, 'Europe/Berlin')).toEqual(['95.00']);
    expect(ratesOf([entry(1, new Date('2026-10-31T22:00:00Z'))], RAISED, 'Europe/Berlin')).toEqual(['80.00']);
  });

  test('uses UTC without a time zone', () => {
    expect(ratesOf([entry(1, new Date('2026-10-31T23:30:00Z'))], RAISED)).toEqual(['80.00']);
  });

  test('every project has its own history', () => {
    const rates = [...RAISED, rate(2, '1970-01-01', '50.00'), rate(2, '2026-12-01', '60.00')];
    const entries = [entry(1, new Date('2026-11-10T10:00:00Z')), entry(2, new Date('2026-11-10T10:00:00Z')), entry(2, new Date('2026-12-10T10:00:00Z'))];

    expect(ratesOf(entries, rates)).toEqual(['95.00', '50.00', '60.00']);
  });

  test('an entry of a project without any rate keeps its own rate', () => {
    const [kept] = withRates([entry(7, new Date('2026-11-10T10:00:00Z'), '42.00')], RAISED);

    expect(kept.hourly_rate).toBe('42.00');
  });

  test('an entry before the first rate of a project keeps its own rate', () => {
    const [kept] = withRates([entry(1, new Date('2026-03-10T10:00:00Z'), '42.00')], [rate(1, '2026-06-01', '90.00')]);

    expect(kept.hourly_rate).toBe('42.00');
  });

  test('a rate since the beginning (1970-01-01) covers every month', () => {
    expect(ratesOf([entry(1, new Date('1970-01-01T00:00:00Z')), entry(1, new Date('2040-05-05T00:00:00Z'))], [rate(1, '1970-01-01', '70.00')])).toEqual(['70.00', '70.00']);
  });

  test('the order of the rates does not matter', () => {
    const shuffled = [rate(1, '2026-11-01', '95.00'), rate(1, '2026-05-01', '85.00'), rate(1, '1970-01-01', '80.00')];
    const entries = [entry(1, new Date('2026-04-10T10:00:00Z')), entry(1, new Date('2026-07-10T10:00:00Z')), entry(1, new Date('2027-01-10T10:00:00Z'))];

    expect(ratesOf(entries, shuffled)).toEqual(['80.00', '85.00', '95.00']);
  });

  test('a rate that starts in the future does not apply to the months before it', () => {
    expect(ratesOf([entry(1, new Date('2026-11-10T10:00:00Z'))], [rate(1, '1970-01-01', '80.00'), rate(1, '2099-01-01', '200.00')])).toEqual(['80.00']);
  });

  test('keeps the other fields and the order of the entries, and does not change the given ones', () => {
    const given = entry(1, new Date('2026-11-10T10:00:00Z'));
    const entries = [given, entry(1, new Date('2026-10-10T10:00:00Z'))];

    const priced = withRates(entries, RAISED);

    expect(priced.map((e) => e.id)).toEqual(entries.map((e) => e.id));
    expect(priced[0]).toMatchObject({ project_id: 1, start_time: given.start_time });
    expect(given.hourly_rate).toBe('1.00');
  });

  test('no entries and no rates are fine', () => {
    expect(withRates([], RAISED)).toEqual([]);
    expect(withRates([entry(1, new Date('2026-11-10T10:00:00Z'), '42.00')], [])[0].hourly_rate).toBe('42.00');
  });
});
