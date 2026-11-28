# Database

PostgreSQL 15 stores all data. By default it runs in the local Kubernetes cluster; a remote database can be used
instead.

## Schema

Defined in `backend/migrations/001_init_schema.sql`, `002_report_status.sql`, `003_one_running_timer.sql`, `004_auth.sql`, `005_settings.sql`, `006_settings_show_amounts.sql`, `007_settings_rounding.sql`, `008_settings_rounding_steps.sql`, `009_customer_rounding.sql`, `010_settings_default_hourly_rate.sql`, `011_customer_report_language.sql`, `012_settings_week_start.sql`, `013_settings_sender_details.sql`, `014_sender_logo.sql`, `015_settings_invoicing.sql`, `016_invoice_details.sql`, `017_invoices.sql` and `018_time_entry_task.sql`:

| Table | Columns | Relations |
|---|---|---|
| `customers` | `id`, `name`, `email`, `rounding_minutes`, `rounding_direction` (both empty: the global rounding setting; see [Customers API](customers.md#rounding-rule)), `billable_unit_minutes` (`NULL`: the global setting, else 0, 30 or 60; see [Customers API](customers.md#billable-unit)), `address` (varchar(300)) and `tax_id` (varchar(30)) for invoices (`NULL` = not set), `archived_at` (`NULL` = active, see [Customers API](customers.md#archiving)), `report_language` (`de`, `en` or empty: the language of the app; see [Customers API](customers.md#report-language)), `created_at`, `updated_at` | |
| `project_rates` | `project_id`, `valid_from` (a date: the first day of a month, or `1970-01-01` for the first rate), `hourly_rate` (decimal 10,2 ≥ 0), `created_at`; the rate history of a project, see [Projects API](projects.md#rate-history) | `project_id` → `projects`, `ON DELETE CASCADE`; primary key `(project_id, valid_from)` |
| `projects` | `id`, `customer_id`, `name`, `hourly_rate` (decimal 10,2, default 0; the first rate, the rates valid later are in `project_rates`), `budget_hours` (decimal 10,2, > 0) and `budget_amount` (decimal 12,2, > 0), both `NULL` for no budget and at most one set (see [Projects API](projects.md#budget)), `archived_at` (`NULL` = active, see [Projects API](projects.md#archiving)), `created_at`, `updated_at` | `customer_id` → `customers`, `ON DELETE CASCADE` |
| `time_entries` | `id`, `project_id`, `start_time`, `end_time` (null while running), `description`, `task` (optional, up to 100 characters), `billable` (boolean, default true: `false` is time that is tracked but not billed, see [Time entries API](time-entries.md#billable)), `created_at`, `updated_at` | `project_id` → `projects`, `ON DELETE CASCADE` |
| `report_status` | `customer_id`, `year`, `month` (1–12), `status` (`draft`, `ready` or `sent`), `updated_at`; primary key `(customer_id, year, month)` | `customer_id` → `customers`, `ON DELETE CASCADE` |
| `users` | `id`, `email` (unique, lower case), `password_hash`, `created_at` | |
| `sessions` | `token_hash` (SHA-256 of the cookie's token, primary key), `user_id`, `created_at`, `expires_at` (idle expiry) | `user_id` → `users`, `ON DELETE CASCADE` |
| `settings` | `id` (always 1), `updated_at`; one column per option: `show_amounts` (boolean, default false), `rounding_minutes` (0, 5, 10, 15, 30 or 60, default 0), `rounding_direction` (`up` or `nearest`, default `up`), `billable_unit_minutes` (0, 30 or 60, default 0: the smallest billable unit of a project's monthly hours, see [Reports](reports.md#billable-unit)), `show_rounding_note` (boolean, default false), `default_hourly_rate` (decimal(10,2) ≥ 0, `NULL` = no default), `week_start` (`monday` or `sunday`, default `monday`), `sender_name` (varchar(100)), `sender_address` (varchar(300)) and `sender_email` (varchar(254)), all `NULL` = not set, `sender_tax_id` (varchar(30), `NULL` = not set), `vat_mode` (`regular` or `small_business`, default `regular`), `vat_rate` (0, 7 or 19, default 19), `invoice_number_pattern` (varchar(40), default `{YYYY}-{NNNN}`) and `sender_bank_details` (varchar(300), `NULL` = not set) | |
| `invoice_counters` | `scope_year` (primary key: the year of a pattern with a year, or 0), `next_number` (1 to 99999999), `updated_at`; a year without a row is at 1 ([Settings API](settings.md#invoice-numbers)) | |
| `invoices` | `id`, `number` (unique), `customer_id`, `invoice_date`, `period_from`, `period_to`, `language`, a copy of the customer and of the sender, `vat_mode`, `vat_rate`, `net_cents`, `vat_cents`, `gross_cents`, `pdf` (`BYTEA`), `created_at` ([Invoices API](invoices.md)) | `customer_id` → `customers`, `ON DELETE SET NULL` |
| `invoice_lines` | `id`, `invoice_id`, `position`, `description`, `minutes`, `rate_cents`, `amount_cents` | `invoice_id` → `invoices`, `ON DELETE CASCADE` |

Indexes: `projects(customer_id)`, `time_entries(project_id)`, `time_entries(project_id, task)`, `time_entries(start_time)`, and the partial unique index
`one_running_timer`, which allows only one time entry without `end_time` (one running timer, see
[Time entries API](time-entries.md#creating-entries)), and `sessions(user_id)`. How `users` and `sessions` are used:
[Authentication](authentication.md).

Times are stored as UTC in `TIMESTAMP` columns (without time zone). The backend runs in UTC so that `pg` reads them
back correctly.

## Migrations

- In the cluster, Postgres runs the files from the `postgres-init-scripts` ConfigMap on its **first** start with an
  empty volume. `k8s/generate-init-scripts.sh` generates that ConfigMap (`k8s/postgres-init-scripts.yaml`) from
  `backend/migrations/`. Run it after every change to a migration; a test fails if the two differ.
- An existing volume doesn't run new migrations; apply them by hand. The migrations use `IF NOT EXISTS`, so running
  one twice does no harm. For the in-cluster database, back up first (`k8s/backup-db.sh`), then:
  `kubectl -n time-tracking exec -i deploy/postgres -- psql -U <user> -d <database> < backend/migrations/002_report_status.sql`
  (user and database from the Secret `postgres-secret`).
- `003_one_running_timer.sql` fails on a database that already has more than one running entry. Check first, and stop
  or delete the extra entries before applying it:
  `kubectl -n time-tracking exec deploy/postgres -- sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT id, project_id, start_time FROM time_entries WHERE end_time IS NULL"'`
- The network policy (`k8s/network-policy-postgres.yaml`) doesn't affect `kubectl exec`, so the commands above work; a
  pod started with `kubectl run` can't reach the database ([Deployment](deployment.md#network-policy)).
- Docker Compose mounts `backend/migrations/` directly as init scripts.

## Connection

| Setting | Where | Meaning |
|---|---|---|
| `DATABASE_URL` | Secret `time-tracking-db` in `k8s/configmap.yaml` | Connection string |
| `DB_SSL` | ConfigMap `time-tracking-config` | `"true"` turns SSL on (for remote databases), `"false"` for the in-cluster Postgres |

SSL is decided by `DB_SSL` alone, not by `NODE_ENV` (`backend/src/config/ssl.js`).

## Using a remote database

1. Set `DATABASE_URL` in the `time-tracking-db` Secret and `DB_SSL: "true"` in the ConfigMap.
2. Apply the schema to the remote database by hand (`backend/migrations/*.sql`).
3. Apply the manifests and restart the backend.

The backend's `wait-for-db` init container (`k8s/backend.yaml`) waits for the database in `DATABASE_URL`, read from
the same Secret as the backend: `pg_isready -d "$DATABASE_URL"`. So it waits for the in-cluster Postgres and for a
remote database alike. `pg_isready` only checks that the server accepts connections, so it needs no login and `DB_SSL`
does not matter. It prints only host and port, never the password; the URL itself is not echoed. The URL is an argument of `pg_isready`, so it is visible in the process list inside
the pod, where the backend already holds it in its environment.

## Data safety

The in-cluster volume lives inside the Docker Desktop cluster. A Docker Desktop update, a cluster reset or
`kubectl delete namespace time-tracking` deletes it. Hourly backups protect against that: see
[Database backups](database-backups.md).

## Tests

Database tests run against the real schema in pg-mem, an in-memory Postgres (`backend/tests/helpers/testDb.js`).
pg-mem ignores details it can't model, like the `DECIMAL(10, 2)` precision.
