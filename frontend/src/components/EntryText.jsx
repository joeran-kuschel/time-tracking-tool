import { Trans } from '@lingui/react/macro'

// The text of an entry in a list: its task in bold, then its description, and the words "Not billable" for time that is
// tracked but not billed (never by color or icon alone). empty: what shows when it has neither task nor description.
function EntryText({ entry, empty }) {
  const notBillable = entry.billable === false
  if (!entry.task && !entry.description && !notBillable) return empty
  return (
    <>
      {entry.task && <span className="font-semibold">{entry.task}</span>}
      {entry.task && entry.description && <span className="text-muted"> · </span>}
      {entry.description}
      {notBillable && (
        <>
          {(entry.task || entry.description) && ' '}
          <span className="whitespace-nowrap rounded border border-line-strong px-1.5 py-0.5 text-xs text-muted"><Trans>Not billable</Trans></span>
        </>
      )}
    </>
  )
}

export default EntryText
