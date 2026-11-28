# Projects API

A project belongs to a customer and has an hourly rate. Time entries are recorded per project.

## Endpoints

All paths are under `/api/projects`.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/customer/:customerId` | All projects of a customer, sorted by name |
| `GET` | `/:id` | One project, or `404` |
| `POST` | `/` | Create a project |
| `PUT` | `/:id` | Replace name and hourly rate |
| `POST` | `/:id/archive`, `/:id/unarchive` | Archive a project or restore it, see [Archiving](#archiving) |
| `DELETE` | `/:id` | Delete a project |

## Fields

| Field | Type | Notes |
|---|---|---|
| `id` | integer | Generated |
| `customer_id` | integer | Required on create as `customerId` (`400` otherwise) |
| `name` | text, max. 255 | Required (`400` otherwise) |
| `hourly_rate` | decimal (10, 2) | Sent as `hourlyRate`: a number of at least 0 (`400` otherwise). Missing on create means `0.00`. Returned as a string, e.g. `"80.00"` |
| `archived_at` | timestamp | `null` for an active project, otherwise when it was archived, see [Archiving](#archiving) |
| `created_at`, `updated_at` | timestamp | Set by the database |

## Archiving

`POST /:id/archive` takes a finished project out of daily use and `POST /:id/unarchive` brings it back; both answer the project. The entries and reports of an archived project stay, and the lists still return it with `archived_at`, so the client can hide it. A project is also treated as archived while its customer is ([Customers API](customers.md#archiving)); restoring the customer does not restore a project that was archived on its own.

`409` (*Stop the running timer before archiving*) while the running timer belongs to the project; `404` for an unknown id. No time can be added to an archived project ([Time entries](time-entries.md#archived-work)). The dashboard's project list (`GET /api/dashboard`) carries `archived_at` and `customer_archived_at`.

## Behavior

- Creating a project for a customer that doesn't exist answers `400` (`Customer not found`); the controller looks the customer up before inserting. A `customerId` that is not a whole number answers `400` the same way.
- `PUT` without `hourlyRate` keeps the stored rate.
- `DELETE` also deletes the project's time entries (`ON DELETE CASCADE`). It answers `409` while the running timer
  belongs to the project.
- `PUT` and `DELETE` for an id that doesn't exist answer `404`.
- The hourly rate is used by the monthly reports when they are asked for amounts (`amounts=1`), see [Reports](reports.md#amounts).

## Code

`backend/src/routes/projects.js`, `controllers/projectController.js`, `models/Project.js`
