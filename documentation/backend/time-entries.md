# Time entries API

Time entries record working time for a project. An entry without `end_time` is a running timer.

## Endpoints

All paths are under `/api/time-entries`.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/active` | The running entry with `project_name`, `customer_id` and `customer_name`, or `null` |
| `GET` | `/project/:projectId` | All entries of a project, newest first |
| `GET` | `/customer/:customerId` | All entries of a customer's projects with `project_name` and `hourly_rate`, ordered by project name, then newest first; `[]` for an unknown customer (used by the Time tracking page). With a rounding rule each entry also has `billed_hours`, `billed_amount` and `billed_rule` (the rule that produced them) for the month summary and its note, see [Rounding](reports.md#rounding); the answer stays an array |
| `GET` | `/customer/:customerId/billing` | What the customer's billable unit adds to the billing figures of a month, for the month summary: query `month`, `year` and `tz` (the browser's time zone; `400` without a valid month, year or customer id, `404` for an unknown customer); answers `{ "unit": 60, "adjustments": [{ "projectId": 7, "minutes": 48, "amount": "76.00" }] }` (`unit` in minutes, 0 for none; `adjustments` as in the [Dashboard API](dashboard.md)). The entries of `/customer/:customerId` also have `billed_unit` when a unit applies |
| `GET` | `/search` | Entries of all customers matching a text, customer, project and period, with `total` and `hours` (used by the Entries page, see [Searching entries](#searching-entries)) |
| `GET` | `/tasks/:projectId` | The distinct tasks used in a project, the most recently worked on first (at most 50), for the suggestions of the Task field; `400` for an id that is not a record id |
| `GET` | `/:id` | One entry, or `404` |
| `POST` | `/` | Create an entry (start a timer, or add a finished entry) |
| `PATCH` | `/task` | Set the task of several finished entries at once (see [Setting the task of several entries](#setting-the-task-of-several-entries)) |
| `PATCH` | `/:id` | Stop a running entry, or edit a finished one |
| `POST` | `/:id/resume` | Run a finished entry on again (see [Resuming an entry](#resuming-an-entry)) |
| `DELETE` | `/:id` | Delete a finished entry |

`/active`, `/search`, `/tasks/:projectId` and `PATCH /task` are registered before `/:id`, so they are never read as an id. A test checks the order.

## Creating entries

Body: `{ projectId, startTime, endTime?, description?, task? }`. `projectId` and `startTime` are required (`400` otherwise).
Times must be valid dates (`400` otherwise). An entry added by hand (with `endTime`) needs its end after its start
(`400` otherwise). Overlapping entries are allowed.

Only one timer may run at a time. Creating an entry **without** `endTime` while another entry has no `end_time` answers
`409` with `{ "error": "A timer is already running" }`. Entries **with** `endTime` can always be added.

The controller checks this first, for a clear answer. Two start requests at the same moment (a double click) could
both pass that check, so the database enforces the rule as well: the partial unique index `one_running_timer`
(migration `003_one_running_timer.sql`) allows at most one entry without `end_time`. When it refuses an insert
(Postgres error `23505`), the controller answers the same `409`. The frontend also sends only one start or stop at a
time, see [Timer](../ui/timer.md).

## Archived work

No time is added to archived work, that is a project that is archived or whose customer is archived ([Projects API](projects.md#archiving)). Starting a timer, adding an entry by hand, resuming an entry and moving an entry to such a project answer `422` with `{ "error": "This project is archived. Restore it first" }`, and nothing changes. (`422`, not `409`, so the client can tell it from a running timer.) A running timer is checked first and answers `409`. Entries that already exist in archived work can still be edited and deleted, and they stay in the search, the reports and the dashboard figures.

## Updating entries

Body: `{ endTime, startTime?, projectId?, description? }`. `endTime` is required (`400` otherwise).

- **Stopping** a running entry: send `endTime` (and optionally `description`). Stopping never fails because of its end
  time: a running timer can't be deleted (`409`), so a refused stop would trap the user. The sent end is stored when
  it is after the start. Otherwise (the browser's clock is behind, was set back between start and stop, or the timer
  was started on another device) the server's clock is the end; if even that is not after the start (a start in the
  future), the end equals the start, a 0-hour entry. An end before the start is never stored. The comparison and the storage rely on the backend running in UTC
  (`process.env.TZ = 'UTC'` in `server.js`), and every time is stored normalised as UTC (`toISOString()`): the columns
  are `TIMESTAMP WITHOUT TIME ZONE`, and Postgres would drop a UTC offset such as `-02:00` from the text it is sent.
  This holds for stopping, editing and adding entries. Sending `startTime` or
  `projectId` for a running entry answers `409`.
- **Editing** a finished entry: every field can change. The end must be after the start (`400` otherwise).
  `projectId` can only move the entry to another project of the same customer (`400` otherwise).
- Fields left out keep their stored value. For `description`, an empty string or `null` clears it; stopping the timer
  sends no description, so it is kept.
- `404` for an unknown entry.

This is a single `UPDATE` (`backend/src/models/TimeEntry.js`, `update(id, { startTime, endTime, projectId, description })`).

## Billable

An entry is **billable** (the default) or not (`time_entries.billable`, migration `024_time_entry_billable.sql`; existing entries stay billable). Not billable is time that is tracked but not billed: internal work, goodwill, rework. The flag is `billable` in the body of `POST /` (when the entry is created or the timer started) and `PATCH /:id` (a stop or an edit): `true` or `false`, anything else answers `400` (*billable must be true or false*). Leaving it out keeps the stored value, or `true` on create. A resumed entry keeps its flag. The search takes `billable=1` or `billable=0` and counts only the matches; its `hours` stay the tracked time.

- **Billed figures:** a not billable entry has `billed_hours` and `billed_amount` of `0.00` (`utils/rounding.js`, whatever the rounding rule says), so every billed figure leaves it out: the month summary, the Dashboard's billing figures, the billable-unit adjustments and the [budget](projects.md#budget). The tracked time stays exact: the entry lists, *This week*, *This month*, the search hours and the Dashboard's *Tracked* chart.
- **Left out of customer documents:** the monthly report (screen, PDF, CSV, JSON), the list of reports, the all-customers CSV and invoices do not list a not billable entry (`billableOnly` in `utils/billable.js`, applied where each loads its entries); a month with only such entries has no report, and the CSV, PDF and `404` answer *No time entries found…*. The Reports page and the PDF therefore never show a "not billed" line.

## Task

An entry has an optional **task** (`task`, `VARCHAR(100)`, migration `018_time_entry_task.sql`): the name that entries of one
activity share, while the description stays free text for the details of one block of work. Reports and invoices can sum the
hours per day and task, see [Reports API](reports.md#sum-per-day-and-task). Old entries have no task.

- `POST /` and `PATCH /:id` take `task`. `parseTask` in `utils/tasks.js` trims it; an empty text or spaces clear it (`null`),
  a value that is not text or longer than 100 characters answers `400`. Left out on a `PATCH`, the stored task stays (so
  stopping a timer keeps it). Entries answer with `task` wherever they are listed.
- `GET /search` also finds the text `q` in the task.
- Tasks are compared ignoring case and surrounding spaces (`taskKey`); the first spelling is shown.
- Resuming an entry keeps its task, because the same entry runs on.

### Setting the task of several entries

`PATCH /api/time-entries/task` with `{ ids, task }` sets the task of old entries in one step (the bulk action of the
[Time tracking](../ui/time-tracking.md#task) and [Entries](../ui/entries.md#setting-the-task-of-several-entries) pages).

- `ids`: 1 to 1000 distinct entry ids (whole numbers from 1); `task`: required, `''` or `null` removes the task, otherwise the rules
  of [Task](#task) apply. Anything else answers `400`.
- `404` when an id is unknown, `409` when one of them is the running timer. Both check first, so nothing changes.
- Otherwise one `UPDATE … WHERE id IN (…) AND end_time IS NOT NULL` sets `task` and `updated_at`, and the answer is `{ "updated": n }`.
  Descriptions, times and projects stay as they are. Entries of different projects may be mixed. The `end_time IS NOT NULL` part
  keeps a timer that was started after the check out of the update.
- Tests: `tests/timeEntry.setTask.model.test.js` (real SQL), `tests/timeEntry.setTask.controller.test.js`.

## Resuming an entry

`POST /api/time-entries/:id/resume` (no body) reopens a finished entry: its `end_time` is cleared, so it is the running
timer again, with the start, project and description it had. It is the same entry, not a new one, so **the time
between its old end and the resume counts as work time**. It is one conditional `UPDATE`
(`TimeEntry.resume(id)`, only where `end_time IS NOT NULL`) and answers with the entry.

- `404` for an unknown entry.
- `409` (*This timer is already running*) for an entry that already runs, and `409` (*A timer is already running*)
  while another timer runs. Besides the check in the controller, the `one_running_timer` index refuses a second
  running entry, so two requests at once can't start two timers.
- `PATCH` keeps requiring an `endTime`; reopening has its own route, so that no field value can reopen an entry by accident.

## Rounding columns on entries

The entry queries that feed rounded figures (the Dashboard's `entries`, the report entries, the customer's entries) also
select the customer's own rule as `customer_rounding_minutes` and `customer_rounding_direction` (both `null`: the global
setting), because the server resolves the rounding rule per entry from them ([Rounding](reports.md#rounding)). The same two
keys are in the other answers built from those queries (`recent`, the Entries search); they carry no data that
`GET /api/customers` does not return, and nothing uses them there.

## Entries that end before they start

Before this check, stopping the timer could save an entry that ends before it starts. Such old entries count as 0 hours
in the report amounts and show negative hours (see [Reports](reports.md)). To find them, run
`kubectl -n time-tracking exec deploy/postgres -- sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT te.id, te.start_time, te.end_time, p.name FROM time_entries te JOIN projects p ON p.id = te.project_id WHERE te.end_time < te.start_time"'`.
Fix each one by editing it on the Time tracking page; the edit form requires an end after the start. Entries whose end equals
their start are not found by the query: they show 0 h and are harmless. There is no database constraint, because
existing rows would break it.

## Deleting entries

`DELETE /:id` deletes a finished entry. The running entry answers `409`: stop the timer first. `404` for an unknown
entry.

## Searching entries

The search also takes `billable` (`1` or `0`, see [Billable](#billable)); anything else answers `400` (*billable must be 1 or 0*).

`GET /api/time-entries/search` returns the entries of **all** customers (running ones included) that match every
parameter given. All parameters are optional; without any, it returns everything.

| Parameter | Meaning |
|---|---|
| `q` | Text in the description, case-insensitive substring. Trimmed, at most 200 characters (`400` otherwise); empty means no filter. Entries without a description never match. |
| `customerId`, `projectId` | Positive integers (`400` otherwise). A project that does not belong to the customer simply gives an empty result. |
| `from`, `to` | `YYYY-MM-DD` in the browser's time zone, `to` included; either may be given alone. `400` for a wrong format, a date that does not exist (`2026-02-30`), a year outside 1000 to 9998 (Postgres cannot store the day after `9999-12-31`) or `from` after `to`. |
| `tz` | The browser's IANA time zone. Unknown or missing falls back to UTC, as in the reports. |
| `sort` | `newest` (default) or `oldest`; ties are broken by the entry id, so pages never overlap. |
| `limit`, `offset` | Page size (default 50, 1 to 200) and the number of entries to skip (default 0). Whole numbers, `400` otherwise. |

Response: `{ entries, total, hours, limit, offset }`. `entries` are one page with `project_name`, `hourly_rate`,
`customer_id` and `customer_name`. `total` counts **all** matches, not only the page. `hours` is the sum of the
finished matches in decimal hours, each entry rounded to whole minutes first (half up), so it equals the minutes
the page shows (running entries count in `total` but add no hours); `0` when nothing matches.

- **Time zone rule:** an entry belongs to the day it **starts** in (`start_time`), like in the reports. `dayRange` in
  `backend/src/utils/period.js` turns the days into instants, `from <= start_time < to`, so a daylight saving switch
  is handled.
- **Literal matching:** the text is compared with `strpos(lower(description), lower($n)) > 0` instead of `LIKE`, so
  `%`, `_` and `\` in the search text mean themselves and need no escaping. User input only goes into query
  parameters, never into the SQL text. (`strpos` is standard in Postgres; pg-mem lacks both it and `LIKE ... ESCAPE`,
  so `tests/helpers/testDb.js` registers a `strpos` function.)
- **No index:** the search scans the entries. That is fine for one freelancer's data. If it gets slow, the documented
  upgrade is the `pg_trgm` extension with a GIN index on `lower(description)` (a new migration in
  `backend/migrations/`, then `./k8s/generate-init-scripts.sh`; an existing volume needs the SQL applied by hand, see
  [Deployment](deployment.md)). The query would then use `ILIKE` with an escaped pattern, which can use the index.
- **Reuse:** `parseEntryFilter` in `backend/src/utils/entryFilter.js` reads and validates `q`, `customerId`,
  `projectId`, `from`, `to`, `tz` and `sort`; `TimeEntry.search(filter, { limit, offset })` takes `limit: null` for
  all rows. A CSV export of the search result is meant to use the same parameter names.

## Errors

Database errors answer `500` with an English `{ "error": "..." }` message. The frontend shows its own German message
instead.

## Tests

- `backend/tests/timeEntry.model.test.js`: SQL against the real schema in pg-mem, including the `one_running_timer`
  index
- `backend/tests/timeEntry.controller.test.js`: status codes, the one-timer rule, editing, moving, deleting and the
  description handling
- `backend/tests/timeEntry.routes.test.js`: route order and the customer route
- `backend/tests/entryFilter.test.js`, `timeEntry.search.controller.test.js`, `timeEntry.search.routes.test.js` and
  the `TimeEntry.search` tests in `timeEntry.model.test.js`: the search parameters, the 400s, literal matching, time
  zones around midnight and daylight saving time, paging, totals and the login check
