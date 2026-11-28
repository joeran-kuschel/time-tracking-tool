import { useEffect, useId, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { ArrowDownTrayIcon } from '@heroicons/react/24/outline'
import { msg } from '@lingui/core/macro'
import { Plural, Trans, useLingui } from '@lingui/react/macro'
import { api } from '../api'
import { useAction } from '../hooks/useAction'
import { useRetry } from '../hooks/useRetry'
import ArchivableOptions from '../components/ArchivableOptions'
import Duration from '../components/Duration'
import ErrorMessage from '../components/ErrorMessage'
import MissingRecord from '../components/MissingRecord'
import { reportStatuses } from '../components/StatusChoice'
import { idFromParam, periodFromParam, reportListPath, reportPath } from '../routes'
import NotFound from './NotFound'
import { ui } from '../ui'

const PAGE_SIZE = 50

const headCell = 'px-3 py-2 border-b border-line font-medium text-muted'
// Below sm every row is a card and every cell shows its column name (data-label) in front
const cell = 'px-3 py-2 border-b border-line-soft max-sm:block max-sm:border-b-0 max-sm:py-0.5 max-sm:before:mr-2 max-sm:before:text-muted max-sm:before:content-[attr(data-label)]'

const keyOf = (report) => `${report.customerId}-${report.year}-${report.month}`
// A report can move to the previous page between two requests, so a page only adds reports not shown yet
const appendNew = (shown, page) => [...shown, ...page.filter((report) => !shown.some((r) => keyOf(r) === keyOf(report)))]

// All reports (one per customer and month with entries), newest first, one page at a time, each with its hours and status.
// The filters, Customer and Month, are in the address (/reports?customer=3&month=2026-09): a reload, a bookmark or the Back
// button of the browser keeps them. Changing one replaces the current history entry; opening a report adds one.
// customers (App) fills the Customer select.
function ReportList({ customers }) {
  const { t, i18n } = useLingui()
  const [searchParams, setSearchParams] = useSearchParams()
  const customerParam = searchParams.get('customer')
  const monthText = searchParams.get('month')
  const requestedCustomerId = idFromParam(customerParam)
  const period = monthText ? periodFromParam(monthText) : null
  // Only a customer that exists is filtered by; the address of one that doesn't gets a message below
  const customerId = customers.some((c) => c.id === requestedCustomerId) ? requestedCustomerId : null
  const customerMissing = customerParam !== null && !customerId
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [run, error] = useAction()
  const [runDownload, downloadError, clearDownloadError] = useAction()
  const [downloading, setDownloading] = useState(false)
  const customerFieldId = useId()
  const monthFieldId = useId()
  const headingId = useId()
  const list = useRef(null)
  // Counts the requests, so only the answer to the latest one is used
  const latest = useRef(0)
  const showingMore = useRef(null)

  const load = async (offset) => {
    const request = ++latest.current
    // A new first page replaces the list, so a failed load never leaves the old list under the new filter
    if (offset === 0) setData(null)
    setLoading(offset === 0)
    setLoadingMore(offset > 0)
    const answer = await run(() => api.getReportOverview({ customerId, month: monthText }, { limit: PAGE_SIZE, offset }), msg`Reports could not be loaded.`)
    if (request !== latest.current) return
    // After an error the old list stays
    if (answer) setData((old) => (offset > 0 ? { ...answer, reports: appendNew(old.reports, answer.reports) } : answer))
    setLoading(false)
    setLoadingMore(false)
  }
  const [retry, retrying] = useRetry(() => load(0))

  useEffect(() => {
    if (customerMissing || (monthText && !period)) {
      setLoading(false)
      setLoadingMore(false)
      return
    }
    load(0)
    return () => { latest.current++ }
  }, [customerId, monthText, customerMissing])

  const reports = data?.reports ?? []
  const shown = reports.length
  const total = data?.total ?? 0
  const hasMore = shown < total

  // The Show more button is gone once everything is loaded, so focus moves to the list
  useEffect(() => {
    if (!hasMore && showingMore.current !== null && shown > showingMore.current) list.current?.focus()
    if (!hasMore) showingMore.current = null
  }, [hasMore, shown])

  // An address like /reports?month=foo
  if (monthText && !period) return <NotFound />

  const showMore = () => {
    if (loadingMore) return
    showingMore.current = shown
    load(shown)
  }
  // An empty choice ("All customers", "All months") leaves the parameter out
  const filter = (changes) => {
    clearDownloadError()
    const next = { customer: customerParam, month: monthText, ...changes }
    setSearchParams(Object.fromEntries(Object.entries(next).filter(([, value]) => value)), { replace: true })
  }
  const hasFilter = Boolean(customerParam || monthText)

  // The entries of all customers of the chosen month as one CSV file; one download at a time
  const downloadAll = async () => {
    if (downloading) return
    setDownloading(true)
    await runDownload(() => api.downloadAllCSV(period.month, period.year, i18n.locale), msg`CSV could not be downloaded.`, { 404: msg`There are no entries in this month.` })
    setDownloading(false)
  }

  const monthName = (year, month) => i18n.date(new Date(year, month - 1, 1), { month: 'long', year: 'numeric' })
  // The months that have reports; the month of the address is always one of the choices, so the select can show it
  const months = [...new Set([...(data?.months ?? []), ...(monthText ? [monthText] : [])])].sort().reverse()
  const statusLabels = Object.fromEntries(reportStatuses.map((s) => [s.value, i18n._(s.label)]))

  const labels = { customer: t`Customer`, month: t`Month`, hours: t`Hours`, status: t`Status` }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-4 sm:px-8 sm:py-9">
      <h1 className="font-serif text-4xl font-semibold leading-tight"><Trans>Reports</Trans></h1>

      <div className="flex flex-wrap items-end gap-4">
        <div>
          <label htmlFor={customerFieldId} className={ui.label}><Trans>Customer</Trans></label>
          <select
            id={customerFieldId}
            value={customerId ?? ''}
            onChange={(e) => filter({ customer: e.target.value })}
            className={`${ui.select} w-72 max-w-full`}
          >
            <option value="">{t`All customers`}</option>
            <ArchivableOptions records={customers} />
          </select>
        </div>
        <div>
          <label htmlFor={monthFieldId} className={ui.label}><Trans>Month</Trans></label>
          <select
            id={monthFieldId}
            value={monthText ?? ''}
            onChange={(e) => filter({ month: e.target.value })}
            className={`${ui.select} w-56 max-w-full`}
          >
            <option value="">{t`All months`}</option>
            {months.map((m) => {
              const { year, month } = periodFromParam(m)
              return <option key={m} value={m}>{monthName(year, month)}</option>
            })}
          </select>
        </div>
        {period && !customerParam && (
          <button type="button" onClick={downloadAll} aria-disabled={downloading} className={`${ui.buttonSecondary} min-h-[2.75rem] aria-disabled:opacity-70`}>
            <ArrowDownTrayIcon aria-hidden="true" className="h-4 w-4" />
            <Trans>Download CSV of all customers</Trans>
          </button>
        )}
        {hasFilter && (
          <button type="button" onClick={() => setSearchParams('', { replace: true })} className={`${ui.buttonSecondary} min-h-[2.75rem]`}>
            <Trans>Reset filters</Trans>
          </button>
        )}
      </div>

      <ErrorMessage message={downloadError} />

      {customerMissing && (
        <MissingRecord message={t`This customer does not exist (any more).`} to={reportListPath()} linkText={t`Back to Reports`} />
      )}
      {!customerMissing && (
        <section aria-labelledby={headingId} aria-busy={loading || loadingMore} className={`${ui.card} flex flex-col gap-4`}>
          <h2 id={headingId} className="text-lg font-semibold"><Trans>All reports</Trans></h2>
          <ErrorMessage message={error} />
          {error && !data && (
            <div>
              <button type="button" onClick={retry} aria-disabled={retrying} className={`${ui.buttonSecondary} aria-disabled:opacity-70`}>
                <Trans>Try again</Trans>
              </button>
            </div>
          )}
          {loading && !data && <p className="text-muted"><Trans>Loading...</Trans></p>}
          <p aria-live="polite" aria-atomic="true" className="text-sm text-muted">
            {data && (total === 0
              ? <Trans>No reports match.</Trans>
              : hasMore
                ? <Trans>Showing {shown} of {total} reports</Trans>
                : <Plural value={total} one="# report" other="# reports" />)}
          </p>

          {reports.length > 0 && (
            <div ref={list} tabIndex={-1} className="overflow-x-auto focus:outline-none">
              <table aria-labelledby={headingId} className="w-full border-collapse text-sm">
                <thead className="max-sm:sr-only">
                  <tr className="text-left">
                    <th scope="col" className={headCell}>{labels.customer}</th>
                    <th scope="col" className={headCell}>{labels.month}</th>
                    <th scope="col" className={`${headCell} text-right`}>{labels.hours}</th>
                    <th scope="col" className={headCell}>{labels.status}</th>
                    <th scope="col" className={`${headCell} text-right`}><Trans>Actions</Trans></th>
                  </tr>
                </thead>
                <tbody className="max-sm:block">
                  {reports.map((report) => {
                    const name = monthName(report.year, report.month)
                    return (
                      <tr key={keyOf(report)} className="max-sm:mb-3 max-sm:block max-sm:rounded-lg max-sm:border max-sm:border-line max-sm:p-3">
                        <td data-label={labels.customer} className={cell}>{report.customerName}</td>
                        <td data-label={labels.month} className={`${cell} whitespace-nowrap`}>{name}</td>
                        <td data-label={labels.hours} className={`${cell} whitespace-nowrap font-mono sm:text-right`}><Duration minutes={report.minutes} /></td>
                        <td data-label={labels.status} className={`${cell} whitespace-nowrap`}>{statusLabels[report.status]}</td>
                        <td className={`${cell} max-sm:pt-2 sm:text-right`}>
                          <Link to={reportPath(report.customerId, report.year, report.month)} className={`${ui.buttonSecondary} min-h-[2.75rem] whitespace-nowrap`}>
                            <Trans>Open report</Trans>
                            <span className="sr-only">: {report.customerName}, {name}</span>
                          </Link>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          {data && hasMore && (
            <div className="flex flex-wrap items-center gap-4">
              <button type="button" onClick={showMore} aria-disabled={loadingMore || undefined} className={ui.buttonSecondary}>
                <Trans>Show more</Trans>
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  )
}

export default ReportList
