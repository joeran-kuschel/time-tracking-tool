import { Trans, useLingui } from '@lingui/react/macro'
import { formatRate } from '../format'
import { rateMonthLabel } from '../rates'

// The rate history of a project, collapsed until opened (a native details element): each rate with the month it applies from, newest first; the oldest one applies before the
// month the next one starts. Nothing for a project with a single rate (its rate is shown with the project anyway).
// rates: [{ validFrom: 'YYYY-MM-DD', hourlyRate: '95.00' }], newest first, from GET /api/projects/:id/rates.
function RateHistory({ rates }) {
  const { i18n } = useLingui()
  if (!rates || rates.length < 2) return null

  return (
    <details className="text-sm text-muted">
      <summary className="inline-flex min-h-[2.75rem] cursor-pointer items-center font-medium text-ink"><Trans>Rate history</Trans></summary>
      <ul className="pb-2">
        {rates.map((rate, index) => {
          const rateText = formatRate(i18n, rate.hourlyRate)
          const isFirst = index === rates.length - 1
          // The oldest rate applies before the month the next one starts
          const month = rateMonthLabel(i18n, isFirst ? rates[index - 1].validFrom : rate.validFrom)
          return (
            <li key={rate.validFrom}>
              {isFirst ? <Trans>Before {month}: {rateText}</Trans> : <Trans>From {month}: {rateText}</Trans>}
            </li>
          )
        })}
      </ul>
    </details>
  )
}

export default RateHistory
