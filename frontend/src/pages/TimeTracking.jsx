import { useState, useEffect, useId, useRef } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { ArrowDownTrayIcon, PlusIcon } from '@heroicons/react/24/outline'
import { msg } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import { api } from '../api'
import { useAction } from '../hooks/useAction'
import ErrorMessage from '../components/ErrorMessage'
import MissingRecord from '../components/MissingRecord'
import Timer from '../components/Timer'
import MonthSummary from '../components/MonthSummary'
import { roundingOfEntries } from '../rounding'
import { monthValue, rateMonthLabel, rateMonthOptions } from '../rates'
import RateHistory from '../components/RateHistory'
import BudgetStatus from '../components/BudgetStatus'
import { budgetStatuses } from '../budget'
import { GLOBAL_UNIT, billableUnitFieldOf, billableUnitOptions, billableUnitValueOf, ownBillableUnitLabel } from '../customerBillableUnit'
import { GLOBAL_ROUNDING, ownRoundingLabel, roundingFieldsOf, roundingOptions, roundingValueOf } from '../customerRounding'
import { APP_LANGUAGE, reportLanguageFieldOf, reportLanguageOptions, reportLanguageValueOf } from '../reportLanguage'
import EntriesList from '../components/EntriesList'
import EditableRecord from '../components/EditableRecord'
import RecordForm from '../components/RecordForm'
import EntryForm from '../components/EntryForm'
import ExportForm from '../components/ExportForm'
import { tasksOf, tasksOfAll } from '../tasks'
import SetTaskBar from '../components/SetTaskBar'
import { useBulkTask } from '../hooks/useBulkTask'
import Modal from '../components/Modal'
import { formatRate } from '../format'
import { isArchived, projectIsArchived, withCustomerArchive } from '../archive'
import { idFromParam, reportPath, trackingPath } from '../routes'
import { ui } from '../ui'
import { cleanText, lineCount } from '../text'

// The limits of a customer's address and tax ID (the backend's config/settingsOptions.js has the same)
const MAX_ADDRESS = 300
const MAX_ADDRESS_LINES = 6
const MAX_TAX_ID = 30

const stopTimerFirst = msg`Stop the running timer first.`
const customerMessages = { saveFailed: msg`Customer could not be saved.`, deleteFailed: msg`Customer could not be deleted.`, stopTimerFirst }
const projectMessages = { saveFailed: msg`Project could not be saved.`, deleteFailed: msg`Project could not be deleted.`, stopTimerFirst }
const archiveMessages = {
  archiveCustomer: msg`Customer could not be archived.`,
  restoreCustomer: msg`Customer could not be restored.`,
  archiveProject: msg`Project could not be archived.`,
  restoreProject: msg`Project could not be restored.`,
}

const chipClass = (selected) => `inline-flex min-h-[2.5rem] items-center gap-2 rounded-full border px-4 text-sm ${
  selected ? 'border-accent bg-accent font-semibold text-on-fill' : 'border-line-strong bg-surface text-ink hover:bg-paper'
}`

// The selected customer and project are in the address (/time-tracking/:customerId/:projectId), so a reload, a
// bookmark or a link from another page opens them. Only ids are kept, so a renamed record shows its new name right away.
// No billable unit: nothing is added to the month's figures
const NO_BILLING = { unit: 0, adjustments: [] }

function TimeTracking({ customers, onCustomersChange, timer, settings }) {
  const params = useParams()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const requestedCustomerId = idFromParam(params.customerId)
  const requestedProjectId = idFromParam(params.projectId)
  const [projects, setProjects] = useState([])
  // The customer whose projects are in `projects`, so a project that is not among them is only reported after the load
  const [projectsOf, setProjectsOf] = useState(null)
  const [entries, setEntries] = useState([])
  // What the customer's billable unit adds to this month's figures, next to the entries (the month summary)
  const [billing, setBilling] = useState(NO_BILLING)
  // The rate history of the selected project, newest first (shown when it has changed)
  const [rates, setRates] = useState([])
  // The reports already sent that a changed rate reaches, from the last save: [{ year, month }]
  const [sentReports, setSentReports] = useState([])
  // How much of the budget of each project of a customer is used (budget.js), { customerId, uses }; none until it is loaded, and
  // the page works without it (a budget is then not shown at all, rather than as unused)
  const [budgets, setBudgets] = useState(null)
  // The open add dialog: 'customer', 'project', 'entry' or null
  const [dialog, setDialog] = useState(null)
  const [runAdd, addError, clearAddError] = useAction()
  const [runProjectAction, projectError] = useAction()
  const [runEntriesAction, entriesError] = useAction()
  const [runArchive, archiveError] = useAction()
  const [runExport, exportError, clearExportError] = useAction()
  // Archived customers and projects are hidden from the lists unless this is on (the selected one always stays visible)
  const [showArchived, setShowArchived] = useState(false)
  const { t, i18n } = useLingui()
  // After deleting, focus moves to the list the record was in
  const customerList = useRef(null)
  const projectGroup = useRef(null)
  // The project filter is rendered anew once the selected project is gone, so focus it after that render
  const [projectFocusRequest, setProjectFocusRequest] = useState(0)
  // Raised after a Resume, so the timer panel moves focus to Stop
  const [stopFocusRequest, setStopFocusRequest] = useState(0)
  const customersHeadingId = useId()
  const entriesHeadingId = useId()

  useEffect(() => {
    if (projectFocusRequest) projectGroup.current?.focus()
  }, [projectFocusRequest])

  const selectedCustomer = customers.find((c) => c.id === requestedCustomerId) ?? null
  const selectedCustomerId = selectedCustomer?.id ?? null
  // The customer's own rounding rule as text, or null when it uses the global setting
  const customerRounding = selectedCustomer ? ownRoundingLabel(i18n, selectedCustomer) : null
  // The customer's own smallest billable unit as text, or null when it uses the global setting
  const customerUnit = selectedCustomer ? ownBillableUnitLabel(i18n, selectedCustomer) : null
  const customerTaxId = selectedCustomer?.tax_id
  const selectedProject = projects.find((p) => p.id === requestedProjectId) ?? null
  const selectedProjectId = selectedProject?.id ?? null

  // After a project was archived (and left the list), the project filter gets focus once the project is deselected
  const focusFilterOnDeselect = useRef(false)
  useEffect(() => {
    if (focusFilterOnDeselect.current && !selectedProjectId) {
      focusFilterOnDeselect.current = false
      projectGroup.current?.focus()
    }
  }, [selectedProjectId])
  // An address for a record that does not exist (any more)
  const customerMissing = Boolean(params.customerId) && !selectedCustomer
  const visibleCustomers = customers.filter((c) => !isArchived(c) || showArchived || c.id === selectedCustomerId)
  const visibleProjects = projects.filter((p) => !isArchived(p) || showArchived || p.id === selectedProjectId)
  // The tool offers the toggle only when something is archived
  const hasArchived = customers.some(isArchived) || projects.some(isArchived)
  // Time can only be added to active work: not when the customer is archived, nor to an archived project
  const customerArchived = isArchived(selectedCustomer)
  const trackableProjects = customerArchived ? [] : projects.filter((p) => !isArchived(p))
  const selectedProjectArchived = Boolean(selectedProject) && projectIsArchived(selectedProject, selectedCustomer)
  const addEntryProjectId = trackableProjects.some((p) => p.id === selectedProjectId) ? selectedProjectId : trackableProjects[0]?.id
  const projectMissing = Boolean(params.projectId) && Boolean(selectedCustomer) && !selectedProject
    && (requestedProjectId === null || projectsOf === selectedCustomerId)

  // The customer shown now; answers that arrive for a customer selected before are dropped
  const shownCustomerId = useRef(selectedCustomerId)

  useEffect(() => {
    shownCustomerId.current = selectedCustomerId
    // Nothing of the previous customer stays, so Start waits for this customer's projects
    setEntries([])
    setBilling(NO_BILLING)
    setSentReports([])
    setProjects([])
    setProjectsOf(null)
    if (selectedCustomerId) {
      loadProjects(selectedCustomerId)
      loadEntries(selectedCustomerId)
    }
  }, [selectedCustomerId])

  // On the page without a customer (after a reload, say), open the customer and project of the running timer, once
  const timerOpened = useRef(false)
  useEffect(() => {
    if (params.customerId) timerOpened.current = true
    if (timerOpened.current || !timer.activeEntry) return
    const { customer_id: customerId, project_id: projectId } = timer.activeEntry
    if (customers.some((c) => c.id === customerId)) {
      timerOpened.current = true
      navigate(trackingPath(customerId, projectId), { replace: true })
    }
  }, [customers, timer.activeEntry, params.customerId])

  // Reload the entries when a timer starts or stops, also from the header, so the running entry shows up right away
  const activeId = timer.activeEntry?.id
  const previousActiveId = useRef(activeId)
  useEffect(() => {
    if (previousActiveId.current === activeId) return
    previousActiveId.current = activeId
    refreshEntries()
  }, [activeId])

  const loadProjects = async (customerId) => {
    const data = await runProjectAction(() => api.getProjects(customerId), msg`Projects could not be loaded.`)
    if (!data || customerId !== shownCustomerId.current) return
    setProjects(data)
    setProjectsOf(customerId)
  }

  // Choosing a customer or a project adds a history entry, so Back undoes it. With a timer running for the customer,
  // its project is selected right away.
  // Choosing what is already open adds nothing, so Back doesn't seem to do nothing once
  const choose = (to) => { if (to !== pathname) navigate(to) }
  const openCustomer = (customerId) => {
    const running = timer.activeEntry?.customer_id === customerId
    choose(trackingPath(customerId, running ? timer.activeEntry.project_id : null))
  }
  const toggleProject = (projectId) =>
    choose(trackingPath(selectedCustomerId, projectId === selectedProjectId ? null : projectId))

  // All entries of the customer; a selected project only narrows what is shown
  // Counts the requests, so only the answer to the latest one is used
  const latestBudgets = useRef(0)
  const loadBudgets = async (customerId) => {
    const request = ++latestBudgets.current
    try {
      const data = await api.getProjectBudgets(customerId)
      if (request === latestBudgets.current && customerId === shownCustomerId.current) setBudgets({ customerId, uses: data })
    } catch {
      // The budget is extra information: without it the page shows the entries as before. A figure that could not be renewed is
      // dropped rather than shown as current.
      if (request === latestBudgets.current) setBudgets(null)
    }
  }

  const loadEntries = async (customerId) => {
    loadBudgets(customerId)
    const today = new Date()
    const month = { month: today.getMonth() + 1, year: today.getFullYear() }
    const data = await runEntriesAction(() => Promise.all([api.getCustomerTimeEntries(customerId), api.getCustomerBilling(customerId, month)]), msg`Entries could not be loaded.`)
    if (data && customerId === shownCustomerId.current) {
      setEntries(data[0])
      // The month it was loaded for goes with it, so a page that stays open over a month change does not add the old month's rounding
      setBilling({ ...data[1], ...month })
    }
  }

  const refreshEntries = () => selectedCustomerId && loadEntries(selectedCustomerId)

  // The rate history of the selected project; the answer of a project selected before is dropped
  const shownProjectId = useRef(selectedProjectId)
  const loadRates = async (projectId) => {
    const data = await api.getProjectRates(projectId).catch(() => null)
    if (data && projectId === shownProjectId.current) setRates(data)
  }
  useEffect(() => {
    shownProjectId.current = selectedProjectId
    setRates([])
    setSentReports([])
    if (selectedProjectId && projects.some((p) => p.id === selectedProjectId)) loadRates(selectedProjectId)
  }, [selectedProjectId, projectsOf])

  // Setting the task of several entries: what is selected is gone when another customer or project opens, and so are
  // entries that were deleted
  const bulk = useBulkTask(refreshEntries)
  useEffect(() => {
    bulk.selection.clear()
  }, [selectedCustomerId, selectedProjectId])
  useEffect(() => {
    bulk.selection.keepOnly(entries.map((entry) => entry.id))
  }, [entries])

  const openDialog = (name) => {
    clearAddError()
    clearExportError()
    setDialog(name)
  }
  const closeDialog = () => setDialog(null)

  // Customers
  const customerFields = [
    { name: 'name', label: t`Name`, required: true },
    { name: 'email', label: t`Email (optional)`, type: 'email' },
    { name: 'rounding', label: t`Rounding`, type: 'select', options: roundingOptions(i18n) },
    { name: 'billableUnit', label: t`Smallest billable unit`, type: 'select', options: billableUnitOptions(i18n) },
    { name: 'reportLanguage', label: t`Report language`, type: 'select', options: reportLanguageOptions(i18n) },
    { name: 'address', label: t`Address for invoices (optional)`, type: 'textarea', rows: 4, maxLength: MAX_ADDRESS },
    { name: 'taxId', label: t`Tax ID (optional)`, maxLength: MAX_TAX_ID },
  ]
  // An address has at most 6 lines (the backend refuses more)
  const validateCustomer = ({ address }) => {
    const maxLines = MAX_ADDRESS_LINES
    return lineCount(cleanText(address, { multiline: true })) > maxLines ? { field: 'address', message: t`Use at most ${maxLines} lines.` } : null
  }
  const customerForm = {
    legend: t`Edit customer`,
    fields: customerFields,
    toValues: (c) => ({ name: c.name, email: c.email ?? '', rounding: roundingValueOf(c), billableUnit: billableUnitValueOf(c), reportLanguage: reportLanguageValueOf(c), address: c.address ?? '', taxId: c.tax_id ?? '' }),
    validate: validateCustomer,
  }

  // The optional fields of a customer form as the API takes them; an empty address or tax ID is null (removes it)
  const optionsOf = ({ rounding, billableUnit, reportLanguage, address, taxId }) => ({
    ...roundingFieldsOf(rounding),
    billableUnitMinutes: billableUnitFieldOf(billableUnit),
    reportLanguage: reportLanguageFieldOf(reportLanguage),
    address: cleanText(address, { multiline: true }),
    taxId: cleanText(taxId),
  })

  const addCustomer = async ({ name, email, ...options }) => {
    const created = await runAdd(() => api.createCustomer(name.trim(), email.trim(), optionsOf(options)), msg`Customer could not be created.`)
    if (created) {
      closeDialog()
      onCustomersChange()
    }
    return created
  }

  const updateCustomer = async (customer, { name, email, ...options }) => {
    const { rounding } = options
    const saved = await api.updateCustomer(customer.id, name.trim(), email.trim(), optionsOf(options))
    await onCustomersChange()
    // The server rounds the entries by the customer's rule, so a changed rule needs the entries (and the month summary) again
    if (rounding !== roundingValueOf(customer)) await refreshEntries()
    return saved
  }

  const deleteCustomer = async (customer) => {
    const deleted = await api.deleteCustomer(customer.id)
    if (customer.id === selectedCustomerId) navigate(trackingPath(), { replace: true })
    await onCustomersChange()
    return deleted
  }

  // Archiving takes a customer or project out of the daily lists (and restoring brings it back); its entries stay. When it
  // leaves the list, focus moves to what stays; otherwise the button that was pressed keeps it.
  // Runs the archive or restore call of a customer or project (whichever the record is not): { archiving } on success,
  // null after a failure, which the page shows
  const runArchiveCall = async (record, { archive, restore, archiveFailed, restoreFailed }) => {
    const archiving = !isArchived(record)
    const done = await runArchive(
      () => (archiving ? archive(record.id) : restore(record.id)),
      archiving ? archiveFailed : restoreFailed,
      { 409: stopTimerFirst }
    )
    return done ? { archiving } : null
  }

  const archiveCustomer = async (customer) => {
    const result = await runArchiveCall(customer, {
      archive: (id) => api.archiveCustomer(id),
      restore: (id) => api.unarchiveCustomer(id),
      archiveFailed: archiveMessages.archiveCustomer,
      restoreFailed: archiveMessages.restoreCustomer,
    })
    if (!result) return
    await onCustomersChange()
    if (result.archiving && !showArchived) {
      navigate(trackingPath(), { replace: true })
      customerList.current?.focus()
    }
  }

  const archiveProject = async (project) => {
    const result = await runArchiveCall(project, {
      archive: (id) => api.archiveProject(id),
      restore: (id) => api.unarchiveProject(id),
      archiveFailed: archiveMessages.archiveProject,
      restoreFailed: archiveMessages.restoreProject,
    })
    if (!result) return
    if (result.archiving && !showArchived) {
      focusFilterOnDeselect.current = true
      navigate(trackingPath(selectedCustomerId), { replace: true })
    }
    await loadProjects(selectedCustomerId)
  }

  // Projects
  const projectFields = [
    { name: 'name', label: t`Name`, required: true },
    { name: 'hourlyRate', label: t`Hourly rate (€)`, type: 'number', min: 0, step: 0.01 },
    { name: 'budgetHours', label: t`Budget in hours (optional)`, type: 'number', min: 0.01, step: 0.01 },
    { name: 'budgetAmount', label: t`Budget in € (optional)`, type: 'number', min: 0.01, step: 0.01 },
  ]
  // A budget is hours or an amount, not both, and more than 0 (the backend refuses anything else)
  const validateProject = ({ budgetHours, budgetAmount }) => {
    if (budgetHours !== '' && budgetAmount !== '') return { field: 'budgetAmount', message: t`Enter a budget in hours or in €, not both.` }
    if (budgetHours !== '' && !(Number(budgetHours) > 0)) return { field: 'budgetHours', message: t`The budget must be greater than 0.` }
    if (budgetAmount !== '' && !(Number(budgetAmount) > 0)) return { field: 'budgetAmount', message: t`The budget must be greater than 0.` }
    return null
  }
  const toBudget = ({ budgetHours, budgetAmount }) => ({ hours: budgetHours === '' ? null : Number(budgetHours), amount: budgetAmount === '' ? null : Number(budgetAmount) })
  // Editing also asks from which month a changed rate applies (the rate history: earlier months keep their rate)
  const projectForm = {
    legend: t`Edit project`,
    fields: [...projectFields, { name: 'validFrom', label: t`A changed rate applies from`, type: 'select', options: rateMonthOptions(i18n) }],
    toValues: (p) => ({
      name: p.name, hourlyRate: String(Number(p.hourly_rate)), validFrom: monthValue(new Date()),
      budgetHours: p.budget_hours == null ? '' : String(Number(p.budget_hours)), budgetAmount: p.budget_amount == null ? '' : String(Number(p.budget_amount)),
    }),
    validate: validateProject,
  }
  const toRate = (value) => (value === '' ? 0 : Number(value))
  // What the form for a new project starts with (Settings: default hourly rate); empty without a default or before the settings are loaded
  const defaultRate = settings?.values?.defaultHourlyRate

  const addProject = async ({ name, hourlyRate, ...budget }) => {
    const created = await runAdd(
      () => api.createProject(selectedCustomerId, name.trim(), toRate(hourlyRate), toBudget(budget)),
      msg`Project could not be created.`
    )
    if (created) {
      closeDialog()
      loadProjects(selectedCustomerId)
    }
    return created
  }

  const updateProject = async (project, { name, hourlyRate, validFrom, ...budget }) => {
    const saved = await api.updateProject(project.id, name.trim(), toRate(hourlyRate), validFrom, toBudget(budget))
    setSentReports(saved?.sentReports ?? [])
    // The entries carry the rate of their month, so a changed rate needs them (and the month summary) again
    await Promise.all([loadProjects(selectedCustomerId), loadRates(project.id), refreshEntries()])
    return saved
  }

  const deleteProject = async (project) => {
    const deleted = await api.deleteProject(project.id)
    if (project.id === selectedProjectId) navigate(trackingPath(selectedCustomerId), { replace: true })
    await Promise.all([loadProjects(selectedCustomerId), refreshEntries()])
    return deleted
  }

  // Time entries
  const updateEntry = async (entry, changes) => {
    const saved = await api.updateTimeEntry(entry.id, changes)
    await refreshEntries()
    return saved
  }

  const deleteEntry = async (entry) => {
    const deleted = await api.deleteTimeEntry(entry.id)
    await refreshEntries()
    return deleted
  }

  // Resume: the finished entry runs on; focus moves to Stop once it runs
  const resumeEntry = async (entry) => {
    const project = projects.find((p) => p.id === entry.project_id)
    if (!project) return
    if (await timer.resume(entry, project, selectedCustomer)) setStopFocusRequest((n) => n + 1)
  }

  const addEntry = async ({ projectId, startTime, endTime, description, task, billable }) => {
    const created = await runAdd(
      () => api.createTimeEntry(projectId, startTime, description, endTime, task, billable),
      msg`Time entry could not be saved.`
    )
    if (created) {
      closeDialog()
      refreshEntries()
    }
    return created
  }

  // The CSV of a free period for the selected project, or all projects of the customer
  const exportPeriod = async ({ from, to }) => {
    const done = await runExport(
      async () => {
        await api.downloadPeriodCSV(selectedCustomer.id, from, to, i18n.locale, selectedProjectId)
        return true
      },
      msg`CSV could not be downloaded.`,
      { 404: msg`There are no entries in this period.`, 400: msg`Check the dates.` },
    )
    if (done) closeDialog()
    return Boolean(done)
  }

  const budgetOf = budgets?.customerId === selectedCustomerId ? budgetStatuses(projects, budgets.uses) : new Map()
  const archivedProjectIds = new Set(projects.filter((p) => projectIsArchived(p, selectedCustomer)).map((p) => p.id))
  const visibleEntries = selectedProject ? entries.filter((e) => e.project_id === selectedProject.id) : entries
  const entriesOf = selectedProject?.name ?? selectedCustomer?.name

  // The project filter; actions edit and delete the selected project
  const projectFilter = (actions) => (
    <div className="flex flex-wrap items-center gap-2">
      <div ref={projectGroup} tabIndex={-1} role="group" aria-label={t`Projects`} className="flex flex-wrap items-center gap-2">
        {projects.length > 0 && (
          <button onClick={() => toggleProject(null)} aria-pressed={!selectedProject} className={chipClass(!selectedProject)}>
            <Trans>All projects</Trans>
          </button>
        )}
        {visibleProjects.map((project) => {
          const selected = project.id === selectedProjectId
          const budget = budgetOf.get(project.id)
          const percent = budget?.percent
          return (
            <button
              key={project.id}
              onClick={() => toggleProject(project.id)}
              aria-pressed={selected}
              className={chipClass(selected)}
            >
              {project.name}
              <span className={selected ? 'font-normal text-on-fill/90' : 'text-muted'}>{formatRate(i18n, project.hourly_rate)}</span>
              {isArchived(project) && <span className={`text-xs ${selected ? 'text-on-fill/90' : 'text-muted'}`}><Trans>Archived</Trans></span>}
              {budget?.level === 'nearly' && <span className="text-xs font-semibold"><Trans>{percent} % of budget</Trans></span>}
              {budget?.level === 'over' && <span className="text-xs font-semibold"><Trans>Budget used up</Trans></span>}
            </button>
          )
        })}
        {!customerArchived && (
          <button
            onClick={() => openDialog('project')}
            className="inline-flex min-h-[2.5rem] items-center gap-1.5 rounded-full border border-dashed border-line-strong px-3.5 text-sm text-ink hover:bg-surface"
          >
            <PlusIcon aria-hidden="true" className="h-4 w-4" />
            <Trans>New project</Trans>
          </button>
        )}
      </div>
      {actions && <div className="ml-auto flex gap-1">{actions}</div>}
    </div>
  )

  return (
    <div className="flex flex-1 flex-col lg:flex-row">
      <aside
        aria-labelledby={customersHeadingId}
        className="border-b border-line bg-surface p-4 lg:w-72 lg:shrink-0 lg:border-b-0 lg:border-r lg:py-6"
      >
        <div className="mb-3 flex items-center justify-between gap-2 px-2">
          <h2 id={customersHeadingId} className={ui.eyebrow}><Trans>Customers</Trans></h2>
          <button onClick={() => openDialog('customer')} title={t`New customer`} className={`${ui.iconButton} border border-line`}>
            <PlusIcon aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>
        {hasArchived && (
          <label className="mb-2 flex min-h-[2.75rem] items-center gap-2 px-2 text-sm">
            <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} className="h-5 w-5 accent-accent" />
            <Trans>Show archived</Trans>
          </label>
        )}
        <ul ref={customerList} tabIndex={-1} aria-label={t`Customers`} className="flex flex-wrap gap-1 lg:flex-col">
          {visibleCustomers.map((customer) => {
            const selected = customer.id === selectedCustomerId
            const running = customer.id === timer.activeEntry?.customer_id
            return (
              <li key={customer.id} className="lg:w-full">
                <button
                  onClick={() => openCustomer(customer.id)}
                  aria-pressed={selected}
                  className={`flex min-h-[2.75rem] w-full items-center gap-2.5 rounded-lg px-3 text-left text-[0.9375rem] ${
                    selected ? 'bg-accent-soft font-semibold text-accent-dark' : 'text-ink hover:bg-paper'
                  }`}
                >
                  <span className="flex-1 truncate">{customer.name}</span>
                  {isArchived(customer) && <span className="text-xs text-muted"><Trans>Archived</Trans></span>}
                  {running && (
                    <>
                      <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-danger" />
                      <span className="sr-only"><Trans>, timer running</Trans></span>
                    </>
                  )}
                </button>
              </li>
            )
          })}
        </ul>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col gap-5 p-4 sm:p-8">
        {selectedCustomer ? (
          <>
            <EditableRecord
              key={selectedCustomer.id}
              item={selectedCustomer}
              form={customerForm}
              onUpdate={updateCustomer}
              onDelete={deleteCustomer}
              onArchive={archiveCustomer}
              deleteMessage={({ name: customerName }) => t`Delete ${customerName} and all its projects and time entries?`}
              messages={customerMessages}
              onDeleted={() => customerList.current?.focus()}
            >
              {(actions) => (
                <div className="flex flex-wrap items-end gap-3">
                  <div className="min-w-0 flex-1">
                    <h1 className="font-serif text-4xl font-semibold leading-tight">{selectedCustomer.name}</h1>
                    {selectedCustomer.email && <p className="text-sm text-muted">{selectedCustomer.email}</p>}
                    {selectedCustomer.address && <p className="whitespace-pre-line text-sm text-muted">{selectedCustomer.address}</p>}
                    {customerTaxId && <p className="text-sm text-muted">{t`Tax ID: ${customerTaxId}`}</p>}
                    {customerRounding && <p className="text-sm text-muted">{t`Rounding: ${customerRounding}`}</p>}
                    {customerUnit && <p className="text-sm text-muted">{t`Billable unit: ${customerUnit}`}</p>}
                    {customerArchived && <p className="text-sm font-medium text-muted"><Trans>This customer is archived. Restore it to track time again.</Trans></p>}
                  </div>
                  <div className="flex gap-1">{actions}</div>
                </div>
              )}
            </EditableRecord>

            {selectedProject ? (
              <EditableRecord
                key={selectedProject.id}
                item={selectedProject}
                form={projectForm}
                onUpdate={updateProject}
                onDelete={deleteProject}
                onArchive={archiveProject}
                deleteMessage={({ name: projectName }) => t`Delete ${projectName} and all its time entries?`}
                messages={projectMessages}
                onDeleted={() => setProjectFocusRequest((n) => n + 1)}
              >
                {projectFilter}
              </EditableRecord>
            ) : (
              projectFilter(null)
            )}
            {selectedProject && budgetOf.has(selectedProject.id) && <BudgetStatus status={budgetOf.get(selectedProject.id)} />}
            {selectedProject && <RateHistory rates={rates} />}
            {/* A live region that is always there, so the notice is announced when it appears (aria-live, not role="status": the page has one for the timer) */}
            <div aria-live="polite">
              {sentReports.length > 0 && (
                <div className="rounded-lg border border-line-strong bg-paper p-4 text-sm">
                  <p className="font-medium"><Trans>Already sent reports now show different amounts:</Trans></p>
                  <ul className="mt-1 list-disc pl-5">
                    {sentReports.map(({ year, month }) => (
                      <li key={`${year}-${month}`}>
                        <Link to={reportPath(selectedCustomerId, year, month)} className="font-medium text-accent underline underline-offset-2 hover:text-accent-dark">
                          {rateMonthLabel(i18n, `${year}-${month}`)}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
            {projectMissing && (
              <MissingRecord
                message={t`This project does not exist (any more).`}
                to={trackingPath(selectedCustomerId)}
                linkText={t`Show all projects`}
              />
            )}
            {selectedProjectArchived && !customerArchived && (
              <p className="text-sm font-medium text-muted"><Trans>This project is archived. Restore it to track time again.</Trans></p>
            )}
            <ErrorMessage message={projectError} />
            <ErrorMessage message={archiveError} />
          </>
        ) : (
          <>
            <h1 className="sr-only"><Trans>Time tracking</Trans></h1>
            {customerMissing && (
              <MissingRecord
                message={t`This customer does not exist (any more).`}
                to={trackingPath()}
                linkText={t`Back to Time tracking`}
              />
            )}
            <p className="text-muted"><Trans>Select a customer</Trans></p>
          </>
        )}

        <div className="grid gap-5 xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
          <Timer
            project={selectedProject}
            activeEntry={timer.activeEntry}
            onStart={(description, task, billable) => timer.start(selectedProject, description, selectedCustomer, task, billable)}
            taskSuggestions={tasksOf(entries, selectedProject?.id)}
            onStop={timer.stop}
            error={timer.error}
            busy={timer.busy}
            focusStopRequest={stopFocusRequest}
            archived={selectedProjectArchived}
          />
          {selectedCustomer && (
            <MonthSummary entries={entries} projects={projects} customerId={selectedCustomer.id} rounding={roundingOfEntries(entries)} billing={billing} />
          )}
        </div>

        {/* All entries of the customer, or only those of the selected project */}
        {selectedCustomer && (
          <section aria-labelledby={entriesHeadingId} className={`${ui.card} flex flex-col gap-4`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id={entriesHeadingId} className="text-lg font-semibold"><Trans>Entries for {entriesOf}</Trans></h2>
              <div className="flex flex-wrap items-center gap-2">
                <button onClick={() => openDialog('export')} className={ui.buttonSecondary}>
                  <ArrowDownTrayIcon aria-hidden="true" className="h-4 w-4" />
                  <Trans>Export CSV</Trans>
                </button>
                {trackableProjects.length > 0 && (
                  <button onClick={() => openDialog('entry')} className={ui.buttonSecondary}>
                    <PlusIcon aria-hidden="true" className="h-4 w-4" />
                    <Trans>Add time</Trans>
                  </button>
                )}
              </div>
            </div>
            <ErrorMessage message={entriesError} />
            <SetTaskBar count={bulk.selection.count} done={bulk.done} suggestions={tasksOfAll(entries)} onApply={bulk.apply}
              onClear={bulk.selection.clear} busy={bulk.busy} error={bulk.error} />
            <EntriesList entries={visibleEntries} projects={withCustomerArchive(projects, selectedCustomer)} onUpdate={updateEntry} onDelete={deleteEntry}
              resume={{ onResume: resumeEntry, timerRunning: Boolean(timer.activeEntry), busy: timer.busy, archived: (entry) => archivedProjectIds.has(entry.project_id) }} selection={bulk.selection} />
          </section>
        )}
      </div>

      <Modal title={t`New customer`} open={dialog === 'customer'} onClose={closeDialog}>
        <RecordForm fields={customerFields} initialValues={{ name: '', email: '', rounding: GLOBAL_ROUNDING, billableUnit: GLOBAL_UNIT, reportLanguage: APP_LANGUAGE, address: '', taxId: '' }} validate={validateCustomer} submitLabel={t`Save`}
          onSubmit={addCustomer} onCancel={closeDialog} error={addError} />
      </Modal>
      <Modal title={t`New project`} open={dialog === 'project'} onClose={closeDialog}>
        <RecordForm fields={projectFields} initialValues={{ name: '', hourlyRate: defaultRate == null ? '' : String(defaultRate), budgetHours: '', budgetAmount: '' }} validate={validateProject} submitLabel={t`Save`}
          onSubmit={addProject} onCancel={closeDialog} error={addError} />
      </Modal>
      <Modal title={t`Export CSV`} open={dialog === 'export'} onClose={closeDialog}>
        <ExportForm scope={entriesOf} onSubmit={exportPeriod} onCancel={closeDialog} error={exportError} />
      </Modal>
      <Modal title={t`Add time`} open={dialog === 'entry'} onClose={closeDialog}>
        <EntryForm projects={trackableProjects} projectId={addEntryProjectId} taskSuggestions={tasksOf(entries, addEntryProjectId)} submitLabel={t`Save`}
          onSubmit={addEntry} onCancel={closeDialog} error={addError} />
      </Modal>
    </div>
  )
}

export default TimeTracking
