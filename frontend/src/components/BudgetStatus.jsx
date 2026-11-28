import { Trans, useLingui } from '@lingui/react/macro'
import { formatAmount, formatDuration } from '../format'

// The budget of the selected project: how much is used, and in words when it is nearly or fully used (never by color alone).
// The warning is in a polite live region that is always there, so a change is announced. status: see budget.js
function BudgetStatus({ status }) {
  const { i18n } = useLingui()
  const show = (value) => (status.kind === 'hours' ? formatDuration(i18n, value) : formatAmount(i18n, value / 100))
  const used = show(status.used)
  const total = show(status.budget)
  const { percent, level } = status
  const excess = show(Math.max(0, status.used - status.budget))
  const color = level === 'ok' ? 'text-muted' : 'font-semibold text-danger'

  return (
    <div className="flex flex-col gap-1 text-sm">
      <p><Trans>Budget: {used} of {total} used ({percent} %)</Trans></p>
      <p role="status" className={color}>
        {level === 'nearly' && <Trans>Nearly used up: {percent} % of the budget is used.</Trans>}
        {level === 'over' && (status.used === status.budget
          ? <Trans>The budget is fully used.</Trans>
          : <Trans>The budget is exceeded by {excess}.</Trans>)}
      </p>
    </div>
  )
}

export default BudgetStatus
