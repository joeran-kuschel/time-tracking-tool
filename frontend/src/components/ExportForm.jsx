import { Trans, useLingui } from '@lingui/react/macro'
import RecordForm from './RecordForm'

// A day as YYYY-MM-DD in the browser's time zone (what a date input holds and the API takes)
const dayOf = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

// The form of the CSV export for a free period: two dates, the first day of this month until today to start with.
// scope names what is exported (a customer or a project); onSubmit({ from, to }) resolves truthy on success.
function ExportForm({ scope, onSubmit, onCancel, error, now = new Date() }) {
  const { t } = useLingui()
  const fields = [
    { name: 'from', label: t`From`, type: 'date', required: true },
    { name: 'to', label: t`To (included)`, type: 'date', required: true },
  ]
  const validate = ({ from, to }) => (from > to ? { field: 'to', message: t`The first day must not be after the last day.` } : null)

  return (
    <>
      <p className="mb-3 text-sm text-muted"><Trans>Entries for {scope}, starting on these days.</Trans></p>
      <RecordForm fields={fields} initialValues={{ from: dayOf(new Date(now.getFullYear(), now.getMonth(), 1)), to: dayOf(now) }}
        validate={validate} submitLabel={t`Download CSV`} onSubmit={onSubmit} onCancel={onCancel} error={error} />
    </>
  )
}

export default ExportForm
