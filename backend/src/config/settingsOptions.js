const { patternProblem } = require('../utils/invoiceNumber');
const { BILLABLE_UNITS } = require('../utils/billableUnit');

// The app-wide options of the settings table: the name in the API, the column and a check for a valid value. This is
// the only place that knows the column names, so SQL never takes a column from a request (models/Settings.js builds
// it from this list). A new option is an entry here plus a migration that adds the column with its default. `fromColumn`
// (optional) turns what pg returns into the API value, e.g. the string of a DECIMAL column into a number.
// The steps in minutes; 0 is no rounding. The same list is in two database checks, which a migration that adds a step has to
// replace together: settings_rounding_minutes_check (007, 008) and customers_rounding_minutes_check (009). Tests fail when
// this list and a check disagree (settings.model.test.js, customer.model.test.js).
const ROUNDING_MINUTES = [0, 5, 10, 15, 30, 60];
const ROUNDING_DIRECTIONS = ['up', 'nearest'];
const WEEK_STARTS = ['monday', 'sunday'];
// 'small_business' charges no VAT (§19 UStG); the rates are those of Germany. Both lists are also database checks
// (settings_vat_mode_check, settings_vat_rate_check in migration 015)
const VAT_MODES = ['regular', 'small_business'];
const VAT_RATES = [0, 7, 19];
// The largest invoice number the counter table holds
const MAX_INVOICE_NUMBER = 99999999;
// The largest rate the column holds (DECIMAL(10, 2))
const MAX_RATE = 99999999.99;
// A rate in euros: a number from 0 with at most two decimals
// (the value must be within 1e-9 of its rounding to cents: float sums like 0.1 + 0.2 pass, 80.000000001 does not)
const isRate = (value) => Number.isFinite(value) && value >= 0 && value <= MAX_RATE && Math.abs(value - Math.round(value * 100) / 100) < 1e-9;

// Your own details for the sender block of the PDF report: null (not set) or a text that is already trimmed. The name is
// one line; the address can have a few lines (separated by \n, no other control characters).
const MAX_NAME = 100;
const MAX_TAX_ID = 30;
const MAX_BANK_LINES = 4;
const MAX_ADDRESS = 300;
const MAX_ADDRESS_LINES = 6;
const MAX_EMAIL = 254;
const hasControl = (text, allowed = '') => [...text].some((char) => char < ' ' && !allowed.includes(char));
const isTrimmedText = (value, max, allowed) =>
  typeof value === 'string' && value !== '' && value === value.trim() && value.length <= max && !hasControl(value, allowed);
// The format only (something@something.tld), not whether the address exists
const isEmail = (value) => isTrimmedText(value, MAX_EMAIL) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

const OPTIONS = {
  // Whether reports start with hourly rates and amounts
  showAmounts: { column: 'show_amounts', isValid: (value) => typeof value === 'boolean' },
  // The step the hours of an entry are rounded to in reports: 0 (no rounding), 5, 10, 15, 30 or 60 minutes (utils/rounding.js)
  roundingMinutes: { column: 'rounding_minutes', isValid: (value) => ROUNDING_MINUTES.includes(value) },
  // Whether an entry is rounded 'up' or to the 'nearest' step
  roundingDirection: { column: 'rounding_direction', isValid: (value) => ROUNDING_DIRECTIONS.includes(value) },
  // The smallest billable unit: the hours of a project in a month are rounded up to 0 (no unit), 30 or 60 minutes (utils/billableUnit.js)
  billableUnitMinutes: { column: 'billable_unit_minutes', isValid: (value) => BILLABLE_UNITS.includes(value) },
  // Whether the Reports page and the PDF name the rounding rule in a sentence
  showRoundingNote: { column: 'show_rounding_note', isValid: (value) => typeof value === 'boolean' },
  // The day the weeks of the Dashboard and the Entries filters start on; months and reports stay calendar months
  weekStart: { column: 'week_start', isValid: (value) => WEEK_STARTS.includes(value) },
  // Your own details, printed in the sender block of the PDF report; null is not set
  senderName: { column: 'sender_name', isValid: (value) => value === null || isTrimmedText(value, MAX_NAME) },
  senderAddress: {
    column: 'sender_address',
    isValid: (value) => value === null || (isTrimmedText(value, MAX_ADDRESS, '\n') && value.split('\n').length <= MAX_ADDRESS_LINES),
  },
  senderEmail: { column: 'sender_email', isValid: (value) => value === null || isEmail(value) },
  // Your tax ID (Steuernummer or USt-IdNr), one line; null is not set
  senderTaxId: { column: 'sender_tax_id', isValid: (value) => value === null || isTrimmedText(value, MAX_TAX_ID) },
  // Your bank details for the invoice (IBAN, BIC, bank): up to 4 lines; null is not set
  senderBankDetails: {
    column: 'sender_bank_details',
    isValid: (value) => value === null || (isTrimmedText(value, MAX_ADDRESS, '\n') && value.split('\n').length <= MAX_BANK_LINES),
  },
  // VAT for invoices: the mode and, for 'regular', the rate in percent
  vatMode: { column: 'vat_mode', isValid: (value) => VAT_MODES.includes(value) },
  vatRate: { column: 'vat_rate', isValid: (value) => VAT_RATES.includes(value) },
  // The pattern of invoice numbers, e.g. {YYYY}-{NNNN} (utils/invoiceNumber.js)
  invoiceNumberPattern: { column: 'invoice_number_pattern', isValid: (value) => patternProblem(value) === null },
  // The next invoice number of the counter the pattern uses today. It has no column: models/Settings.js reads and raises
  // it in invoice_counters, and refuses a number below the current one
  invoiceNextNumber: { counter: true, isValid: (value) => Number.isInteger(value) && value >= 1 && value <= MAX_INVOICE_NUMBER },
  // The hourly rate (euros) the form for a new project starts with; null is no default
  defaultHourlyRate: {
    column: 'default_hourly_rate',
    isValid: (value) => value === null || isRate(value),
    fromColumn: (value) => (value === null ? null : Number(value)),
  },
};

module.exports = OPTIONS;
