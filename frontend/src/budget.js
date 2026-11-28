// The budget of a project and how much of it is used (#10). The used part comes from the server (GET /projects/customer/:id/budgets):
// billed, so with the customer's rounding and billable unit like the reports.

// From this share of the budget on, a project is nearly used up; from 1 on it is used up
export const NEARLY_USED = 0.8

// { kind, budget, used, ratio, percent, level } or null for a project without a budget. kind is 'hours' (budget and used in
// minutes) or 'amount' (in cents); level is 'ok', 'nearly' (80 % or more) or 'over' (the budget is reached or exceeded). The
// percent is rounded down, so 79.6 % never reads as 80 %. use: { usedMinutes, usedAmount } of the project, none for 0.
export function budgetStatus(project, use) {
  const hours = project.budget_hours == null ? null : Number(project.budget_hours)
  const amount = project.budget_amount == null ? null : Number(project.budget_amount)
  if (hours === null && amount === null) return null
  const kind = hours !== null ? 'hours' : 'amount'
  const budget = kind === 'hours' ? Math.round(hours * 60) : Math.round(amount * 100)
  const used = kind === 'hours' ? Number(use?.usedMinutes ?? 0) : Math.round(Number(use?.usedAmount ?? 0) * 100)
  // Whole numbers all the way, so 174 of 600 is exactly 29 % and not 28.999... (the percent of a float ratio is off by one at some values)
  const percent = Math.floor((used * 100) / budget)
  const nearly = used * 100 >= NEARLY_USED * 100 * budget
  return { kind, budget, used, ratio: used / budget, percent, level: used >= budget ? 'over' : nearly ? 'nearly' : 'ok' }
}

// The status of each project of the list that has a budget, by project id
export function budgetStatuses(projects, uses) {
  const byProject = new Map(uses.map((use) => [use.projectId, use]))
  return new Map(projects.flatMap((project) => {
    const status = budgetStatus(project, byProject.get(project.id))
    return status ? [[project.id, status]] : []
  }))
}
