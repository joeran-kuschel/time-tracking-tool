import { minutesBetween, minutesOfHours } from './format'

// Whether the entry started in the month of the given date, in local time
export function inMonth(entry, date) {
  const start = new Date(entry.start_time)
  return start.getFullYear() === date.getFullYear() && start.getMonth() === date.getMonth()
}

// Minutes and amounts of finished entries, in total and per project: the billing figures. The minutes are those of
// each entry, whole, so the entries add up exactly to the total. An amount is rate × minutes / 60, rounded to cents per
// entry like the report does (backend utils/amounts.js), so the figures equal the report; an entry that ends before it
// starts counts 0 there.
// With a rounding rule the server gives each entry billed_hours and billed_amount (the report's rule, see the backend's
// utils/rounding.js); those are counted instead of the exact hours, so the figures equal the report. Entries without
// them (no rule, or one that ends before it starts) are counted as before: exact minutes × the project's rate.
// With a billable unit the hours of each project in the month are rounded up as a whole, which no entry can carry: the server
// gives the difference per project (adjustments: [{ projectId, minutes, amount }], see the backend's utils/unitAdjustments.js)
// and it is added to the project's minutes and amount, so the figures equal the report.
// projects: [{ id, name, hourly_rate }] in display order; projects without minutes are left out.
export function summarize(entries, projects, adjustments = []) {
  const finished = entries.filter((e) => e.end_time)
  const perProject = projects
    .map((project) => {
      const own = finished.filter((e) => e.project_id === project.id)
      // Rounded only when the server gave both values, so hours and amount never disagree
      const isRounded = (e) => e.billed_hours != null && e.billed_amount != null
      const rounded = own.filter(isRounded)
      const exact = own.filter((e) => !isRounded(e))
      // The rate of an entry is the one valid in its month (the project's rate history, priced by the server); the project's
      // own rate is only the fallback for entries without one
      const rateCentsOf = (e) => Math.max(0, Math.round(Number(e.hourly_rate ?? project.hourly_rate ?? 0) * 100) || 0)
      const exactCents = exact.reduce((sum, e) => sum + Math.round((Math.max(0, minutesBetween(e.start_time, e.end_time)) * rateCentsOf(e)) / 60), 0)
      const adjustment = adjustments.find((a) => a.projectId === project.id)
      const minutes = exact.reduce((sum, e) => sum + minutesBetween(e.start_time, e.end_time), 0)
        + rounded.reduce((sum, e) => sum + minutesOfHours(e.billed_hours), 0) + (adjustment?.minutes ?? 0)
      const amount = exactCents / 100 + rounded.reduce((sum, e) => sum + Number(e.billed_amount), 0) + Number(adjustment?.amount ?? 0)
      return { project, minutes, amount }
    })
    .filter((p) => p.minutes > 0)

  return {
    minutes: perProject.reduce((sum, p) => sum + p.minutes, 0),
    amount: perProject.reduce((sum, p) => sum + p.amount, 0),
    count: finished.length,
    projects: perProject,
  }
}

// The projects of report entries ({ project_id, project_name, hourly_rate }), in the order they first appear
export function projectsOf(entries) {
  const byId = new Map()
  for (const e of entries) {
    if (!byId.has(e.project_id)) byId.set(e.project_id, { id: e.project_id, name: e.project_name, hourly_rate: e.hourly_rate })
  }
  return [...byId.values()]
}
