import { describe, expect, test } from 'vitest'
import { billableUnitAdjustment, billableUnitNote, billableUnitNoteOf, billableUnitOfEntries, roundingNote, roundingOfEntries } from '@/rounding'
import { settingsGroups } from '@/settingsGroups'

describe('roundingNote', () => {
  test.each([
    [{ minutes: 15, direction: 'up' }, 'Hours rounded up to quarter hours.'],
    [{ minutes: 30, direction: 'up' }, 'Hours rounded up to half hours.'],
    [{ minutes: 15, direction: 'nearest' }, 'Hours rounded to the nearest quarter hour.'],
    [{ minutes: 30, direction: 'nearest' }, 'Hours rounded to the nearest half hour.'],
    [{ minutes: 60, direction: 'up' }, 'Hours rounded up to full hours.'],
    [{ minutes: 60, direction: 'nearest' }, 'Hours rounded to the nearest full hour.'],
    [{ minutes: 5, direction: 'up' }, 'Hours rounded up to steps of 5 minutes.'],
    [{ minutes: 10, direction: 'up' }, 'Hours rounded up to steps of 10 minutes.'],
    [{ minutes: 5, direction: 'nearest' }, 'Hours rounded to the nearest 5 minutes.'],
    [{ minutes: 10, direction: 'nearest' }, 'Hours rounded to the nearest 10 minutes.'],
  ])('names the rule %j', (rounding, sentence) => {
    expect(roundingNote(rounding).message).toBe(sentence)
  })

  test.each([[undefined], [null], [{}], [{ minutes: 20, direction: 'up' }], [{ minutes: 45, direction: 'nearest' }], [{ minutes: 15, direction: 'down' }]])(
    'names no rule for %j', (rounding) => {
      expect(roundingNote(rounding)).toBeNull()
    }
  )
})

describe('roundingOfEntries', () => {
  const rule = { minutes: 15, direction: 'up' }
  const other = { minutes: 60, direction: 'nearest' }
  const done = (extra) => ({ end_time: '2026-09-21T10:00:00', ...extra })

  test('takes the rule the server applied from the finished entries', () => {
    expect(roundingOfEntries([done({ billed_hours: '1.25', billed_rule: rule }), done({ billed_hours: '0.50', billed_rule: rule })])).toEqual(rule)
  })

  test('counts finished entries only, like the figures: a running entry does not count', () => {
    expect(roundingOfEntries([{ id: 1, billed_hours: null, billed_rule: rule }])).toBeNull()
    expect(roundingOfEntries([{ id: 1, billed_rule: other }, done({ billed_rule: rule })])).toEqual(rule)
  })

  test('says the rounding is mixed when customers have different rules', () => {
    expect(roundingOfEntries([done({ billed_rule: rule }), done({ billed_rule: other })])).toEqual({ mixed: true })
  })

  test('says it is mixed when the rules differ only in the direction', () => {
    expect(roundingOfEntries([done({ billed_rule: rule }), done({ billed_rule: { ...rule, direction: 'nearest' } })])).toEqual({ mixed: true })
  })

  test('does not mutate the entries', () => {
    const entries = [done({ billed_rule: rule }), done({ billed_rule: other })]
    const copy = JSON.parse(JSON.stringify(entries))

    roundingOfEntries(entries)

    expect(entries).toEqual(copy)
  })

  test('says it is mixed when one customer is rounded and another is exact', () => {
    expect(roundingOfEntries([done({ billed_rule: rule }), done({ billed_rule: null })])).toEqual({ mixed: true })
  })

  test('is null when the entries are exact: no rule field, or all customers without a rule', () => {
    expect(roundingOfEntries([done({ id: 1 }), done({ id: 2 })])).toBeNull()
    expect(roundingOfEntries([done({ billed_rule: null }), done({ billed_rule: null })])).toBeNull()
  })

  test.each([[[]], [null], [undefined]])('is null for %j', (entries) => {
    expect(roundingOfEntries(entries)).toBeNull()
  })

  test('gives a rule that roundingNote can name', () => {
    expect(roundingNote(roundingOfEntries([done({ billed_rule: rule })])).message).toBe('Hours rounded up to quarter hours.')
  })

  test('gives a note for mixed rules', () => {
    expect(roundingNote(roundingOfEntries([done({ billed_rule: rule }), done({ billed_rule: other })])).message).toBe('Rounding differs by customer.')
  })
})

// A step offered in the settings needs a sentence, or the Reports page and the notes under the billing figures would
// say nothing about it
describe('every rounding step offered in the settings has a sentence', () => {
  const choices = settingsGroups.flatMap((group) => group.options).find((option) => option.name === 'roundingMinutes').choices
  const steps = choices.map((choice) => choice.value).filter((minutes) => minutes > 0)

  test('lists the steps of the settings', () => {
    expect(steps).toEqual([5, 10, 15, 30, 60])
  })

  test.each(steps.flatMap((minutes) => ['up', 'nearest'].map((direction) => [minutes, direction])))('%s minutes, %s', (minutes, direction) => {
    const note = roundingNote({ minutes, direction })

    expect(note).not.toBeNull()
    expect(note.message).toMatch(/^Hours rounded/)
  })
})

describe('the billable unit texts', () => {
  test.each([
    [30, 'Monthly hours of each project rounded up to half hours.', 'Rounding up to 0.5 hours'],
    [60, 'Monthly hours of each project rounded up to full hours.', 'Rounding up to 1 hour'],
  ])('name the unit of %i minutes', (unit, sentence, adjustment) => {
    expect(billableUnitNote(unit).message).toBe(sentence)
    expect(billableUnitAdjustment(unit).message).toBe(adjustment)
  })

  test.each([[0], [15], [45], [undefined], [null]])('name nothing for %j', (unit) => {
    expect(billableUnitNote(unit)).toBeNull()
    expect(billableUnitAdjustment(unit)).toBeNull()
  })
})

describe('billableUnitOfEntries', () => {
  const finished = (unit, extra = {}) => ({ end_time: '2026-09-21T10:00:00', billed_unit: unit, ...extra })

  test('is the unit all counted entries share', () => {
    expect(billableUnitOfEntries([finished(60), finished(60)])).toBe(60)
    expect(billableUnitOfEntries([finished(30)])).toBe(30)
  })

  test('says the units are mixed when customers differ, also with one customer on no unit', () => {
    expect(billableUnitOfEntries([finished(30), finished(60)])).toEqual({ mixed: true })
    expect(billableUnitOfEntries([finished(60), finished(0)])).toEqual({ mixed: true })
  })

  test('is 0 when every customer is on no unit', () => {
    expect(billableUnitOfEntries([finished(0), finished(0)])).toBe(0)
    expect(billableUnitOfEntries([finished(null)])).toBe(0)
  })

  test('is 0 without entries, without the field or for undefined', () => {
    expect(billableUnitOfEntries([])).toBe(0)
    expect(billableUnitOfEntries(undefined)).toBe(0)
    expect(billableUnitOfEntries([{ end_time: '2026-09-21T10:00:00' }])).toBe(0)
  })

  test('ignores running entries, so they can not make the units look mixed', () => {
    expect(billableUnitOfEntries([finished(60), finished(30, { end_time: null })])).toBe(60)
    expect(billableUnitOfEntries([finished(30, { end_time: null })])).toBe(0)
  })
})

describe('billableUnitNoteOf', () => {
  test('is the sentence of the unit', () => {
    expect(billableUnitNoteOf(30).message).toBe('Monthly hours of each project rounded up to half hours.')
    expect(billableUnitNoteOf(60).message).toBe('Monthly hours of each project rounded up to full hours.')
  })

  test('is its own sentence for units that differ', () => {
    expect(billableUnitNoteOf({ mixed: true }).message).toBe('Billable unit differs by customer.')
  })

  test.each([[0], [null], [undefined], [45]])('is null for %j', (unit) => {
    expect(billableUnitNoteOf(unit)).toBeNull()
  })
})
