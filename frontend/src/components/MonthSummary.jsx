import { useId } from 'react'
import { Link } from 'react-router'
import { Trans, useLingui } from '@lingui/react/macro'
import { formatAmount } from '../format'
import { inMonth, summarize } from '../summary'
import RoundingNote from './RoundingNote'
import UnitNote from './UnitNote'
import { reportPath } from '../routes'
import Duration from './Duration'
import ShareOfTotal from './ShareOfTotal'
import { ui } from '../ui'

// The current month of a customer: time, billable amount (time × hourly rate), entries and hours per project.
// Running entries don't count yet. The link opens the customer's report. The hours are the billed ones: rounded when
// there is a rounding rule (rounding: { minutes, direction }) or a billable unit (billing: { unit, adjustments } of
// GET /api/time-entries/customer/:id/billing), which notes say; the entry list below stays exact.
function MonthSummary({ customerId, entries, projects, now = new Date(), rounding, billing = { unit: 0, adjustments: [] } }) {
  const { i18n } = useLingui()
  const headingId = useId()
  // The adjustments are those of the month they were loaded for (billing.month and billing.year, when given): in another month
  // (the page stayed open over midnight) they do not apply until the page loads them again
  const sameMonth = billing.month === undefined || (billing.month === now.getMonth() + 1 && billing.year === now.getFullYear())
  const summary = summarize(entries.filter((e) => inMonth(e, now)), projects, sameMonth ? billing.adjustments : [])
  const month = i18n.date(now, { month: 'long', year: 'numeric' })

  const figures = [
    { label: <Trans>Hours this month</Trans>, value: <Duration minutes={summary.minutes} /> },
    { label: <Trans>Billable amount</Trans>, value: formatAmount(i18n, summary.amount) },
    { label: <Trans>Entries</Trans>, value: i18n.number(summary.count) },
  ]

  return (
    <section aria-labelledby={headingId} className={`${ui.card} flex flex-col gap-5`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={headingId} className={ui.eyebrow}>{month}</h2>
        <Link to={reportPath(customerId)} className="text-sm font-medium text-accent underline underline-offset-2 hover:text-accent-dark">
          <Trans>Open report</Trans>
        </Link>
      </div>

      <RoundingNote rounding={rounding} className="-mt-2 text-sm text-muted" />
      <UnitNote unit={billing.unit} className="-mt-2 text-sm text-muted" />

      <dl className="flex flex-wrap gap-x-8 gap-y-4">
        {figures.map((figure, index) => (
          <div key={index} className="flex flex-col gap-1">
            <dt className="text-sm text-muted">{figure.label}</dt>
            <dd className={ui.figure}>{figure.value}</dd>
          </div>
        ))}
      </dl>

      {summary.projects.length > 0 ? (
        <ul className="flex flex-col gap-2.5 border-t border-line-soft pt-4 text-sm">
          {summary.projects.map(({ project, minutes }) => (
            <li key={project.id} className="flex items-center gap-3">
              <span className="w-40 shrink-0 truncate">{project.name}</span>
              <span aria-hidden="true" className="flex h-2 flex-1 rounded-sm bg-line-soft">
                <span className="rounded-sm bg-accent" style={{ width: `${(minutes / summary.minutes) * 100}%` }} />
              </span>
              <span className="w-20 shrink-0 text-right font-mono"><Duration minutes={minutes} /><ShareOfTotal minutes={minutes} total={summary.minutes} /></span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="border-t border-line-soft pt-4 text-sm text-muted"><Trans>No time recorded this month yet.</Trans></p>
      )}
    </section>
  )
}

export default MonthSummary
