import { useLingui } from '@lingui/react/macro'
import { isArchived } from '../archive'

// The options of a select of customers or projects: the active ones first, then the archived ones in a group named
// Archived, so they stay reachable (old reports, invoices and entries) without crowding the daily choice.
// records: { id, name, archived_at } rows. The caller renders its own empty option before these.
function ArchivableOptions({ records }) {
  const { t } = useLingui()
  const archived = records.filter(isArchived)
  const option = (record) => <option key={record.id} value={record.id}>{record.name}</option>

  return (
    <>
      {records.filter((record) => !isArchived(record)).map(option)}
      {archived.length > 0 && <optgroup label={t`Archived`}>{archived.map(option)}</optgroup>}
    </>
  )
}

export default ArchivableOptions
