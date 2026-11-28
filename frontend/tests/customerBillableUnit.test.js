import { afterEach, describe, expect, test } from 'vitest'
import { i18n } from '@/i18n'
import { GLOBAL_UNIT, billableUnitFieldOf, billableUnitOptions, billableUnitValueOf, ownBillableUnitLabel } from '@/customerBillableUnit'
import { settingsGroups } from '@/settingsGroups'

afterEach(() => {
  i18n.activate('de')
})

describe('billableUnitOptions', () => {
  test('lists the global setting first, then every unit of the settings', () => {
    const units = settingsGroups.flatMap((group) => group.options).find((option) => option.name === 'billableUnitMinutes').choices.map((c) => String(c.value))

    expect(billableUnitOptions(i18n).map((option) => option.value)).toEqual(['global', ...units])
    expect(units).toEqual(['0', '30', '60'])
  })

  test('has German labels in German and English labels in English', () => {
    expect(billableUnitOptions(i18n).map((o) => o.label)).toEqual(['Globale Einstellung verwenden', 'Kein Minimum', 'Halbe Stunde (0,5 Stunden)', '1 Stunde'])
    i18n.activate('en')
    expect(billableUnitOptions(i18n).map((o) => o.label)).toEqual(['Use the global setting', 'No minimum', 'Half hour (0.5 hours)', '1 hour'])
  })
})

describe('billableUnitValueOf and billableUnitFieldOf', () => {
  test.each([
    [{ billable_unit_minutes: null }, 'global', null],
    [{}, 'global', null],
    [{ billable_unit_minutes: 0 }, '0', 0],
    [{ billable_unit_minutes: 30 }, '30', 30],
    [{ billable_unit_minutes: 60 }, '60', 60],
  ])('the customer %j is the choice %s and sends %j', (customer, value, field) => {
    expect(billableUnitValueOf(customer)).toBe(value)
    expect(billableUnitFieldOf(value)).toBe(field)
  })

  test('0 is an own unit (no minimum), not the global setting', () => {
    expect(billableUnitValueOf({ billable_unit_minutes: 0 })).not.toBe(GLOBAL_UNIT)
    expect(billableUnitFieldOf('0')).toBe(0)
  })

  test('every choice survives the way to the API and back', () => {
    for (const { value } of billableUnitOptions(i18n)) {
      expect(billableUnitValueOf({ billable_unit_minutes: billableUnitFieldOf(value) })).toBe(value)
    }
  })

  test('works for a missing customer', () => {
    expect(billableUnitValueOf(undefined)).toBe(GLOBAL_UNIT)
    expect(billableUnitValueOf(null)).toBe(GLOBAL_UNIT)
  })
})

describe('ownBillableUnitLabel', () => {
  test('is null for a customer on the global setting and the label of an own unit', () => {
    expect(ownBillableUnitLabel(i18n, { billable_unit_minutes: null })).toBeNull()
    expect(ownBillableUnitLabel(i18n, {})).toBeNull()
    expect(ownBillableUnitLabel(i18n, { billable_unit_minutes: 30 })).toBe('Halbe Stunde (0,5 Stunden)')
    expect(ownBillableUnitLabel(i18n, { billable_unit_minutes: 0 })).toBe('Kein Minimum')
  })

  test('follows the language', () => {
    i18n.activate('en')

    expect(ownBillableUnitLabel(i18n, { billable_unit_minutes: 60 })).toBe('1 hour')
  })

  test('is null for a unit the list does not know', () => {
    expect(ownBillableUnitLabel(i18n, { billable_unit_minutes: 45 })).toBeNull()
  })
})
