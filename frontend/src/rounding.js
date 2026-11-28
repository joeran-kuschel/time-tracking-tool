import { msg } from '@lingui/core/macro'

// The sentence that names the rounding rule of a report ({ minutes, direction } from the report, see
// backend utils/rounding.js), as a msg descriptor to translate with i18n._
const NOTES = {
  'up-5': msg`Hours rounded up to steps of 5 minutes.`,
  'up-10': msg`Hours rounded up to steps of 10 minutes.`,
  'up-15': msg`Hours rounded up to quarter hours.`,
  'up-30': msg`Hours rounded up to half hours.`,
  'up-60': msg`Hours rounded up to full hours.`,
  'nearest-5': msg`Hours rounded to the nearest 5 minutes.`,
  'nearest-10': msg`Hours rounded to the nearest 10 minutes.`,
  'nearest-15': msg`Hours rounded to the nearest quarter hour.`,
  'nearest-30': msg`Hours rounded to the nearest half hour.`,
  'nearest-60': msg`Hours rounded to the nearest full hour.`,
}

const MIXED = msg`Rounding differs by customer.`

// The sentence that names the billable unit of a report in minutes (30 or 60), and the name of the adjustment line of a
// project that was rounded up to it, as msg descriptors; null for no unit
const UNIT_NOTES = {
  30: msg`Monthly hours of each project rounded up to half hours.`,
  60: msg`Monthly hours of each project rounded up to full hours.`,
}
const UNIT_ADJUSTMENTS = { 30: msg`Rounding up to 0.5 hours`, 60: msg`Rounding up to 1 hour` }
export const billableUnitNote = (unit) => UNIT_NOTES[unit] ?? null
export const billableUnitAdjustment = (unit) => UNIT_ADJUSTMENTS[unit] ?? null

export const roundingNote = (rounding) => (rounding?.mixed ? MIXED : NOTES[`${rounding?.direction}-${rounding?.minutes}`] ?? null)

// The rule the server applied to the figures made of a list of entries: { minutes, direction } when all counted entries
// share one rule, { mixed: true } when customers differ, null when nothing is rounded. Each entry carries billed_rule
// (see the backend's utils/rounding.js: the rule of its customer, or null when none applies); only finished entries are
// counted, like the figures. The notes under the billing figures name this rule, so they always match the figures.
export function roundingOfEntries(entries) {
  const rules = new Set()
  for (const entry of entries ?? []) {
    if (entry.end_time && 'billed_rule' in entry) rules.add(JSON.stringify(entry.billed_rule ?? null))
  }
  if (rules.size === 0) return null
  if (rules.size === 1) return JSON.parse([...rules][0])
  return { mixed: true }
}

// The billable unit the server applied to the figures made of a list of entries: the unit in minutes when all counted entries
// share one, { mixed: true } when customers differ, 0 when none applies. Each entry carries billed_unit (see the backend's
// utils/billableUnit.js); only finished entries are counted, like the figures. Without the field nothing counts.
export function billableUnitOfEntries(entries) {
  const units = new Set()
  for (const entry of entries ?? []) {
    if (entry.end_time && 'billed_unit' in entry) units.add(entry.billed_unit ?? 0)
  }
  if (units.size === 0) return 0
  return units.size === 1 ? [...units][0] : { mixed: true }
}

const MIXED_UNIT = msg`Billable unit differs by customer.`

// The sentence under billing figures that name the unit: the unit's own sentence, or the one for differing units; null for none
export const billableUnitNoteOf = (unit) => (unit?.mixed ? MIXED_UNIT : billableUnitNote(unit))
