import { useId, useState } from 'react'
import { msg } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import { api } from '../../api'
import { useAction } from '../../hooks/useAction'
import { useTaskSuggestions } from '../../hooks/useTaskSuggestions'
import { formatDuration, minutesBetween } from '../../format'
import { ui } from '../../ui'
import EntryForm from '../EntryForm'
import ErrorMessage from '../ErrorMessage'
import Tabs from '../Tabs'
import Timer from '../Timer'

const label = (project) => `${project.customer_name} · ${project.name}`

// Track time from the dashboard: the running timer (shared with the header via App's timer),
// or a manual entry. projects: all projects with customer_name; defaultProjectId preselects one.
// onSaved runs after a manual entry was saved, so the dashboard can reload (it reloads by itself when the timer stops).
function TrackTimeCard({ projects, defaultProjectId, timer, onSaved }) {
  const [projectId, setProjectId] = useState(defaultProjectId ?? projects[0]?.id ?? null)
  const [saved, setSaved] = useState(null)
  const [runAdd, addError] = useAction()
  const { t, i18n } = useLingui()
  const headingId = useId()
  const selectId = useId()

  const project = projects.find((p) => p.id === projectId) ?? null
  const customer = project && { id: project.customer_id, name: project.customer_name }

  // Reloaded after an entry was saved, so a new task shows up
  const [savedCount, setSavedCount] = useState(0)
  const taskSuggestions = useTaskSuggestions(projectId, savedCount)

  const start = async (description, task, billable) => {
    setSaved(null)
    const started = await timer.start(project, description, customer, task, billable)
    if (started) setSavedCount((n) => n + 1)
    return started
  }

  const stop = async () => {
    const running = timer.activeEntry
    const stopped = await timer.stop()
    if (stopped) {
      setSaved({ minutes: minutesBetween(stopped.start_time, stopped.end_time), projectName: running.project_name })
    }
    return stopped
  }

  const addEntry = async ({ projectId: entryProjectId, startTime, endTime, description, task, billable }) => {
    const created = await runAdd(
      () => api.createTimeEntry(entryProjectId, startTime, description, endTime, task, billable),
      msg`Time entry could not be saved.`
    )
    if (created) {
      setSavedCount((n) => n + 1)
      onSaved()
    }
    return created
  }

  const savedDuration = saved && formatDuration(i18n, saved.minutes)
  const savedProject = saved?.projectName

  const timerPanel = (
    <div className="flex flex-col gap-4">
      {!timer.activeEntry && (
        <div>
          <label htmlFor={selectId} className={ui.label}><Trans>Customer and project</Trans></label>
          <select
            id={selectId}
            value={projectId ?? ''}
            onChange={(e) => setProjectId(Number(e.target.value))}
            className={ui.select}
          >
            {projects.map((p) => <option key={p.id} value={p.id}>{label(p)}</option>)}
          </select>
        </div>
      )}
      {timer.activeEntry?.customer_name && (
        <p className="text-sm text-muted">{timer.activeEntry.customer_name}</p>
      )}
      <Timer project={project} activeEntry={timer.activeEntry} onStart={start} onStop={stop} busy={timer.busy} taskSuggestions={taskSuggestions} bare />
      {saved && !timer.activeEntry && (
        <p className="text-sm text-muted"><Trans>Saved {savedDuration} to {savedProject}.</Trans></p>
      )}
    </div>
  )

  const manualPanel = (
    <EntryForm
      projects={projects.map((p) => ({ id: p.id, name: label(p) }))}
      projectId={projectId}
      taskSuggestions={taskSuggestions}
      submitLabel={t`Add`}
      onSubmit={addEntry}
      error={addError}
    />
  )

  return (
    <section aria-labelledby={headingId} className={`${ui.card} flex flex-col gap-2`}>
      <h2 id={headingId} className="text-lg font-semibold"><Trans>Track time</Trans></h2>
      {projects.length === 0 ? (
        <p className="text-sm text-muted"><Trans>Add a customer and a project on the Time tracking page first.</Trans></p>
      ) : (
        <Tabs
          label={t`Track time`}
          tabs={[
            { id: 'timer', label: t`Timer`, panel: timerPanel },
            { id: 'manual', label: t`Manual entry`, panel: manualPanel },
          ]}
        />
      )}
      {/* Outside the tabs, so the error of a start, stop or Resume (from the recent entries) shows on either tab */}
      <ErrorMessage message={timer.error} />
    </section>
  )
}

export default TrackTimeCard
