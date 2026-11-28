import { describe, expect, test } from 'vitest'
import { i18n, activateLocale } from '@/i18n'
import { monthValue, rateMonthLabel, rateMonthOptions } from '@/rates'

describe('monthValue', () => {
  test.each([
    [new Date(2026, 10, 28), '2026-11'],
    [new Date(2026, 0, 1), '2026-01'],
    [new Date(2026, 11, 31, 23, 59), '2026-12'],
    [new Date(2027, 0, 1, 0, 0), '2027-01'],
  ])('%s is %s in local time', (date, value) => {
    expect(monthValue(date)).toBe(value)
  })
})

describe('rateMonthLabel', () => {
  test.each([
    ['2026-11-01', 'November 2026'],
    ['2026-11', 'November 2026'],
    ['2026-01-01', 'Januar 2026'],
    ['2026-12-01', 'Dezember 2026'],
  ])('writes %s as a month in German', (value, label) => {
    expect(rateMonthLabel(i18n, value)).toBe(label)
  })

  test('writes the month in English after a language switch', () => {
    activateLocale('en')

    expect(rateMonthLabel(i18n, '2026-01-01')).toBe('January 2026')
    expect(rateMonthLabel(i18n, '2026-12-01')).toBe('December 2026')
  })

  test('is a calendar month in every time zone: the first of a month stays in that month', () => {
    expect(rateMonthLabel(i18n, '2026-03-01')).toBe('März 2026')
  })
})

describe('rateMonthOptions', () => {
  const now = new Date(2026, 10, 28)

  test('offers 25 months, a year back and a year ahead, oldest first', () => {
    const options = rateMonthOptions(i18n, now)

    expect(options).toHaveLength(25)
    expect(options[0]).toEqual({ value: '2025-11', label: 'November 2025' })
    expect(options[12]).toEqual({ value: '2026-11', label: 'November 2026' })
    expect(options[24]).toEqual({ value: '2027-11', label: 'November 2027' })
  })

  test('has every month once, in a row, over a year change', () => {
    const values = rateMonthOptions(i18n, now).map((option) => option.value)

    expect(new Set(values).size).toBe(25)
    expect(values.slice(1, 3)).toEqual(['2025-12', '2026-01'])
  })

  test('starts in the right month on the 31st (no month overflow)', () => {
    const options = rateMonthOptions(i18n, new Date(2026, 2, 31))

    expect(options[12].value).toBe('2026-03')
    expect(options[11].value).toBe('2026-02')
    expect(options[13].value).toBe('2026-04')
  })

  test('starts in the right month in January and December', () => {
    expect(rateMonthOptions(i18n, new Date(2026, 0, 15))[0].value).toBe('2025-01')
    expect(rateMonthOptions(i18n, new Date(2026, 11, 15))[24].value).toBe('2027-12')
  })

  test('uses today without a date', () => {
    expect(rateMonthOptions(i18n)[12].value).toBe(monthValue(new Date()))
  })

  test('has English labels after a language switch', () => {
    activateLocale('en')

    expect(rateMonthOptions(i18n, now)[12].label).toBe('November 2026')
  })
})
