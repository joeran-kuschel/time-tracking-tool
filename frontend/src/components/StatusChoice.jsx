import { useId } from 'react'
import { CheckIcon } from '@heroicons/react/24/solid'
import { msg } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'

// The states of a report, in the order they are offered
export const reportStatuses = [
  { value: 'draft', label: msg`Draft` },
  { value: 'ready', label: msg`Ready to send` },
  { value: 'sent', label: msg`Sent` },
]

// The status of one report as a group of radio buttons, shown as a segmented control. The chosen one has a fill and a check
// mark, so it does not rely on color alone; arrow keys move between the options (native radios).
// value: the current status; onChange(status) is called with the one chosen.
function StatusChoice({ value, onChange }) {
  const { i18n } = useLingui()
  const name = useId()

  return (
    <fieldset className="min-w-0">
      <legend className="mb-1 text-sm font-medium"><Trans>Status of this report</Trans></legend>
      <div className="flex flex-wrap rounded-lg border border-line-strong bg-surface">
        {reportStatuses.map((status) => (
          <label
            key={status.value}
            className="group relative flex min-h-[2.75rem] cursor-pointer items-center gap-1.5 px-4 text-sm font-semibold first:rounded-l-lg last:rounded-r-lg has-[:checked]:bg-accent has-[:checked]:text-on-fill has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent"
          >
            <input
              type="radio"
              name={name}
              value={status.value}
              checked={value === status.value}
              onChange={() => onChange(status.value)}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            />
            <CheckIcon aria-hidden="true" className="hidden h-4 w-4 group-has-[:checked]:block" />
            {i18n._(status.label)}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export default StatusChoice
