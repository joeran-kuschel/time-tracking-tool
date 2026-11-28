# Reports

The **Reports** page (German: **Berichte**) lists all your reports with their status, and opens the report of a customer and a month to read it and download it as a PDF or a CSV file.

## All reports

![The list of all reports with the customer and month filters, the hours and the status of each report](images/reports-list.png)

`/reports` shows the list of all reports: one row per customer and month that has time entries, newest month first, with the **Customer**, the **Month**, the **Hours** and the **Status** (*Draft*, *Ready to send*, *Sent*; as text, never by color alone). A month without entries has no row, and a report whose status was never set is a *Draft*. The Dashboard's **Monthly reports** button opens it.

- The **Hours** are the figure of the report itself: each entry rounded by the customer's rounding rule or the global one, so with a rule they are the billed hours, without one the exact time ([Reports API](../backend/reports.md#report-list)).
- **Filters:** **Customer** (*All customers* or one) and **Month** (*All months* or one of the months that have reports). The list updates when one changes. They are in the address (`/reports?customer=3&month=2026-09`), so a reload, a bookmark or the browser's Back button keeps them; changing one replaces the history entry ([Navigation](navigation.md)). **Reset filters** appears while one is set. A customer in the address that does not exist shows *This customer does not exist (any more).*, a month that is none is *Page not found*.
- **Open report** (its link also names the report for screen readers: *Open report: Muster GmbH, September 2026*) opens that customer and month, see below. The status is changed there, not in the list.
- **Download CSV of all customers** (German: *CSV aller Kunden herunterladen*) appears next to the filters once a **Month** is chosen and no customer is: it downloads the entries of all customers of that month as one CSV file, in the language of the app ([Reports API](../backend/reports.md#all-customers)). A failed download shows *CSV could not be downloaded.* (`role="alert"`), a month without entries adds *There are no entries in this month.*; while it runs the button is marked disabled (`aria-disabled`) and ignores clicks.
- **Paging:** 50 reports at a time. The status line, a polite live region, says *25 reports*, *Showing 50 of 120 reports* or *No reports match.*; **Show more** loads the next page and moves focus to the list when it was the last. A failed load shows the error (*Reports could not be loaded.*) with **Try again**; a failed *Show more* keeps the list.
- On a narrow screen every row is a card with its column names in front.

## A report

![The Reports page with the customer and month filters, the download buttons and the report of one month](images/reports.png)

## Using it

1. **Open report** in the list, or the Dashboard, or the Time tracking page, opens the report of a customer and a month (`/reports/3/2026-09`; without a month, the current one). **Back to all reports** at the top returns to the list. If the address names a customer that does not exist, the customer select shows *Select a customer* and choosing one opens its report.
2. Change the month with the arrow buttons (*Previous month*, *Next month*); they cross the turn of the year. Each
   change loads the report again. The month name follows the language.
3. **Show hourly rate and amounts** (German: **Stundensatz und Beträge anzeigen**) is a checkbox in the filter row,
   shown with every report, also for a month without entries.
   - It starts from the setting **Show hourly rate and amounts in reports** ([Settings](settings.md)), which is **off by
     default**: the report then lists hours only. Ticking it loads the report again with the amounts (a brief
     *Loading...*; the checkbox stays in place and keeps focus) and adds them to the downloads below.
   - A change of the checkbox counts for this visit of the page only, for every customer and month you open meanwhile:
     it does not change the setting and is not remembered. It is a way of looking at the report, not part of it, so the
     report status is not affected.
   - The report loads as soon as the settings are known (`App` loads them once, so this is normally at once). If they
     could not be loaded, the page shows the error with **Try again**, falls back to no amounts and follows the setting
     as soon as a retry succeeds, as long as the checkbox was not touched. The button stays in place while it loads
     (`hooks/useRetry.js`, also used by the Settings page), so keyboard focus is kept and the report on screen is not
     loaded again if the retry fails.
   - The choice the browser used to remember (`localStorage`, key `reportAmounts`) has no effect any more and is removed
     when the page opens.
   - What the screen shows: see [The report](#the-report).
4. **Sum hours per day and task** (German: **Stunden je Tag und Aufgabe summieren**) is a second checkbox, **off** at every visit. Ticked, the report loads again with `group=task` ([Reports API](../backend/reports.md#sum-per-day-and-task)): the entries of one day, project and [task](time-tracking.md#task) become one row with the summed hours, and the Description column shows the task in bold followed by the details of the blocks (*Fix login · Review; Call*). Entries without a task keep their rows. The total is the same, except for rounding, which applies once per row. The PDF and CSV downloads follow the checkbox; the grouped CSV has a Task column and no Start and End. The detailed list shows no task, like the PDF and CSV.
5. **Download PDF** downloads the same report as a PDF, in the customer's report language, or in the language the UI
   currently uses if the customer has none (see below), with or without amounts, as the checkbox says. It is only shown when the month has entries.
   - The PDF is loaded in the background first: if that fails, the page stays and shows *PDF could not be downloaded.*
     (`role="alert"`) instead of replacing the app with the server's error.
   - The file keeps the name the backend gives it (`Content-Disposition`), e.g. `abrechnung-Muster GmbH-2026-9.pdf`.
     See [Reports API](../backend/reports.md).
   - **Sender block:** with your details stored in [Settings](settings.md) (**Your details**), the PDF starts with them at the
     top right: the name in bold, the lines of the address and the email. A logo is printed at the top left, with the
     text to its right. Without any detail the PDF is as it was. The
     CSV and the screen do not change. Long values wrap inside the page; the details never take a second page.
6. **Download CSV** (German: **CSV herunterladen**), next to it, downloads the same entries as a CSV file for
   spreadsheets: date, start, end, customer, project, description and hours per entry, plus the hourly rate and the
   amount when the checkbox is ticked.
   - The file follows the report language (below): German uses `;` between the columns and a decimal comma (`1,50`), English uses `,`
     and a decimal point (`1.50`), so it opens correctly in Excel set to that language.
   - If a download fails, the page shows *CSV could not be downloaded.* (`role="alert"`). While a download runs, both
     buttons are marked disabled (`aria-disabled`) and ignore clicks, so only one download runs at a time.
     Details: [Reports API](../backend/reports.md#csv-export).
7. **Status of this report** (*Draft*, *Ready to send*, *Sent*; German: *Status dieses Berichts*: *Entwurf*, *Bereit zum
   Versand*, *Verschickt*) records where the report of this customer and month stands. It is a group of three radio
   buttons (`components/StatusChoice.jsx`) in the header of the report card, not among the filters; the chosen one has a
   fill and a check mark, and the arrow keys move between them. Changing it saves right away and a polite message says
   *Status saved: Sent.*; if saving fails, the old status stays chosen and an error shows. Downloading the PDF or CSV
   never changes it. Only shown when the month has entries. The Dashboard counts the sent reports of the
   previous month and lists the others. See [Reports API](../backend/reports.md#report-status).

The customer and the month are in the address (`/reports/3/2026-09`, see [Navigation and addresses](navigation.md)):
choosing a customer adds a history entry, the month arrows replace it, and a reload or a bookmark opens the same report.
Without a month in the address, the current one opens. An address with a customer that does not exist shows *This
customer does not exist (any more).* with a link back, and a month that is none (`/reports/3/foo`) is *Page not found*.
The month arrows are marked disabled (`aria-disabled`) while the address names a customer that does not exist.

**Open report** (a link) in the month summary on the Time tracking page opens this page with that customer. On the
Dashboard, **Monthly reports** opens it without a customer, and **Open report** in the billing notice opens it with the
customer and last month.

Months follow the browser's time zone: the page sends it with the request, so an entry started at 00:30 on the 1st
belongs to that month, as on the Dashboard and the Time tracking page. See [Reports API](../backend/reports.md#time-zone).

While a report loads, the previous one is hidden and the page says *Loading...*, so an old report never shows under a
new customer or month.

## The report

- The heading reads *Report Muster GmbH – September 2026* (German: *Abrechnung Muster GmbH – September 2026*).
- *No entries for this period* when the month is empty.

**Option off (default):**

- Two figures: **Total hours** and **Projects** (project name and hours).
- A table with date, project, description and hours per entry, and a **Total** row for the hours. No amounts anywhere.

**Option on:**

- Three figures: **Total hours**, **Amount (net)** and **Projects**, where each project line reads
  `Website · 12,00 h · 80,00 €/h · 960,00 €`.
- The table has an **Amount** column, and the **Total** row shows the total amount.

The time is the same in both modes and equals what the PDF prints, as `h:mm h` (`3:59 h`): each entry counts whole
minutes, a running entry counts as `0:00 h`, and the totals add up those minutes, so the rows add up exactly. All money comes from the backend
(`amounts=1`, see [Reports API](../backend/reports.md#amounts)); the page never multiplies hours by rates, so the screen,
the PDF and the CSV show the same numbers. Amounts are in euros. `summary.js` (rate × whole minutes / 60, rounded to cents per
entry, like the server) is used by the Dashboard and the month summary, so their amounts equal the report, but no longer by this page.

Project lines count an entry that ends before it starts as 0 hours, like the server does for amounts, so they can add up
to more than the total, which keeps such an old entry's negative hours (how to find and fix them: [Time entries](../backend/time-entries.md#entries-that-end-before-they-start)). The Dashboard's **Preview PDF** stays hours only.

## Rounded hours

When the setting **Round time entries** ([Settings](settings.md)) is on, the report shows the **rounded hours** of each
entry (*1,25 h* for 65 minutes at a quarter hour, rounded up), in the rows, the project lines and the total. The amounts,
the PDF and the CSV use the same rounded hours. A sentence under the heading names the rule, e.g. *Hours rounded up to
quarter hours.* (German: *Stunden auf Viertelstunden aufgerundet.*), **only when the setting _Name the rounding rule in
reports_ is on** (off by default); the PDF carries the same sentence then. The rule: [Reports
API](../backend/reports.md#rounding). With **No rounding** (the default) the report and its numbers are as before.
The Reports page does not calculate the rounding: the server sends `billed_hours` for each entry and the rule.

## Billable unit

With **Smallest billable unit** set in [Settings](settings.md) (**Half hour** or **1 hour**), the hours of each project in the month are added up and rounded up to the unit, after the rounding of single entries ([Reports API](../backend/reports.md#billable-unit)):

- A sentence under the heading names it (*Monthly hours of each project rounded up to full hours.*, German: *Monatsstunden je Projekt auf volle Stunden aufgerundet.*), always, whatever the setting *Name the rounding rule in reports* says.
- The **Projects** card and the total show the billed hours; with amounts, a project's amount is its billed hours × its rate.
- The table has a line *Rounding up to 1 hour* (German: *Aufrundung auf 1 Stunde*) with the added hours (and amount, e.g. `+0:48 h`) for each project that was rounded up, after the entries, so the rows, the adjustments and the total add up. A project without hours has none.
- The PDF and the CSV show the same lines. The page does not calculate the rounding: the server sends `billableUnit` and, for each project, `hours` and `adjustmentHours`.

With **No minimum** (the default) the report is as before.

## Formats

### Language of the downloads

The customer's **Report language** ([Time tracking](time-tracking.md#customers)) decides the language of the PDF and the
CSV. A line under the download buttons says which one a download will use, so the result is no surprise: *The PDF and CSV
are in English (the report language of this customer).* (German: *PDF und CSV sind auf Englisch (Berichtssprache dieses
Kunden).*), or, for a customer that follows the app, *The PDF and CSV are in the language of the app (German).* Both
buttons are described by it (`aria-describedby`), and it follows a language switch. It is only shown when the month has
entries, like the buttons. The page itself, the report on screen and the request still follow the app language; the
server applies the report language ([Reports API](../backend/reports.md#report-language)).

Dates, hours and amounts follow the language: `2.3.2026`, `1:30 h` and `142,50 €` in German, `3/2/2026`, `1:30 h`
and `€142.50` in English.

## Code

`frontend/src/pages/Reports.jsx` (gets `settings` from `App`; `groupByTask` is the second checkbox and goes to `getMonthlyReport`, `downloadPDF` and `downloadCSV`; `amountsChoice` is `null` until the checkbox is touched, so
it follows the setting), `reportOptions.js` (`forgetStoredShowAmounts()` removes the old stored choice), `api.js` (`getMonthlyReport`, `downloadPDF`,
`downloadCSV`, each with an `amounts` argument that adds `&amounts=1` only when true), `rounding.js` (the sentence that names the rule), `format.js`. Tests (in
`frontend/tests/`): `pages/Reports.test.jsx`, `api.test.js`, `reportOptions.test.js`, `rounding.test.js`.
