// Archived customers and projects (backend: archived_at, documentation/backend/database.md). An archived record leaves the
// daily lists, but its entries, reports and invoices stay.

export const isArchived = (record) => Boolean(record?.archived_at)

// Whether time can no longer be added to a project: it is archived or its customer is. customer: the project's customer,
// or null; a dashboard project carries its customer's flag as customer_archived_at.
export const projectIsArchived = (project, customer) =>
  isArchived(project) || isArchived(customer) || Boolean(project?.customer_archived_at)

// The records (customers or projects) that are not archived
export const activeOnly = (records) => records.filter((record) => !isArchived(record))

// The customer's projects as the lists of its entries need them: while the customer is archived, every project counts as
// archived (archived_at is set), so no entry can be moved into one
export const withCustomerArchive = (projects, customer) =>
  isArchived(customer) ? projects.map((p) => (isArchived(p) ? p : { ...p, archived_at: customer.archived_at })) : projects
