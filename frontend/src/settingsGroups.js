// The groups of the Settings page and the options in them, in the order they are shown. The page is built from this
// list and shows a group only when it has options. A new option also needs an entry in the backend's
// config/settingsOptions.js and a migration.
//
//   { id: 'billing', label: msg`Time and billing`, options: [ ... ] }
//
// A group can have a `note` (a msg descriptor), shown below its options.
//
// An option is { name, type, label, hint } where `name` is its key in /api/settings, `label` and the optional `hint`
// (shown under the field) are msg descriptors, and `type` is one of:
//   'checkbox'  a boolean
//   'select'    one of `choices`: [{ value, label }] (value a string or a number, label a msg descriptor)
//   'text'      one line of text; 'textarea' several lines; 'email' an email address (format checked when saving).
//               The value is a text, or null when empty; the page trims it. Options can set `maxLength` (what the field
//               accepts), `maxLines` (textarea) and `autoComplete` (the token that says what the field is)
//   'logo'      the logo for the PDF report: a preview, a file field and a Remove button; it stores the image at once
//               (not with Save) and has no value in /api/settings, so it needs no backend option
//   'integer'   a whole number from 1 to 99,999,999, typed as digits; its value is a number
//   'decimal'   an amount with up to two decimals, typed in the format of the active language ("80,00" / "80.00");
//               its value is a number, or null when empty. The page shows an error for anything else and does not save it
// A text option can have `check(text)`, which returns null for a usable text or a kind of problem (the Settings page
// has a message for each), and any option can have `preview(values)`, which returns a text shown live under the field
// (or null for none) from what the form shows now; `previewLabel` (a msg descriptor) introduces it.
// `disabledWhen(values)` (optional) tells from the current values of the form whether the field is disabled, and
// `disabledHint` (a msg descriptor) says why; it replaces the hint while the field is disabled.
import { msg } from '@lingui/core/macro'
import { patternProblem, previewInvoiceNumber, MAX_PATTERN } from './invoiceNumber'

// The option types that are typed text (a 'decimal' is typed text too, but is read as an amount)
export const textTypes = ['text', 'email', 'textarea']

// The placeholders of the invoice number pattern, as variables so that the translators see names, not {0}
const year = '{YYYY}'
const shortYear = '{YY}'
const month = '{MM}'
const counter = '{NNNN}'
const example = '{YYYY}-{NNNN}'

export const settingsGroups = [
  {
    id: 'billing',
    label: msg`Time and billing`,
    note: msg`Rounding also applies to the reports of past months. PDF and CSV files you have already downloaded do not change.`,
    options: [
      {
        name: 'showAmounts',
        type: 'checkbox',
        label: msg`Show hourly rate and amounts in reports`,
        hint: msg`The Reports page starts with this. You can still change it for a single report.`,
      },
      {
        name: 'defaultHourlyRate',
        type: 'decimal',
        label: msg`Default hourly rate for new projects (€)`,
        hint: msg`New projects start with this rate, which you can change for each project. Leave it empty for no default. Existing projects and reports do not change.`,
      },
      {
        name: 'roundingMinutes',
        type: 'select',
        label: msg`Round time entries`,
        hint: msg`Each entry is rounded on its own in reports. The stored times never change. A customer can have its own rule.`,
        choices: [
          { value: 0, label: msg`No rounding` },
          { value: 5, label: msg`5 minutes` },
          { value: 10, label: msg`10 minutes` },
          { value: 15, label: msg`Quarter hour (15 minutes)` },
          { value: 30, label: msg`Half hour (30 minutes)` },
          { value: 60, label: msg`Hour (60 minutes)` },
        ],
      },
      {
        name: 'roundingDirection',
        type: 'select',
        label: msg`Direction`,
        choices: [
          { value: 'up', label: msg`Up` },
          { value: 'nearest', label: msg`To the nearest` },
        ],
        disabledWhen: (values) => !values.roundingMinutes,
        disabledHint: msg`Choose a step in "Round time entries" to set the direction.`,
      },
      {
        name: 'showRoundingNote',
        type: 'checkbox',
        label: msg`Name the rounding rule in reports`,
        hint: msg`Adds a sentence such as "Hours rounded up to quarter hours." to the Reports page and the PDF.`,
        disabledWhen: (values) => !values.roundingMinutes,
        disabledHint: msg`Choose a step in "Round time entries" first.`,
      },
      {
        name: 'billableUnitMinutes',
        type: 'select',
        label: msg`Smallest billable unit`,
        hint: msg`The hours of each project in a month are added up and rounded up to this unit, after the rounding of single entries. The stored times never change. A customer can have its own unit.`,
        choices: [
          { value: 0, label: msg`No minimum` },
          { value: 30, label: msg`Half hour (0.5 hours)` },
          { value: 60, label: msg`1 hour` },
        ],
      },
    ],
  },
  {
    id: 'calendar',
    label: msg`Calendar`,
    options: [
      {
        name: 'weekStart',
        type: 'select',
        label: msg`First day of the week`,
        hint: msg`The Dashboard and the period choices This week and Last week on the Entries page start their weeks on this day. Months and reports stay calendar months.`,
        choices: [
          { value: 'monday', label: msg`Monday` },
          { value: 'sunday', label: msg`Sunday` },
        ],
      },
    ],
  },
  {
    id: 'details',
    label: msg`Your details`,
    note: msg`Your name, address and email are printed at the top right of the PDF report, next to the logo. Leave them empty for a report without a sender block. The CSV does not change.`,
    options: [
      {
        name: 'logo',
        type: 'logo',
        label: msg`Logo`,
        hint: msg`PNG or JPEG, up to 1 MB and 2000 × 2000 pixels. Printed at the top left of the PDF report. It is saved as soon as you choose it.`,
      },
      {
        name: 'senderName',
        type: 'text',
        label: msg`Your name or business name`,
        maxLength: 100,
        autoComplete: 'name',
      },
      {
        name: 'senderAddress',
        type: 'textarea',
        label: msg`Address`,
        hint: msg`Up to 6 lines, for example street and town.`,
        maxLength: 300,
        maxLines: 6,
        autoComplete: 'street-address',
      },
      {
        name: 'senderEmail',
        type: 'email',
        label: msg`Email address`,
        maxLength: 254,
        autoComplete: 'email',
      },
      {
        name: 'senderTaxId',
        type: 'text',
        label: msg`Tax ID`,
        hint: msg`Your Steuernummer or USt-IdNr. Kept for invoices; it is not printed on reports.`,
        maxLength: 30,
      },
    ],
  },
  {
    id: 'invoicing',
    label: msg`Invoicing`,
    note: msg`These settings are used by invoices, which can be created in a later version. Nothing else changes.`,
    options: [
      {
        name: 'vatMode',
        type: 'select',
        label: msg`VAT`,
        choices: [
          { value: 'regular', label: msg`Regular, with VAT` },
          { value: 'small_business', label: msg`Small business, no VAT (§19 UStG)` },
        ],
      },
      {
        name: 'vatRate',
        type: 'select',
        label: msg`VAT rate`,
        choices: [
          { value: 19, label: msg`19 %` },
          { value: 7, label: msg`7 %` },
          { value: 0, label: msg`0 %` },
        ],
        disabledWhen: (values) => values.vatMode === 'small_business',
        disabledHint: msg`Small businesses charge no VAT.`,
      },
      {
        name: 'invoiceNumberPattern',
        type: 'text',
        label: msg`Invoice number pattern`,
        hint: msg`Placeholders: ${year} year, ${shortYear} short year, ${month} month, and one counter such as ${counter} (four digits). Example: ${example}.`,
        maxLength: MAX_PATTERN,
        check: patternProblem,
      },
      {
        name: 'invoiceNextNumber',
        type: 'integer',
        label: msg`Next invoice number`,
        hint: msg`The counter can only be raised, so a number is never used twice. If the pattern has a year, the counter starts again at 1 every year.`,
        preview: previewInvoiceNumber,
        previewLabel: msg`The next invoice would get the number`,
      },
      {
        name: 'senderBankDetails',
        type: 'textarea',
        label: msg`Bank details`,
        hint: msg`For example your IBAN, BIC and the bank. Up to 4 lines.`,
        maxLength: 300,
        maxLines: 4,
      },
    ],
  },
]
