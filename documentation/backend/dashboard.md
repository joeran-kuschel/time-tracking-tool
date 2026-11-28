# Dashboard API

One request with everything the [Dashboard](../ui/dashboard.md) shows. The server only loads rows; the browser adds up
hours and amounts (`frontend/src/dashboard.js`).

## Endpoint

`GET /api/dashboard?from=ISO&to=ISO&month=M&year=YYYY&tz=Europe/Berlin`

| Parameter | Meaning |
|---|---|
| `from`, `to` | Entries whose start time lies in `[from, to)`. The client sends its month plus the current week, which can reach into the month before or after (`dashboardRange`). |
| `month`, `year` | The dashboard's month; the report statuses are for the month before it. |
| `tz` | The browser's time zone. It sets where last month begins and ends for the report statuses, as in the [Reports API](reports.md#time-zone). Optional; UTC without it. |

`400` when a parameter is missing, a date is invalid, `from` is not before `to`, or the month is not 1–12.

## Response

```json
{
  "entries": [{ "id": 1, "start_time": "…", "end_time": "…", "description": "…", "project_id": 7,
                "project_name": "Website", "hourly_rate": "95.00", "customer_id": 1, "customer_name": "Muster GmbH" }],
  "recent": [ "…the latest 5 finished entries, same fields, newest first…" ],
  "projects": [{ "id": 7, "name": "Website", "hourly_rate": "95.00", "customer_id": 1, "customer_name": "Muster GmbH" }],
  "lastMonthReports": { "month": 8, "year": 2026,
                        "reports": [{ "customer_id": 1, "customer_name": "Muster GmbH", "status": "ready" }] }
}
```

- `entries` includes running entries (no `end_time`), oldest first.
- With a rounding rule (see [Rounding](reports.md#rounding)) each entry of `entries` also has `billed_hours` (a string
  with two decimals) and `billed_amount` (the amount of the rounded hours, rounded to cents per entry like the report;
  `utils/rounding.js` `withBilling`), both `null` for a running entry or one that ends before it starts, and
  `billed_rule`: `{ "minutes": 15, "direction": "up" }`, the rule that produced the values (on every entry, also a
  running one; `null` for a customer without rounding, and it can differ between customers, because a customer can have its
  own rule, see [Customers API](customers.md#rounding-rule)). The Dashboard adds up the billed values for its billing figures and takes the rule for the notes under
  them from the entries, so a note always names the rule of the figures next to it. The entries themselves and `recent`
  stay exact. Without a rule none of this is there.
- **Billable unit:** with a unit ([Reports API](reports.md#billable-unit)) each entry of `entries` also has `billed_unit` (the unit of its customer in minutes, 0 for none; `withBilledUnit` in `utils/billableUnit.js`; the field is not there when no unit applies to any entry), and the answer has `adjustments`: for each project where the unit changes the dashboard's month, `{ "projectId": 7, "minutes": 48, "amount": "76.00" }` (`monthAdjustments` in `utils/unitAdjustments.js`, the report's `reportAmounts` with the customer's unit over the entries that start in the month in the time zone `tz`). The client adds them to the project's hours and amount (`summarize`), so the billing figures equal the report. `adjustments` is `[]` without a unit. A project already on the unit has none, unless its amount changes by a cent (billed minutes × rate is rounded once).
- Each entry also has `customer_rounding_minutes` and `customer_rounding_direction`, the customer's own rounding rule
  (both `null` for the global setting), see [Time entries API](time-entries.md#rounding-columns-on-entries).
- `projects` are all projects, ordered by customer name, then project name.
- `lastMonthReports.reports` has one row per customer with entries in that month, ordered by name; without a stored
  status it is `draft`. See [Reports API](reports.md#report-status).

## Code

`backend/src/routes/dashboard.js`, `controllers/dashboardController.js`, `utils/period.js`, `utils/rounding.js`,
`models/Settings.js`, `models/TimeEntry.js` (`getInRange`, `getRecent`), `models/Project.js` (`getAllWithCustomer`),
`models/ReportStatus.js` (`forMonth`). Tests: `tests/dashboardController.test.js`, `tests/period.test.js`, the model
tests.
