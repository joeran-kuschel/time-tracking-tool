import { useId } from 'react'
import { Link } from 'react-router'
import { Trans, useLingui } from '@lingui/react/macro'
import { formatAmount } from '../../format'
import Duration from '../Duration'
import RoundingNote from '../RoundingNote'
import UnitNote from '../UnitNote'
import ShareOfTotal from '../ShareOfTotal'
import { trackingPath } from '../../routes'
import { ui } from '../../ui'

// Hours of the month per customer as horizontal bars, with projects and amount. The hours are the billed ones: rounded
// when there is a rounding rule (rounding: { minutes, direction }), which a note says.
// rows: from byCustomer(); each links to the customer on the Time tracking page.
function ByCustomer({ rows, now, rounding, unit }) {
  const { i18n } = useLingui()
  const headingId = useId()
  const monthName = i18n.date(now, { month: 'long' })
  const total = rows.reduce((sum, r) => sum + r.minutes, 0)
  const most = Math.max(...rows.map((r) => r.minutes), 0)

  return (
    <section aria-labelledby={headingId} className={`${ui.card} flex flex-col gap-3`}>
      <h2 id={headingId} className="text-lg font-semibold"><Trans>By customer · {monthName}</Trans></h2>
      {rows.length > 0 && <RoundingNote rounding={rounding} />}
      {rows.length > 0 && <UnitNote unit={unit} />}
      {rows.length === 0 ? (
        <p className="text-sm text-muted"><Trans>No time recorded this month yet.</Trans></p>
      ) : (
        <ul className="flex flex-col gap-1">
          {rows.map((row) => (
            <li key={row.customerId}>
              <Link
                to={trackingPath(row.customerId)}
                className="flex min-h-[2.75rem] w-full flex-col gap-1.5 rounded-lg px-2 py-2 text-left hover:bg-paper"
              >
                <span className="flex w-full items-baseline justify-between gap-3">
                  <span className="truncate font-medium">{row.name}</span>
                  <span className="shrink-0 font-mono text-sm"><Duration minutes={row.minutes} /><ShareOfTotal minutes={row.minutes} total={total} /></span>
                </span>
                <span aria-hidden="true" className="flex h-2 w-full rounded-sm bg-line-soft">
                  <span className="rounded-sm bg-accent" style={{ width: `${(row.minutes / most) * 100}%` }} />
                </span>
                <span className="text-sm text-muted">
                  {row.projects.map((p) => p.project.name).join(', ')} · {formatAmount(i18n, row.amount)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export default ByCustomer
