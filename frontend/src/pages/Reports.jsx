import { useEffect, useId, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { ArrowDownTrayIcon, ChevronLeftIcon, ChevronRightIcon } from '@heroicons/react/24/outline'
import { msg } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import { api } from '../api'
import { useAction } from '../hooks/useAction'
import { useRetry } from '../hooks/useRetry'
import ArchivableOptions from '../components/ArchivableOptions'
import ErrorMessage from '../components/ErrorMessage'
import MissingRecord from '../components/MissingRecord'
import StatusChoice, { reportStatuses } from '../components/StatusChoice'
import { entryMinutes, formatAmount, formatRate } from '../format'
import Duration from '../components/Duration'
import EntryText from '../components/EntryText'
import { forgetStoredShowAmounts } from '../reportOptions'
import { idFromParam, periodFromParam, reportListPath, reportPath } from '../routes'
import { billableUnitAdjustment, billableUnitNote, roundingNote } from '../rounding'
import { languageName } from '../reportLanguage'
import NotFound from './NotFound'
import ReportList from './ReportList'
import { ui } from '../ui'

const cell = 'px-3 py-3 border-b border-line-soft'
const headCell = 'px-3 py-2.5 border-b border-ink text-sm font-medium text-muted'
const footCell = 'px-3 py-3.5 border-t border-ink font-semibold'

// The entry as the description cell shows it. The detailed list shows no task, like the PDF and CSV; the summed one shows the
// task, with the details of the blocks of a group (a running entry has one detail at most)
const rowEntry = (entry, grouped) => {
  if (!grouped) return { ...entry, task: null }
  return entry.details ? { ...entry, description: entry.details.join('; ') } : entry
}

// Minutes per project, in the order the projects first appear: [{ id, name, minutes }]. The minutes of an entry are
// the report's (entryMinutes), whole, so rows add up exactly.
function projectHours(entries) {
  const byId = new Map()
  for (const entry of entries) {
    const project = byId.get(entry.project_id) ?? { id: entry.project_id, name: entry.project_name, minutes: 0 }
    // like the server's project lines (utils/amounts.js), an entry that ends before it starts counts as 0 here
    project.minutes += Math.max(0, entryMinutes(entry))
    byId.set(entry.project_id, project)
  }
  return [...byId.values()]
}

// The whole minutes of a project line's hours ("3.50" is 210); the server's hours are decimal strings
const minutesOfHours = (hours) => Math.round(Number(hours) * 60)

// The figures of a report that depend on the billable unit: the unit (minutes, 0 for none), the project lines with their billed
// and adjustment minutes, the ones that were rounded up, and the total minutes (the billed projects with a unit, else the entries)
function billedFigures(report) {
  const unit = report?.billableUnit ?? 0
  const billedProjects = unit > 0 ? report.projects.map((p) => ({ ...p, minutes: minutesOfHours(p.hours), adjustmentMinutes: minutesOfHours(p.adjustmentHours) })) : []
  const totalMinutes = !report ? 0 : unit > 0
    ? billedProjects.reduce((sum, p) => sum + p.minutes, 0)
    : report.entries.reduce((sum, entry) => sum + entryMinutes(entry), 0)
  return { unit, billedProjects, adjusted: billedProjects.filter((p) => p.adjustmentMinutes > 0), totalMinutes }
}

const currentPeriod = () => {
  const today = new Date()
  return { year: today.getFullYear(), month: today.getMonth() + 1 }
}

// A customer's month (see Reports below): the report loads as soon as customer or month change. Both are in the address
// (/reports/:customerId/:yearMonth, e.g. /reports/3/2026-09); without a month, the current one opens.
// settings is useSettings() of App: its showAmounts is where the amounts checkbox starts. A change of the checkbox
// counts for this visit of the page only; it never changes the setting.
function ReportView({ customers, settings }) {
  const params = useParams()
  const navigate = useNavigate()
  const requestedCustomerId = idFromParam(params.customerId)
  const period = params.yearMonth ? periodFromParam(params.yearMonth) : currentPeriod()
  // Only a customer that exists is reported; the address of one that doesn't gets a message below
  const customerId = customers.some((c) => c.id === requestedCustomerId) ? requestedCustomerId : null
  const customerMissing = Boolean(params.customerId) && !customerId
  const [report, setReport] = useState(null)
  // null until the checkbox is touched: it follows the setting, which is off while the settings are not loaded
  const [amountsChoice, setAmountsChoice] = useState(null)
  const showAmounts = amountsChoice ?? settings.values?.showAmounts ?? false
  // Sum the hours per day and task; off at every visit, the detailed list is the default
  const [groupByTask, setGroupByTask] = useState(false)
  // "Try again" for settings that could not be loaded; the button stays in place while it loads
  const [retrySettings, retryingSettings] = useRetry(settings.load)
  // The first report waits for the settings (or their failure), so it is not loaded twice. A retry clears the error
  // for a moment; the report that is shown stays.
  const settingsReady = Boolean(settings.values || settings.error || retryingSettings)
  const [loading, setLoading] = useState(false)
  const [run, error] = useAction()
  const [runStatus, statusError] = useAction()
  const [runDownload, downloadError] = useAction()
  const [downloading, setDownloading] = useState(false)
  // The label of the status that was saved last, for the polite message (cleared when another report is shown)
  const [savedStatus, setSavedStatus] = useState(null)
  const downloadRunning = useRef(false)
  // The latest status change; an older answer that arrives after it is ignored
  const latestStatusChange = useRef(0)
  const { t, i18n } = useLingui()
  const customerFieldId = useId()
  const amountsFieldId = useId()
  const groupFieldId = useId()
  const languageNoteId = useId()
  const monthLabelId = useId()
  const reportHeadingId = useId()

  // The choice the browser used to remember is the setting now
  useEffect(forgetStoredShowAmounts, [])

  const { month, year } = period ?? {}
  useEffect(() => {
    setReport(null)
    setSavedStatus(null)
    if (!customerId || !period || !settingsReady) return
    // Only the answer for the current choice is shown
    let current = true
    setLoading(true)
    run(() => api.getMonthlyReport(customerId, month, year, showAmounts, groupByTask), msg`Report could not be loaded.`).then((data) => {
      if (!current) return
      if (data) setReport(data)
      setLoading(false)
    })
    return () => { current = false }
  }, [customerId, month, year, showAmounts, groupByTask, settingsReady])

  // Choosing a customer adds a history entry, stepping through the months replaces the current one
  const openCustomer = (id) => navigate(reportPath(id, period.year, params.yearMonth && period.month))
  const shiftMonth = (delta) => {
    if (!customerId) return
    const date = new Date(period.year, period.month - 1 + delta, 1)
    // Only years with four digits are addresses (periodFromParam)
    if (date.getFullYear() < 1000 || date.getFullYear() > 9999) return
    navigate(reportPath(customerId, date.getFullYear(), date.getMonth() + 1), { replace: true })
  }

  // One download at a time: while one runs, both buttons are marked disabled and ignore clicks.
  // The ref also stops a second click that comes before the next render.
  const download = async (call, failureMessage) => {
    if (downloadRunning.current) return
    downloadRunning.current = true
    setDownloading(true)
    await runDownload(call, failureMessage)
    downloadRunning.current = false
    setDownloading(false)
  }
  const handleDownloadPDF = () =>
    download(() => api.downloadPDF(customerId, period.month, period.year, i18n.locale, showAmounts, groupByTask), msg`PDF could not be downloaded.`)
  const handleDownloadCSV = () =>
    download(() => api.downloadCSV(customerId, period.month, period.year, i18n.locale, showAmounts, groupByTask), msg`CSV could not be downloaded.`)

  const changeStatus = async (status) => {
    const change = ++latestStatusChange.current
    setSavedStatus(null)
    const saved = await runStatus(
      () => api.setReportStatus(customerId, period.month, period.year, status),
      msg`Report status could not be saved.`
    )
    if (saved && change === latestStatusChange.current) {
      setReport((current) => ({ ...current, status: saved.status }))
      setSavedStatus(reportStatuses.find((s) => s.value === saved.status)?.label ?? null)
    }
  }

  // An address like /reports/3/foo
  if (!period) return <NotFound />

  const customer = customers.find((c) => c.id === customerId)
  // Lingui takes a plain name for a placeholder
  const savedLabel = savedStatus ? i18n._(savedStatus) : null
  const reportCustomer = customer?.name
  const reportPeriod = i18n.date(new Date(period.year, period.month - 1, 1), { month: 'long', year: 'numeric' })
  const hasEntries = report?.entries.length > 0
  // The report on screen follows what it was loaded with, so a toggle never meets a report without amounts
  const withAmounts = report?.totalAmount !== undefined
  // With a billable unit the hours of a project are rounded up to it, and the total is the sum of the projects; the table shows
  // an adjustment line for each project that was rounded up, so the entries, the adjustments and the total add up
  const { unit, billedProjects, adjusted, totalMinutes } = billedFigures(report)
  const minutesByProject = new Map(report ? projectHours(report.entries).map((p) => [p.id, p.minutes]) : [])
  const billedMinutesByProject = new Map(billedProjects.map((p) => [p.projectId, p.minutes]))
  const unitSentence = billableUnitNote(unit)
  const adjustmentLabel = billableUnitAdjustment(unit)
  // The sentence that names the rounding rule: only when the hours of this report are rounded and the setting says so
  const roundingSentence = settings.values?.showRoundingNote ? roundingNote(report?.rounding) : null
  // Which language the PDF and the CSV will use: the customer's own report language, else the one of the app. The screen
  // always follows the app.
  const ownLanguage = customer?.report_language
  const languageNote = ownLanguage
    ? t`The PDF and CSV are in ${languageName(i18n, ownLanguage)} (the report language of this customer).`
    : t`The PDF and CSV are in the language of the app (${languageName(i18n, i18n.locale)}).`

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-4 sm:px-8 sm:py-9">
      <h1 className="sr-only"><Trans>Reports</Trans></h1>

      <Link to={reportListPath()} className="inline-flex min-h-[2.75rem] items-center gap-1 self-start text-sm font-medium text-accent underline underline-offset-2 hover:text-accent-dark">
        <ChevronLeftIcon aria-hidden="true" className="h-4 w-4" />
        <Trans>Back to all reports</Trans>
      </Link>

      <div className="flex flex-wrap items-end gap-4">
        <div>
          <label htmlFor={customerFieldId} className={ui.label}><Trans>Customer</Trans></label>
          <select
            id={customerFieldId}
            value={customerId ?? ''}
            onChange={(e) => openCustomer(e.target.value ? Number(e.target.value) : null)}
            className={`${ui.select} w-72 max-w-full`}
          >
            {customerMissing && <option value="">{t`Select a customer`}</option>}
            <ArchivableOptions records={customers} />
          </select>
        </div>

        <div role="group" aria-labelledby={monthLabelId}>
          <span id={monthLabelId} className={ui.label}><Trans>Month</Trans></span>
          <div className="flex min-h-[2.75rem] items-stretch rounded-lg border border-line-strong bg-surface">
            <button type="button" onClick={() => shiftMonth(-1)} aria-disabled={!customerId} title={t`Previous month`} className="flex w-11 items-center justify-center rounded-l-lg border-r border-line hover:bg-paper aria-disabled:opacity-50">
              <ChevronLeftIcon aria-hidden="true" className="h-4 w-4" />
            </button>
            <span aria-live="polite" className="flex w-44 items-center justify-center font-medium">{reportPeriod}</span>
            <button type="button" onClick={() => shiftMonth(1)} aria-disabled={!customerId} title={t`Next month`} className="flex w-11 items-center justify-center rounded-r-lg border-l border-line hover:bg-paper aria-disabled:opacity-50">
              <ChevronRightIcon aria-hidden="true" className="h-4 w-4" />
            </button>
          </div>
        </div>

        {customerId && (
          <label className="flex min-h-[2.75rem] items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              checked={showAmounts}
              onChange={(e) => setAmountsChoice(e.target.checked)}
              className="h-5 w-5 accent-accent"
            />
            <Trans>Show hourly rate and amounts</Trans>
          </label>
        )}

        {customerId && (
          <label className="flex min-h-[2.75rem] items-center gap-2 text-sm font-medium">
            <input
              id={groupFieldId}
              type="checkbox"
              checked={groupByTask}
              onChange={(e) => setGroupByTask(e.target.checked)}
              className="h-5 w-5 accent-accent"
            />
            <Trans>Sum hours per day and task</Trans>
          </label>
        )}

        {hasEntries && (
          <div className="ml-auto flex flex-wrap gap-3">
            <button type="button" onClick={handleDownloadCSV} aria-disabled={downloading} aria-describedby={languageNoteId} className={`${ui.buttonSecondary} min-h-[2.75rem] aria-disabled:opacity-70`}>
              <ArrowDownTrayIcon aria-hidden="true" className="h-5 w-5" />
              <Trans>Download CSV</Trans>
            </button>
            <button type="button" onClick={handleDownloadPDF} aria-disabled={downloading} aria-describedby={languageNoteId} className={`${ui.buttonPrimary} min-h-[2.75rem] aria-disabled:opacity-70`}>
              <ArrowDownTrayIcon aria-hidden="true" className="h-5 w-5" />
              <Trans>Download PDF</Trans>
            </button>
          </div>
        )}
      </div>

      {hasEntries && <p id={languageNoteId} className="-mt-3 text-sm text-muted sm:text-right">{languageNote}</p>}

      {!settings.values && (settings.error || retryingSettings) && (
        <div className="flex flex-wrap items-center gap-4">
          <ErrorMessage message={settings.error} />
          <button
            type="button"
            onClick={retrySettings}
            aria-disabled={retryingSettings}
            className={`${ui.buttonSecondary} aria-disabled:opacity-70`}
          >
            <Trans>Try again</Trans>
          </button>
        </div>
      )}
      <ErrorMessage message={error} />
      <ErrorMessage message={statusError} />
      <ErrorMessage message={downloadError} />
      {customerMissing && (
        <MissingRecord
          message={t`This customer does not exist (any more).`}
          to={reportPath(null)}
          linkText={t`Back to Reports`}
        />
      )}
      {(loading || (customerId && !settingsReady)) && <p className="text-muted"><Trans>Loading...</Trans></p>}

      {report && (
        <section aria-labelledby={reportHeadingId} className={`${ui.card} flex flex-col gap-7 sm:px-9 sm:py-8`}>
          <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-4">
            <div>
              <p className={ui.eyebrow}><Trans>Monthly report</Trans></p>
              <h2 id={reportHeadingId} className="font-serif text-3xl font-semibold leading-tight sm:text-4xl">
                <Trans>Report {reportCustomer} – {reportPeriod}</Trans>
              </h2>
              {roundingSentence && <p className="mt-1.5 text-sm text-muted">{i18n._(roundingSentence)}</p>}
              {unitSentence && <p className="mt-1.5 text-sm text-muted">{i18n._(unitSentence)}</p>}
            </div>
            {hasEntries && (
              <div>
                <StatusChoice value={report.status ?? 'draft'} onChange={changeStatus} />
                <p aria-live="polite" className="mt-1 min-h-[1.25rem] text-sm text-muted">
                  {savedLabel && <Trans>Status saved: {savedLabel}.</Trans>}
                </p>
              </div>
            )}
          </div>

          {hasEntries ? (
            <>
              <dl className={`grid gap-4 ${withAmounts ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
                <div className="flex flex-col gap-1.5 rounded-xl bg-paper/70 px-5 py-4">
                  <dt className="text-sm text-muted"><Trans>Total hours</Trans></dt>
                  <dd className={ui.figure}><Duration minutes={totalMinutes} /></dd>
                </div>
                {withAmounts && (
                  <div className="flex flex-col gap-1.5 rounded-xl bg-paper/70 px-5 py-4">
                    <dt className="text-sm text-muted"><Trans>Amount (net)</Trans></dt>
                    <dd className={ui.figure}>{formatAmount(i18n, report.totalAmount)}</dd>
                  </div>
                )}
                <div className="flex flex-col gap-1.5 rounded-xl bg-paper/70 px-5 py-4">
                  <dt className="text-sm text-muted"><Trans>Projects</Trans></dt>
                  <dd>
                    <ul className="text-[0.9375rem] leading-relaxed">
                      {withAmounts
                        ? report.projects.map((p) => (
                          <li key={p.projectId}>
                            {p.name} · <Duration minutes={billedMinutesByProject.get(p.projectId) ?? minutesByProject.get(p.projectId)} /> · {formatRate(i18n, p.hourlyRate)} · {formatAmount(i18n, p.amount)}
                          </li>
                        ))
                        : (unit > 0 ? billedProjects.map((p) => ({ id: p.projectId, name: p.name, minutes: p.minutes })) : projectHours(report.entries)).map((p) => (
                          <li key={p.id}>{p.name} · <Duration minutes={p.minutes} /></li>
                        ))}
                    </ul>
                  </dd>
                </div>
              </dl>

              <div className="overflow-x-auto">
                <table aria-labelledby={reportHeadingId} className="w-full border-collapse text-[0.9375rem]">
                  <thead>
                    <tr className="text-left">
                      <th scope="col" className={headCell}><Trans>Date</Trans></th>
                      <th scope="col" className={headCell}><Trans>Project</Trans></th>
                      <th scope="col" className={headCell}><Trans>Description</Trans></th>
                      <th scope="col" className={`${headCell} text-right`}><Trans>Hours</Trans></th>
                      {withAmounts && <th scope="col" className={`${headCell} text-right`}><Trans>Amount</Trans></th>}
                    </tr>
                  </thead>
                  <tbody>
                    {report.entries.map((entry) => (
                      <tr key={entry.id}>
                        <td className={`${cell} whitespace-nowrap`}>
                          {i18n.date(entry.start_time, { year: 'numeric', month: 'numeric', day: 'numeric' })}
                        </td>
                        <td className={cell}>{entry.project_name}</td>
                        <td className={cell}>
                          <EntryText entry={rowEntry(entry, groupByTask)} empty={<span className="text-muted">—</span>} />
                        </td>
                        <td className={`${cell} whitespace-nowrap text-right font-mono text-sm`}><Duration minutes={entryMinutes(entry)} /></td>
                        {withAmounts && (
                          <td className={`${cell} whitespace-nowrap text-right font-mono text-sm`}>{formatAmount(i18n, entry.amount)}</td>
                        )}
                      </tr>
                    ))}
                    {adjusted.map((p) => (
                      <tr key={`adjustment-${p.projectId}`}>
                        <td className={cell} />
                        <td className={cell}>{p.name}</td>
                        <td className={cell}>{i18n._(adjustmentLabel)}</td>
                        <td className={`${cell} whitespace-nowrap text-right font-mono text-sm`}>+<Duration minutes={p.adjustmentMinutes} /></td>
                        {withAmounts && (
                          <td className={`${cell} whitespace-nowrap text-right font-mono text-sm`}>{Number(p.adjustmentAmount) < 0 ? '-' : '+'}{formatAmount(i18n, Math.abs(Number(p.adjustmentAmount)))}</td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <th scope="row" colSpan={3} className={`${footCell} text-left`}><Trans>Total</Trans></th>
                      <td className={`${footCell} whitespace-nowrap text-right font-mono text-sm`}><Duration minutes={totalMinutes} /></td>
                      {withAmounts && (
                        <td className={`${footCell} whitespace-nowrap text-right font-mono text-sm`}>{formatAmount(i18n, report.totalAmount)}</td>
                      )}
                    </tr>
                  </tfoot>
                </table>
              </div>
            </>
          ) : (
            <p className="text-muted"><Trans>No entries for this period</Trans></p>
          )}
        </section>
      )}
    </div>
  )
}

// /reports lists all reports (ReportList), /reports/:customerId/:yearMonth is one of them
function Reports(props) {
  return useParams().customerId ? <ReportView {...props} /> : <ReportList customers={props.customers} />
}

export default Reports
