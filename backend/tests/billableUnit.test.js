const { BILLABLE_UNITS, roundUpToUnit, unitOfCustomer, unitOfEntry, unitNote, adjustmentLabel } = require('../src/utils/billableUnit');
const { activateLocale } = require('../src/i18n');

describe('roundUpToUnit', () => {
  test.each([
    [0, 30, 0],
    [0, 60, 0],
    [1, 30, 30],
    [29, 30, 30],
    [30, 30, 30],
    [31, 30, 60],
    [60, 30, 60],
    [1, 60, 60],
    [59, 60, 60],
    [60, 60, 60],
    [61, 60, 120],
    [600, 60, 600],
    [601, 60, 660],
  ])('%i minutes with a unit of %i are %i', (minutes, unit, expected) => {
    expect(roundUpToUnit(minutes, unit)).toBe(expected);
  });

  test('leaves the minutes as they are without a unit', () => {
    expect(roundUpToUnit(47, 0)).toBe(47);
    expect(roundUpToUnit(0, 0)).toBe(0);
  });
});

describe('the unit that applies', () => {
  test('is the one of the settings; no customer column means the global unit', () => {
    expect(unitOfCustomer({ id: 1 }, 30)).toBe(30);
    expect(unitOfCustomer(null, 60)).toBe(60);
    expect(unitOfEntry({}, 30)).toBe(30);
  });

  test('is 0 when nothing is set', () => {
    expect(unitOfCustomer(undefined, undefined)).toBe(0);
    expect(unitOfEntry({}, undefined)).toBe(0);
  });

  test('a customer column wins over the global unit, and 0 is no unit for that customer', () => {
    expect(unitOfCustomer({ billable_unit_minutes: 60 }, 30)).toBe(60);
    expect(unitOfCustomer({ billable_unit_minutes: 0 }, 30)).toBe(0);
    expect(unitOfEntry({ customer_billable_unit_minutes: 0 }, 60)).toBe(0);
    expect(unitOfEntry({ customer_billable_unit_minutes: 30 }, 60)).toBe(30);
  });
});

describe('the texts of a unit', () => {
  test('lists the units 0, 30 and 60', () => {
    expect(BILLABLE_UNITS).toEqual([0, 30, 60]);
  });

  test.each([
    ['en', 30, 'Monthly hours of each project rounded up to half hours.', 'Rounding up to 0.5 hours'],
    ['en', 60, 'Monthly hours of each project rounded up to full hours.', 'Rounding up to 1 hour'],
    ['de', 30, 'Monatsstunden je Projekt auf halbe Stunden aufgerundet.', 'Aufrundung auf 0,5 Stunden'],
    ['de', 60, 'Monatsstunden je Projekt auf volle Stunden aufgerundet.', 'Aufrundung auf 1 Stunde'],
  ])('in %s for %i minutes', (locale, unit, sentence, label) => {
    activateLocale(locale);

    expect(unitNote(unit)).toBe(sentence);
    expect(adjustmentLabel(unit)).toBe(label);
  });

  test.each([[0], [15], [null], [undefined]])('there is no sentence and no label for %p', (unit) => {
    activateLocale('en');

    expect(unitNote(unit)).toBeNull();
    expect(adjustmentLabel(unit)).toBeNull();
  });
});

describe('withBilledUnit', () => {
  const { withBilledUnit } = require('../src/utils/billableUnit');

  test('gives each entry the unit of its customer: its own, else the global one', () => {
    const entries = [{ id: 1, customer_billable_unit_minutes: 30 }, { id: 2, customer_billable_unit_minutes: null }, { id: 3, customer_billable_unit_minutes: 0 }];

    expect(withBilledUnit(entries, 60).map((e) => e.billed_unit)).toEqual([30, 60, 0]);
  });

  test('keeps the other fields and does not change the given entries', () => {
    const entries = [{ id: 1, description: 'x' }];

    const [billed] = withBilledUnit(entries, 60);

    expect(billed).toEqual({ id: 1, description: 'x', billed_unit: 60 });
    expect(entries[0]).not.toHaveProperty('billed_unit');
  });

  test('returns the entries as they are when no unit applies anywhere', () => {
    const entries = [{ id: 1, customer_billable_unit_minutes: null }];

    expect(withBilledUnit(entries, 0)).toBe(entries);
    expect(withBilledUnit(entries, undefined)).toBe(entries);
    expect(withBilledUnit([], 60)).toEqual([]);
  });

  test('a customer with an own unit marks its entries without a global unit; the others get 0', () => {
    const entries = [{ id: 1, customer_billable_unit_minutes: 30 }, { id: 2, customer_billable_unit_minutes: null }];

    expect(withBilledUnit(entries, 0).map((e) => e.billed_unit)).toEqual([30, 0]);
  });

  test('a customer with the own unit 0 alone still marks the entries (the unit was looked at)', () => {
    const entries = [{ id: 1, customer_billable_unit_minutes: 0 }];

    expect(withBilledUnit(entries, 0)).toEqual([{ id: 1, customer_billable_unit_minutes: 0, billed_unit: 0 }]);
  });
});
