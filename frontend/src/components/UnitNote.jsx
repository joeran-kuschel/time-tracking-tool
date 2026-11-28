import { useLingui } from '@lingui/react/macro'
import { billableUnitNoteOf } from '../rounding'

// The sentence that names the billable unit under a card with billing figures, e.g. "Monthly hours of each project rounded up
// to full hours.", so the figures there are not mistaken for the tracked time. unit: the minutes, { mixed: true } when
// customers differ, or 0/null for none (nothing is shown then).
function UnitNote({ unit, className = 'text-sm text-muted' }) {
  const { i18n } = useLingui()
  const note = billableUnitNoteOf(unit)
  return note ? <p className={className}>{i18n._(note)}</p> : null
}

export default UnitNote
