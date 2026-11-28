# Projects API

A project belongs to a customer and has an hourly rate. Time entries are recorded per project.

## Endpoints

All paths are under `/api/projects`.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/customer/:customerId` | All projects of a customer, sorted by name |
| `GET` | `/customer/:customerId/budgets?tz=` | How much of the budget of each project of the customer is used, see [Budget](#budget) |
| `GET` | `/:id` | One project, or `404` |
| `POST` | `/` | Create a project |
| `PUT` | `/:id` | Replace name and hourly rate; a changed rate applies from a month, see [Rate history](#rate-history) |
| `GET` | `/:id/rates` | The rate history of a project, newest first, or `404` |
| `POST` | `/:id/archive`, `/:id/unarchive` | Archive a project or restore it, see [Archiving](#archiving) |
| `DELETE` | `/:id` | Delete a project |

## Fields

| Field | Type | Notes |
|---|---|---|
| `id` | integer | Generated |
| `customer_id` | integer | Required on create as `customerId` (`400` otherwise) |
| `name` | text, max. 255 | Required (`400` otherwise) |
| `hourly_rate` | decimal (10, 2) | Sent as `hourlyRate`: a number of at least 0 (`400` otherwise). Missing on create means `0.00`. Returned as a string, e.g. `"80.00"`: the rate valid **today**, see [Rate history](#rate-history) |
| `budget_hours`, `budget_amount` | decimal (10, 2) / (12, 2) | The optional [budget](#budget), sent as `budgetHours` and `budgetAmount`. `null` for none. Returned as strings, e.g. `"40.00"` |
| `archived_at` | timestamp | `null` for an active project, otherwise when it was archived, see [Archiving](#archiving) |
| `created_at`, `updated_at` | timestamp | Set by the database |

## Rate history

A rate applies from a **month**, so raising it does not change the amounts of earlier reports (#13). The history is in the table `project_rates` (`project_id`, `valid_from`, `hourly_rate`; migration `022_project_rates.sql`): `valid_from` is the first day of a month, or `1970-01-01` for the first rate of a project ("since the beginning", so every entry has a rate). Every project that existed before the migration got its rate then as that first row, so no report changed.

- `POST` writes the first row. `PUT` with an `hourlyRate` that differs from the rate valid in the month `validFrom` (`"YYYY-MM"` in the body, the current month when it is missing; anything else is a `400`) adds a row for that month or replaces the row of that month. The same rate changes nothing, so renaming a project adds no history. Earlier months keep their rate. Rows after `validFrom` stay: they have their own start month, so a rate set for an earlier month than a later row applies from its month until that row starts and does not become the current rate. `validFrom` must be after `1970-01` (the first rate of a project) and up to `2100-12`; anything else is a `400`. The rate valid today is read with the database's `CURRENT_DATE` (UTC), while the form's default month is the browser's: near a month boundary a new rate can show as the current one a few hours later than it prices entries in your time zone.
- `GET /:id/rates` answers `[{ "validFrom": "2026-12-01", "hourlyRate": "100.00" }, { "validFrom": "1970-01-01", "hourlyRate": "95.00" }]`.
- **Pricing:** an entry is priced with the rate valid in the month it **starts** in, in the user's time zone (the month of its report). `TimeEntry` loads entries through `withRates` (`utils/rates.js`), which sets `hourly_rate` on each entry; the money rule in `utils/amounts.js` is unchanged. The entry queries for reports, invoices, the Dashboard and the month summary take the time zone (`tz`). A project has one rate in each month, so every row of a report equals its hours × its rate, and the monthly [billable unit](reports.md#billable-unit) still rounds per project and month. A report has one line per project; an invoice over a period with a rate change has one line for each rate ([Invoices API](invoices.md)).
- **Sent reports:** when a `PUT` changes the rate (it differs from the one valid in the month `validFrom`) and the change reaches reports already marked *Sent*, the answer is the project plus `sentReports: [{ "year": 2026, "month": 10 }, ...]`, oldest first, so the page can say so. The months are those from `validFrom` until the next rate of the project starts, in which the project has entries (in the time zone `tz` of the body, the browser's) and the customer's report is sent (`sentReportsAffected` in `utils/rateImpact.js`). The field is only there when the list is not empty; nothing is blocked and the status stays *Sent*. To undo a change, save the old rate again from the same month.
- `projects.hourly_rate` stays as it was (the first rate) and is only a fallback; project reads answer the rate valid today (`ProjectRate.JOIN_NOW`).

## Budget

A project can have a budget for its whole life, either in **hours** (`budgetHours`) or in **euros** (`budgetAmount`), not both (migration `023_project_budget.sql`; existing projects have none). Monthly budgets are not supported.

- **Writing:** `POST /` and `PUT /:id` take `budgetHours` and `budgetAmount`: a number greater than 0 (at most 1,000,000 and two decimals), or `null` or an empty text for none. `400` for anything else (`budgetHours must be a number greater than 0 …`) and for both at once (*Set either budgetHours or budgetAmount, not both*). On `PUT`, naming either field replaces the budget as a whole, so the side that is left out is cleared; naming neither keeps the stored budget (a rename does not touch it). The checks are also in the database (`projects_budget_*_check`).
- **Used part:** `GET /customer/:customerId/budgets?tz=Europe/Berlin` answers `[{ "projectId": 7, "usedMinutes": 150, "usedAmount": "200.00" }]` for the projects of the customer that have a budget (an unknown customer or none: `[]`). It counts what the reports bill, over the whole life of the project (`utils/budgetUse.js`): each entry is rounded by its customer's rounding rule, the hours of each project in each calendar month (in the `tz` time zone) are rounded up to the customer's [billable unit](customers.md#billable-unit), and the amount uses the rate of each entry's month ([Rate history](#rate-history)). A **running entry counts 0** until it is stopped, like in the reports. The budget in hours is compared with `usedMinutes`, the budget in euros with `usedAmount`.
- **Thresholds** are in the frontend (`budget.js`): from 80 % the project is *nearly used up*, from 100 % the budget is *used up* ([UI](../ui/time-tracking.md#budget)).

## Archiving

`POST /:id/archive` takes a finished project out of daily use and `POST /:id/unarchive` brings it back; both answer the project. The entries and reports of an archived project stay, and the lists still return it with `archived_at`, so the client can hide it. A project is also treated as archived while its customer is ([Customers API](customers.md#archiving)); restoring the customer does not restore a project that was archived on its own.

`409` (*Stop the running timer before archiving*) while the running timer belongs to the project; `404` for an unknown id. No time can be added to an archived project ([Time entries](time-entries.md#archived-work)). The dashboard's project list (`GET /api/dashboard`) carries `archived_at` and `customer_archived_at`.

## Behavior

- Creating a project for a customer that doesn't exist answers `400` (`Customer not found`); the controller looks the customer up before inserting. A `customerId` that is not a whole number answers `400` the same way.
- `PUT` without `hourlyRate` keeps the stored rate.
- `DELETE` also deletes the project's time entries (`ON DELETE CASCADE`). It answers `409` while the running timer
  belongs to the project.
- `PUT` and `DELETE` for an id that doesn't exist answer `404`.
- The hourly rate is used by the monthly reports when they are asked for amounts (`amounts=1`), see [Reports](reports.md#amounts), by the month in which an entry starts ([Rate history](#rate-history)).

## Code

`backend/src/routes/projects.js`, `controllers/projectController.js`, `models/Project.js`, `models/ProjectRate.js`, `utils/rates.js`, `utils/budgetUse.js`
