import { msg } from '@lingui/core/macro'
import { settingsGroups } from './settingsGroups'

// The smallest billable unit of a customer in its form: one choice from a single list. Values are 'global' (use the global
// setting: the customer has no unit of its own) and the unit in minutes as text ('0' no unit for this customer, '30', '60').
// The units are those of the setting "Smallest billable unit" (settingsGroups.js), so a new unit appears here too. The API
// field is billableUnitMinutes: null for the global setting, else the number.
const unitChoices = settingsGroups
  .flatMap((group) => group.options)
  .find((option) => option.name === 'billableUnitMinutes')
  .choices

export const GLOBAL_UNIT = 'global'

// The choices for a select: [{ value, label }], the global setting first. i18n translates the labels.
export const billableUnitOptions = (i18n) => [
  { value: GLOBAL_UNIT, label: i18n._(msg`Use the global setting`) },
  ...unitChoices.map((choice) => ({ value: String(choice.value), label: i18n._(choice.label) })),
]

// The choice that a customer record (billable_unit_minutes from the API) has
export const billableUnitValueOf = (customer) => (customer?.billable_unit_minutes == null ? GLOBAL_UNIT : String(customer.billable_unit_minutes))

// The API field of a choice: null for the global setting, else the minutes as a number
export const billableUnitFieldOf = (value) => (value === GLOBAL_UNIT ? null : Number(value))

// The label of a customer's own unit, or null when it uses the global setting
export function ownBillableUnitLabel(i18n, customer) {
  const value = billableUnitValueOf(customer)
  return value === GLOBAL_UNIT ? null : billableUnitOptions(i18n).find((option) => option.value === value)?.label ?? null
}
