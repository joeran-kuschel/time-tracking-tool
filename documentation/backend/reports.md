# Reports API

Monthly reports list a customer's time entries of one month, as JSON, as a PDF or as a CSV file.

## Endpoints

All paths are under `/api/reports`.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/customer/:customerId?month=M&year=YYYY&tz=Europe/Berlin&amounts=1` | The report as JSON |
| `GET` | `/customer/:customerId/pdf?month=M&year=YYYY&lang=de\|en&tz=Europe/Berlin&amounts=1` | The report as a PDF download; with `&inline=1` the browser shows it instead (the Dashboard's **Preview PDF**) |
| `GET` | `/customer/:customerId/csv?month=M&year=YYYY&lang=de\|en&tz=Europe/Berlin&amounts=1` | The same entries as a CSV download, see below |
| `PUT` | `/customer/:customerId/status` | Sets the report status, see below |
| `GET` | `/overview?customerId=&month=YYYY-MM&tz=Europe/Berlin&limit=&offset=` | The list of all reports, see [Report list](#report-list) |

`month` (1–12) and `year` are required; a missing or invalid value answers `400` (`month=abc`, `month=13`).
`amounts` is optional, see [Amounts](#amounts). `group=task` is optional too, see [Sum per day and task](#sum-per-day-and-task); any other value answers `400` (*group must be task*). All three report endpoints take it.

## Amounts

Amounts (hourly rate × hours) are optional, because the report is not the invoice. The query parameter `amounts` of the
JSON report, the PDF and the CSV is absent, `0` or `1`; anything else (`amounts=2`, `amounts=`, `amounts=abc`, a
repeated `amounts`) answers `400` with `{ "error": "amounts must be 0 or 1" }`. `reportController.js` reads it with
`parseFlag`. **Without the flag, or with `0`, every output is exactly what it was before**: the same JSON fields, the
same PDF layout and the same CSV columns. The Dashboard and its **Preview PDF** link never pass it.

The money rules are in one place, `utils/amounts.js`, and are the same for all three formats:

- An entry counts whole minutes (`reportMinutes` in `utils/hours.js`): the time between start and end rounded to a whole
  minute (half up), or with a rounding rule the rounded `billed_hours`. The PDF and the Reports page print them as
  `h:mm h` ([Durations](../ui/durations.md)).
- The rate is the project's rate valid in the month the entry starts in ([Rate history](projects.md#rate-history); `hourly_rate` of the entry, `DECIMAL(10,2)`), counted in cents. A missing or invalid rate counts as 0. A report has one rate for each project, because a rate applies from a month.
- An entry's amount is `round(minutes × rate in cents / 60)` cents, so every printed row equals the printed time × the
  printed rate (1:05 h at 95,00 €/h is 102,92 €; before durations became `h:mm`, the amount was calculated from the
  printed 1,08 h and was 102,60 €).
- A project's amount is the sum of its entries' amounts and the total is the sum of the projects, so the printed
  numbers add up exactly (20 minutes at 33,33 €/h are 11,11 €). Time per project and in the total add up the
  entries' whole minutes (except entries that end before they start, see below).
- A running entry (no end time) has 0 minutes and 0 amount; its row is still shown. A project with a rate of 0 is shown
  with `0,00 €`, not hidden.
- An entry that ends before it starts counts as 0 minutes and 0,00 € in the amounts (so no amount is ever negative), and
  the project hours add up the same 0. Stopping the timer no longer saves such entries; old ones are found and fixed as described in [Time entries](time-entries.md#entries-that-end-before-they-start). The hours
  printed in the entry rows and `totalHours` are not changed and still show the negative value.
- The currency is always EUR; there is no currency setting. Projects keep the order of their first entry.

## Billable unit

The setting `billableUnitMinutes` ([Settings API](settings.md); 0, 30 or 60) rounds the hours of each **project in a month** up to the unit, after the
rounding of single entries (`utils/billableUnit.js`, used by `reportAmounts` in `utils/amounts.js`). It changes how a report
is billed, never the stored entries.

- `reportAmounts(entries, unitMinutes)` sums the project's entry minutes (an entry that ends before it starts counts 0, as
  before), rounds the sum up (`roundUpToUnit`; 0 stays 0, so a project without hours or with only a running entry has no
  charge), and bills the **billed minutes × the project's rate** in cents. A project line then has `minutes` and `cents` (billed),
  `adjustmentMinutes` and `adjustmentCents` (the difference to its entries). The total is the sum of the project lines; entry
  amounts stay as they were, so the project line no longer equals the sum of its entries, and the adjustment closes the gap.
  Without a unit nothing changes.
- **Which unit:** `unitOfCustomer` (the customer's own `billable_unit_minutes`, see [Customers API](customers.md#billable-unit), else the setting; 0 is no unit for that customer).
- **JSON report** (`GET /api/reports/customer/:id`): with a unit it has `billableUnit` (minutes) and always `projects`
  (also without `amounts`): `projectId`, `name`, `hours` (rounded up) and `adjustmentHours`; with `amounts` also `hourlyRate`,
  `amount` and `adjustmentAmount`. `totalHours` is then the sum of the billed project hours. Without a unit the fields are
  the same as before.
- **PDF:** the title names the unit (`report.unit.30` / `report.unit.60`), the per project block is shown also without amounts
  (hours only), and a project that was rounded up has a line below it with the adjustment (`report.adjustment.*`); the total
  is the billed total.
- **CSV:** after the entries, one row per rounded project with the adjustment hours (and the amount), so the Hours and Amount
  columns add up to the billed total.
- **Report list:** `reportsOf` counts the minutes like the report (`unitOfEntry`, `roundUpToUnit`), so the list and the report
  agree. Invoices use it too ([Invoices API](invoices.md)), and so do the Dashboard and the month summary ([Dashboard API](dashboard.md), [Time entries API](time-entries.md)), which add what the unit changes in a month (`utils/unitAdjustments.js`).

## Rounding

A customer can have its own rule ([Customers API](customers.md#rounding-rule)); otherwise the settings `roundingMinutes` (0, 5, 10, 15, 30 or 60) and `roundingDirection` (`up` or `nearest`), see [Settings API](settings.md),
round the hours of each entry in the JSON report, the PDF and the CSV. The rule is in one place, `utils/rounding.js`:

- Each entry is rounded **on its own**, not the sum of a day or month. The stored entries are never changed.
- **Which rule:** the one of the entry's customer, otherwise the global one. A customer set to *no rounding* stays exact
  although the global setting rounds, and a customer with an own rule is rounded although the global setting is off. The
  entry queries add the customer's columns as `customer_rounding_minutes` and `customer_rounding_direction`
  (`models/TimeEntry.js`), and `withBilledHours` / `withBilling` resolve the rule per entry. A report is about one
  customer, so it has exactly one rule (`ruleOfCustomer`) and the sentence, the PDF note and `rounding` work as before.
- `up` rounds up to the next step (65 minutes at a quarter hour: 1.25 h; 75 minutes stay 1.25 h; 76 minutes: 1.50 h).
  `nearest` rounds to the closest step and a halfway case rounds up (65 minutes: 1.00 h; 68 minutes: 1.25 h). The step
  of 60 minutes gives full hours: 61 minutes up are 2.00 h, 30 minutes to the nearest are 1.00 h.
- An entry longer than 0 never counts less than one step: 14 minutes at a half hour, to the nearest, are 0.50 h. An
  entry of 0 minutes stays 0.
- It works on whole seconds, so the rounding itself has no float error.
- **Time is printed as `h:mm h`** on the Reports page and in the PDF, and the amounts are calculated from the same
  whole minutes, so a step of 5 or 10 minutes is exact: twelve entries of 5 minutes add up to `1:00 h`, six of 10 minutes
  too. Only the CSV and the JSON report (data, not display) have decimal hours, which cannot hold a minute exactly
  (5 minutes is 0.0833 h and is written as 0.08).
- A running entry has no end yet and counts 0 hours until it is stopped. An entry that ends before it starts is not
  rounded and keeps its old behavior (see [Amounts](#amounts)).
- The amounts use the rounded time, so printed time × rate is the printed amount on every row, and the project lines
  and the total add up the rounded values.

The same rounded hours reach the Dashboard and the month summary of the Time tracking page, so their billing figures equal
the report: `withBilling` in `utils/rounding.js` adds `billed_hours`, `billed_amount` and `billed_rule` (the rule that applies to the entry's customer, or `null` when none does; the amount of an entry in cents
by the rule above, as a string with two decimals) to the entries of `GET /api/dashboard` ([Dashboard
API](dashboard.md)) and `GET /api/time-entries/customer/:id` ([Time entries API](time-entries.md)). The tracked time
(timer, entry lists, Entries search, the Dashboard's week and month hours and chart) is never rounded.

`reportController.js` reads the settings once per request (`roundingRuleOf`) and adds `billed_hours` (a string with two
decimals) to each entry (`withBilledHours`); `reportMinutes(entry)` in `utils/hours.js` is the time a report counts for
an entry in whole minutes: `billed_hours` when there is one, otherwise the exact time rounded to a minute. Without a rule (the default) the entries get no
`billed_hours` and every report is exactly as before.

## Time zone

`tz` is the browser's IANA time zone (the frontend sends `Intl.DateTimeFormat().resolvedOptions().timeZone`). A month
runs from midnight on the 1st to midnight on the 1st of the next month **in that time zone**, so the report has the
same entries as the Dashboard and the Time tracking page. An entry started at 00:30 on 1 October in Berlin belongs to
October. Without `tz`, or with an unknown one, the month is taken in UTC.

`utils/period.js` turns month, year and time zone into a UTC range with `monthRange`; the queries select entries with
`from <= start_time < to`. Times are stored as UTC, and the backend runs in UTC (`process.env.TZ` is set in
`server.js`), because `pg` reads `TIMESTAMP` columns as local time.

## JSON report

```json
{
  "customerId": "1",
  "month": 9,
  "year": 2026,
  "entries": [{ "id": 1, "start_time": "…", "end_time": "…", "description": "…",
                "project_name": "Website", "hourly_rate": "80.00", "customer_name": "Muster GmbH", "customer_id": 1 }],
  "totalHours": "1.50",
  "status": "draft"
}
```

- Entries are all entries of the customer's projects whose **start time** lies in the month, newest first.
- Running entries (no `end_time`) are included and count as 0 hours.
- `totalHours` is a string with two decimals: the sum of the entries' whole minutes divided by 60 (with a rounding rule,
  of the rounded ones). The JSON stays decimal, it is data.
- With a rounding rule (see [Rounding](#rounding)) each entry also has `billed_hours` (`null` for a running entry or
  one that ends before it starts), and the report has `rounding`: `{ "minutes": 15, "direction": "up" }`. Without a
  rule neither field is there. `rounding` is data about the rule, whatever the setting `showRoundingNote` says; the
  Reports page reads that setting to decide whether to print the sentence.
- `status` is the report status of that customer and month.
- With `amounts=1` each entry also has `amount` (a string with two decimals), and the report has `currency` (`"EUR"`),
  `totalAmount` and `projects`, one line per project in the order of its first entry:
  `{ "projectId": 1, "name": "Website", "hours": "1.50", "hourlyRate": "80.00", "amount": "120.00" }`
  (all numbers are strings with two decimals).

## PDF report

- **Sender block:** when you stored your details in the settings (`senderName`, `senderAddress`, `senderEmail`,
  [Settings API](settings.md)), the PDF starts with them at the top right, right-aligned: the name in bold, one line per
  line of the address, the email. With a [logo](settings.md#logo), it is drawn at the top left, scaled to fit 150 × 70
  points (a smaller image keeps its size), and the text moves to the right of it, in the remaining width. A logo alone
  is fine; a logo that the library cannot draw is left out and never breaks the report. Only the PDF loads the logo
  (`Logo.get()` in `generatePDF`). `reportController` reads them with the rounding settings (one `Settings.get()`) and
  passes them to `generateReportPDF` as `sender`; `drawSender` in `utils/pdfGenerator.js` draws nothing when all three are
  `null`, so a report without details is unchanged. They are never in the JSON report or the CSV. The limits of the
  settings (100 characters, 6 lines of 300 characters) keep the block short, and long lines wrap.
- Title, month, customer, a table (date, project, hours, description) and the total hours. Every time is `h:mm h`
  (`3:59 h`), the same in both languages; with amounts the per-project lines use it too.
- Each row is as tall as its tallest cell: long project names and descriptions wrap inside their column. A row that
  doesn't fit starts a new page, which repeats the column titles.
- Dates are shown in the `tz` time zone.
- With `amounts=1` the table has an Amount column after the hours (no per row rate column, the layout is: date,
  project, hours, amount, description), followed by a block **Per project** (German: *Je Projekt*) with a row per
  project: hours, rate (`80,00 €/h`) and amount. The block has its own column titles, which a page break repeats like
  those of the main table. The total block has a second line, **TOTAL AMOUNT:** (*GESAMTBETRAG:*), under the total
  hours. The `€` sign is in the embedded font (a test checks the character map of a real PDF).
- The font is IBM Plex Sans (regular and semibold), the app's font. The files are in `backend/assets/fonts/` (complete
  WOFF files from `@ibm/plex-sans` 1.1.0, with their SIL Open Font License in `OFL.txt`) and are copied into the Docker
  image. They cover Central European letters (`Ł`, `ź`, `Š`), Greek and Cyrillic, which pdfkit's built-in Helvetica
  lacks. pdfkit embeds only the letters a report uses.
- The texts and formats follow `lang` (`de` or `en`); without it or with another value, the PDF is German, as it was
  before translation. See [Translation](translation.md).
- The file name follows the language too: `time-report-<customer>-<year>-<month>.pdf` or
  `abrechnung-<customer>-<year>-<month>.pdf`.
- The language is the customer's own report language when it has one, see [Report language](#report-language); `lang`
  is the fallback.
- The `Content-Disposition` header is built with the `content-disposition` package: quotes are escaped, and names
  outside Latin-1 (`Łódź`, `€`) get an additional UTF-8 file name (`filename*=UTF-8''…`).
- `404` if the customer doesn't exist or has no entries in the month.

With a rounding rule the rows, the project lines and the total of the PDF show the rounded hours. The PDF names the
rule below the customer line of the title (*Hours rounded up to quarter hours.*, in the report's language:
`report.rounding.*` messages) only when the setting `showRoundingNote` is on (the controller then passes `rounding` to
`generateReportPDF`; otherwise it passes `null`).

## Sum per day and task

With `group=task`, the finished entries that have a [task](time-entries.md#task) are summed up per **day** (in the `tz` time
zone), **project** and **task** (compared ignoring case and spaces). `groupByTask(entries, timeZone)` in `utils/tasks.js` does
it, before the rounding, and nothing is stored.

- A group becomes one row: the first entry's fields with the earliest start and an end that makes the **sum of the durations**
  (not a real time), plus `task`, `details` (the distinct descriptions in time order), `count` and `entryIds`. A group of one entry
  keeps its own end. Entries without a task and a running entry stay as they are.
- Because a row is an entry like any other, the hours, the rounding (**once per row**, see [Rounding](#rounding)), the amounts and
  the total work on it unchanged. Without a rounding rule the total is the same as without `group`; with one it can be smaller,
  because several short blocks round up once instead of each.
- The JSON report answers the rows as `entries`. In the PDF a row's description reads `Task: detail; detail`.
- The grouped CSV has the columns **Date, Customer, Project, Task, Description, Hours** (with amounts: Rate and Amount), without Start
  and End, because the summed end is not a real time; Description holds the details joined with `; `. The CSV without `group` keeps its columns.
- [Invoices](invoices.md) take the same choice as `groupByTask`.

## CSV export

The CSV has exactly the entries of the PDF (the customer's entries of one month, newest first, running ones included),
for spreadsheets. `loadReport` in `reportController.js` is shared with the PDF, so the checks and the wording of the
errors are the same: `400` for an invalid `month` or `year`, `404` for an unknown customer or a month without entries.

- **Columns** (`utils/reportRows.js`, the one place that defines them): Date, Start, End, Customer, Project,
  Description, Hours. Dates are `YYYY-MM-DD`, times `HH:mm`, both in the `tz` time zone, so an entry at 00:30 on the 1st
  shows the date of that month. A running entry has an empty End and 0 hours. Hours stay a decimal number for spreadsheets (the entry's whole
  minutes / 60), a plain number with two decimals and no unit (`1,50` in German, `1.50` in English). With `amounts=1` two number columns follow the hours: **Rate
  (EUR/h)** (*Stundensatz (EUR/h)*) and **Amount (EUR)** (*Betrag (EUR)*), formatted like the hours; there is no total
  row.
- **Cells are typed**: `reportRows` returns `{ headers, rows }` where a cell is `{ text }` or `{ number }`, so a format
  can treat numbers and texts differently (the CSV protects texts only; a later Excel export could write real numbers).
- **Language** (`lang`, `de` by default): the column titles and the format follow it. German files use `;` as delimiter
  and a decimal comma, English files use `,` and a decimal point, so the file opens correctly in a spreadsheet set to
  the same language. The column titles are translated with the ids `report.date`, `export.start`, `export.end`,
  `export.customer`, `report.project`, `report.description`, `report.hours`, and with amounts `export.rate` and `export.amount` (see
  [Translation](translation.md)). The PDF's amount texts use `report.amount`, `report.rate`, `report.projects` and
  `report.totalAmount`.
- **Format** (`utils/csv.js`, written by hand, no dependency): UTF-8 with a byte order mark (so Excel reads umlauts and
  `Ł` correctly), `\r\n` line endings, also after the last line. A field with the delimiter, a quote, a CR or an LF is
  put in quotes with inner quotes doubled.
- **Formula injection**: a text cell (descriptions, project and customer names, headers) that starts with `=`, `+`, `-`,
  `@`, a tab or a carriage return gets a `'` in front, so a spreadsheet shows it as text instead of running it as a
  formula. Number cells are never changed.
- **File name**: `time-report-<customer>-<year>-<month>.csv` or `abrechnung-<customer>-<year>-<month>.csv`
  (`reportFileName` with the extension `csv`), sent like the PDF's with the `content-disposition` package
  (`attachment`, non-ASCII names get `filename*=UTF-8''…`). `Content-Type` is `text/csv; charset=utf-8`.
- `500` answers `Failed to export CSV report`.

### Free period and one project

Besides a month, the CSV (not the PDF or the JSON report, which stay monthly and answer `400`) takes:

- **`from` and `to`** (`YYYY-MM-DD`, in the `tz` time zone, `to` included) instead of `month` and `year`: the file has exactly the entries that start from midnight of `from` until the end of `to` (`dayRange` in `utils/period.js`, the same limits as the [entry search](time-entries.md)). Both are required, and they must be real dates. `400` for a month or year together with a range, for only one of the two dates, for a date that is none (`2026-02-30`, an empty or repeated one) and for `from` after `to`. A period without entries answers `404` (*No time entries found for the specified period*).
- **`projectId`** (optional, with a month or a range): only the entries of that project. A project that does not exist, or belongs to another customer, answers `404` (*Project not found*), also when the period has entries; a value that is not a positive whole number answers `400`.
- **File name**: `time-report-<customer>-<from>_<to>.csv` (German: `abrechnung-…`), so `time-report-Muster GmbH-2026-09-21_2026-10-02.csv`. The project does not change it.
- **Billable unit**: a period over several months rounds each calendar month (in the time zone) on its own, like the reports of those months and like [invoices](invoices.md), so a partial month rounds its partial sum. `reportRows` gets `perMonth` for this and adds one adjustment row per project and month; its **Date** column names the month (`2026-09`). The monthly CSV is unchanged: one row per project, empty Date. Rates follow the [rate history](projects.md) of each entry's month, as in the reports.

With a rounding rule the **Hours** column (and the amount columns) hold the rounded hours; the start and end times stay
exact. The file has no note about the rule, because an extra line would break sorting and importing in spreadsheets: the
Reports page and the PDF can name it (setting `showRoundingNote`).

### All customers

`GET /api/reports/csv?month=M&year=YYYY&lang=de|en&tz=Europe/Berlin` (behind `requireAuth` like every `/api` route; declared before `/customer/:customerId`) downloads the entries of **all customers** that start in the month as one file, for bookkeeping. `exportAllCsv` in `reportController.js`; the columns are the customer CSV's, built by the same `reportRows`, with each row naming its own customer (`entry.customer_name`).

- Newest first, like the customer file. The month limits follow `tz`. An invalid `month` or `year` answers `400` (the same text as the customer report), a month without entries `404` (*No time entries found for the specified month*), an error `500`.
- **Language:** `lang` only (German for an unknown value). A customer's own [report language](customers.md#report-language) is ignored, because one file cannot have several languages.
- **Rounding and unit:** each customer's own rounding rule and billable unit apply, as in its own file, so the hours of a customer in this file equal its monthly CSV. A customer's rounded-up project gets its own adjustment row naming the customer; projects of different customers are never added up (`unitOf(entry)` in `reportRows`).
- **File name:** `time-report-all-customers-<year>-<month>.csv`, or `abrechnung-alle-kunden-<year>-<month>.csv` (message id `report.allCustomers` in `reportFileName`, called with no customer name).
- Not supported: `amounts`, `group=task`, a free period and a project filter (the parameters are ignored).
- The text cells have the same protection against formulas as in the customer file.

## Report list

`GET /api/reports/overview` lists every report, that is every customer and month that has time entries, for the list on the Reports page ([Reports](../ui/reports.md#all-reports)). All parameters are optional: `customerId` and `month` (`YYYY-MM`) filter, `tz` is the browser's time zone (an unknown one falls back to UTC, see [Time zone](#time-zone)), and `limit` (1–200, default 50) and `offset` (default 0) page the list like the entry search. A bad value answers `400`; a customer that does not exist gives an empty list.

```json
{
  "reports": [{ "customerId": 3, "customerName": "Muster GmbH", "year": 2026, "month": 9, "minutes": 160, "status": "sent" }],
  "total": 25,
  "months": ["2026-10", "2026-09"],
  "limit": 50,
  "offset": 0
}
```

- The reports are newest month first, by customer name within a month. A report belongs to the month its entries start in, in the user's time zone, like `monthRange`.
- `minutes` is the hours of the report as the report counts them: each entry rounded by its customer's rounding rule, else the global one, then added in whole minutes (`reportMinutes`). With a billable unit ([Billable unit](#billable-unit)) it is the sum of the projects' hours rounded up to it. It equals `totalHours` of the report of the same customer and month (a test compares them). A running entry counts 0. The "sum per day and task" option of the report is not applied here.
- `status` is the stored report status, `draft` when none is stored.
- `months` lists the months that have reports (of the filtered customer), newest first, for the month filter; the `month` filter does not narrow it.
- `total` counts the reports that match the filters, not only the page.
- The entries are loaded with one lean query (`TimeEntry.forOverview`) and grouped in `utils/reportOverview.js`, because the rounding is per entry. Paging happens after the grouping, so every page request loads and groups all entries (cheap for one freelancer's data; grouping in SQL would be the next step if it ever grows).

## Report status

Each customer's monthly report has a status: `draft`, `ready` or `sent`. It is set by hand on the Reports page and
counted on the Dashboard (*Reports sent*).

`PUT /api/reports/customer/:customerId/status` with `{ "month": 8, "year": 2026, "status": "sent" }` stores it and
answers `{ "customer_id": 1, "year": 2026, "month": 8, "status": "sent" }`. `400` for a missing or invalid month, year
or status; `404` for an unknown customer.

Stored in the table `report_status` (migration `002_report_status.sql`, see [Database](database.md)). A month without a
row is a `draft`. The status is deleted with its customer.

## Limits

- Amounts are EUR only and have to be asked for with `amounts=1`; the Reports page has a checkbox for it,
  starting from the setting *Show hourly rate and amounts in reports*. The CSV has no total row.
- The CSV covers one customer, for a month or a free period, and all or one of its projects; no Excel file yet. The PDF stays monthly.

## Code

`backend/src/routes/reports.js`, `controllers/reportController.js`, `utils/pdfGenerator.js`, `utils/reportRows.js`, `utils/amounts.js`, `utils/hours.js`, `utils/rounding.js`, `utils/csv.js`,
`models/TimeEntry.js` (`getByCustomerIdInRange`), `models/ReportStatus.js`, `utils/period.js`. Tests:
`tests/reportStatus.model.test.js`, `tests/pdfGenerator.test.js`, `tests/period.test.js`, `tests/timeEntry.model.test.js`,
`tests/pdfGenerator.real.test.js`, `tests/reportController.test.js`, `tests/csv.test.js`, `tests/reportRows.test.js`,
`tests/report.export.routes.test.js`, `tests/amounts.test.js`, `tests/rounding.test.js`.

## Report language

The PDF and the CSV of a customer come out in its **report language** (`customers.report_language`, `de` or `en`, see
[Customers API](customers.md#report-language)) when it has one, whatever `lang` says: texts, column titles, month names,
number and date formats, delimiter and the file name. A customer without one (`null`) uses `lang`, as before. The
controller resolves it once in `loadReport` (`customer.report_language ?? req.query.lang`) and passes it to both
formats, which still call `activateLocale` and translate synchronously, so two requests in different languages cannot
mix. The JSON report (`GET /customer/:customerId?month=…`) has no language and is not affected. On screen the Reports
page keeps following the app language and says which language the files will use, see [Reports page](../ui/reports.md).
