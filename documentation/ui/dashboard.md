# Dashboard

The Dashboard is the start page: the app opens on it, and it is the first item in the header navigation (*Dashboard*,
*Time tracking*, *Reports*; the German name is also *Dashboard*). It shows the current month across all customers and
lets you track time without choosing a customer first.

![The Dashboard with the timer, this week and this month, billable amount, hours per day, hours by customer, billing and recent entries](images/dashboard.png)

The design comes from a mockup (kept locally in `mockups/`, not in git). The app's design system replaces the mockup's
colors and heading font; see [Design](design.md).

## Layout

- **Header:** today's date, the page heading and **Monthly reports**, which opens the Reports page.
- **Row 1:** *Track time* next to four key figures.
- **Row 2:** the hours chart next to *By customer*.
- **Row 3:** the billing table next to *Recent entries*.

Below 1024 px (`lg`) each row stacks.

## Track time

A card with two tabs, *Timer* and *Manual entry* (German: *Nachtragen*). The tabs follow the WAI-ARIA tabs pattern
(`components/Tabs.jsx`): one tab stop, the arrow keys, Home and End switch tabs. Both panels stay mounted, so a typed
description survives switching.

The *Customer and project* choice lists only active work: archived projects and projects of archived customers are left out ([Archiving](time-tracking.md#archiving)), and **Resume** on a recent entry of archived work is disabled. The figures, the chart, the billing table and the recent entries still include archived work, so the numbers of a past month do not change.

- **Timer, stopped:** a *Customer and project* select (all projects as "Customer · Project", preselected with the
  project of the newest entry), the description and **Start**.
- **Timer, running:** the customer, the project, *Running since 09:12*, the clock and **Stop**. It is the same timer as
  in the header (App's `useActiveEntry`), so stopping in one place stops both. After stopping, the card confirms
  *Saved 1:30 h to Website.*
- **Manual entry:** the existing entry form (`EntryForm`): project, date, start, end and description, then **Add**.
  The mockup's decimal hours field was not built; entries keep real start and end times.

Without any project, the card asks to add a customer and a project on the Time tracking page first.

## Key figures

| Figure | Meaning |
|---|---|
| This week | Hours from the first day of the week (Monday or Sunday, see below) to today, including days of the previous month (tracked time, always exact). The note names the first day, for example *Mon, 21 to Thu, 24 Sep*. |
| This month | Hours this month, with the number of working days (Monday to Friday) so far and the average per working day (tracked time, always exact) |
| Billable in *month* | Time × the hourly rate of each project (rate × minutes / 60, rounded to cents per entry, like the report); with a rounding rule the rounded hours (*Rounded hours × hourly rate of each project*) |
| Reports sent for *last month* | Reports with status *Sent* out of all customers with entries last month; "–" without any |

Running entries count 0 hours everywhere, as in the rest of the app.

## Billable unit

With a **smallest billable unit** ([Settings](settings.md), or the customer's own) the hours of each project in the month are rounded up to it, so the **billing figures** include that rounding and equal the [reports](reports.md#billable-unit): the **billable amount**, **By customer** and the **Billing** table (hours and amount). The server sends what the unit adds to each project of the month (`adjustments`) and the Dashboard adds it to the sums; the cards name the unit under their headings (*Monthly hours of each project rounded up to full hours.*, German: *Monatsstunden je Projekt auf volle Stunden aufgerundet.*), or *Billable unit differs by customer.* when customers differ. The **tracked time** stays exact, and so does the hours chart: a monthly rounding cannot be put on a day, so its billed view only has the rounding of single entries, and a line under it says *The monthly rounding to the billable unit is not included.* (German: *Die monatliche Rundung auf die abrechenbare Einheit ist nicht enthalten.*). Without a unit nothing changes.

## Rounded hours

With a rounding rule ([Settings](settings.md): *Round time entries*), the **billing figures** use the rounded hours of
the report, so they equal the report of the same customer and month: the **billable amount**, **By customer** and the
**Billing** table. Each of those two cards names the rule under its heading (*Hours rounded up to quarter hours.*,
German: *Stunden auf Viertelstunden aufgerundet.*), whatever the setting *Name the rounding rule in reports* says: that
setting is about the report a customer receives, these are your own screens. The **tracked time** stays exact: *This
week*, *This month* (and its average per day), the recent entries and, by default, the hours chart (which has a switch for
the billed hours, see below). That is why *This month* can show
less than the hours in *Billing*. Customers can have their own rounding rule ([Time tracking](time-tracking.md#customers)): the figures of each customer follow its rule, and when the customers of the month do not share one rule the two notes say *Rounding differs by customer.* (German: *Die Rundung unterscheidet sich je Kunde.*) instead of naming a rule, and the customer's own report names its rule. Without a rounding rule nothing here changes. (An entry that ends before it starts
keeps counting with its negative hours here, as before; the report counts it as 0, see [Time
entries](../backend/time-entries.md#entries-that-end-before-they-start).)

## Hours chart

Bars for the month, with a **Days / Weeks** switch (buttons with `aria-pressed`).

- **Days:** one bar per day, scale 0 to 8 h (higher when a day has more). Labels on the 1st, on the first day of each week and *Today*.
- **Weeks:** one bar per calendar week touching the month, counting only that month's days; scale 0
  to 40 h. Weeks start on the first day of the week (see below) and carry ISO week numbers. Labels *Week 36* plus the date range, the current week as *This week*.
- **Tracked / Billed** (German: *Erfasst* / *Abrechenbar*): with a rounding rule, a second switch next to *Days / Weeks*
  (buttons with `aria-pressed`) changes what the bars count. **Tracked** is the default and the exact time. **Billed**
  counts the rounded hours of the report for each entry (`entryMinutes`, with the rule of the entry's customer), so the
  month total equals the hours of the *Billing* table. Under the heading, the note names the rule (*Hours rounded up to
  quarter hours.*, or *Rounding differs by customer.*). A running entry counts 0 and an entry that ends before it starts
  counts its exact negative minutes, as in the billing figures. Without a rounding rule the switch is not shown. The
  choice is not remembered: the chart starts with **Tracked** on every visit, and *This week* and *This month* always
  stay tracked time. The readout (*… this month, billed*), the hidden table's caption (*Billed hours per day*) and the
  arrow-key values follow the switch; the scale grows with the largest bar in both views.
- Next to the title, a readout shows the month total. Hovering a bar shows its value there instead (*Mon, Sep 21:
  1:30 h*; future days read *upcoming*).
- **Keyboard and screen readers:** the bars are one tab stop (a group named *Bars, use the arrow keys to read the
  values*). The arrow keys, Home and End move between bars and update the readout, which is a polite live region. A
  visually hidden table (*Hours per day, September 2026*) lists every value.

## First day of the week

The setting **First day of the week** (*Erster Tag der Woche*, [Settings](settings.md)) is **Monday** or **Sunday**, Monday by
default. It moves the start of *This week*, the bars of the **Weeks** view and the day labels of the **Days** view.
Months and reports stay calendar months, and *This month* and the working days (Monday to Friday) do not change.

- **Week numbers:** ISO week numbers start on Monday. A week from Sunday gets the number of the ISO week that holds most of
  its days, which is the one of its Monday (Sunday 20 to Saturday 26 September 2026 is *Week 39*). The label stays *Week 39*
  plus the date range.
- **No reload:** a saved change shows when you open the Dashboard again, without reloading the page. The data request loads
  a range that fits both kinds of week (up to a few days more than before), so the setting never needs another request.
- **Code:** `startOfWeek(date, firstDay)`, `weekNumber`, `weekMinutes` and `weeklyMinutes` in `dashboard.js` take the first
  day as a weekday number (`1` Monday, the default, or `0` Sunday); `App` turns the setting into that number and passes it
  down as `firstDay`.

## By customer

Hours per customer this month as horizontal bars, most hours first, with the projects and the amount. Selecting a
customer opens it on the Time tracking page. The bar is decorative; screen readers read the customer's share of all
hours of the month after the hours (*70 % of total*).

## Billing

A table for the current month: customer, number of projects, hours, hourly rate(s), amount and **Preview PDF**, plus a
total row. The customer name opens the customer on the Time tracking page. **Preview PDF** opens the month's report as
a PDF in a new tab (its accessible name says so). The preview is always hours only: the Reports page's choice to show
hourly rates and amounts does not apply to it, and the amounts in the Dashboard are separate from that choice.

Below the table, a notice lists last month's reports that are not sent yet (*August: 1 of 2 reports sent.*), each with
its status (*draft*, *ready to send*) and **Open report**, which opens the Reports page with that customer and month.
The status is set on the Reports page; see [Reports](reports.md).

## Recent entries

The last five finished entries of all customers: day, description, customer · project, hours. Selecting one opens its
customer and project on the Time tracking page; **View all** opens the customer of the newest entry.

**Resume** (*Fortsetzen*), the play button beside each entry (not inside its link), runs that entry on again as the
running timer, as on the Time tracking page; the time since its end counts as work time (see
[Timer](timer.md#resuming-an-activity)). The Dashboard stays open and reloads, and the button is disabled while a
timer runs.

## Data

One request, `GET /api/dashboard` (see [Dashboard API](../backend/dashboard.md)), loads the entries of the month and
the current week, the recent entries, all projects and last month's report statuses. `dashboard.js` calculates all
sums in the browser, reusing `summarize` and `projectsOf` from `summary.js`. With a rounding rule the entries carry
`billed_hours`, `billed_amount` and `billed_rule` from the server, and `summarize` adds the billed values up for the billing
figures (an entry with only one of the two is counted exactly, so hours and amount never disagree; `trackedMinutes` in
`dashboard.js` is the exact sum for the key figures). The notes name the rule from the entries (`roundingOfEntries` in
`rounding.js`), so they always match the figures; the browser never calculates the rounding. The page loads again after a manual entry
and whenever the timer starts or stops (also from the header). The date is taken when the page opens.

## Code

- `frontend/src/pages/Dashboard.jsx`: loading, layout, page switches
- `frontend/src/components/dashboard/`: `TrackTimeCard`, `KeyFigures`, `HoursChart`, `ByCustomer`, `BillingTable`,
  `RecentEntries`; `components/RoundingNote.jsx` names the rounding rule under a card
- `frontend/src/components/Tabs.jsx`: accessible tabs
- `frontend/src/dashboard.js`: weeks, days, working days, per-customer sums
- `routes.js`: `trackingPath(customerId, projectId)` and `reportPath(customerId, year, month)` build the addresses the
  Dashboard's links go to (see [Navigation and addresses](navigation.md))

Tests (in `frontend/tests/`): `dashboard.test.js`, `pages/Dashboard.test.jsx`, `components/Tabs.test.jsx`, and the page flows in
`App.test.jsx`.

## Not built yet

- The mockup's decimal *hours so far* next to the start time of a running timer.
- Reports for the current month cannot be sent before it ends; the dashboard doesn't say so ("Reports unlock on …").
