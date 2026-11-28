import { beforeEach, describe, expect, test, vi } from 'vitest'
import { act, renderWithRouter as render, screen, waitFor, within } from './support/render'
import userEvent from '@testing-library/user-event'
import { useLocation, useNavigate } from 'react-router'
import { axe } from './support/axe'
import App from '@/App'
import { api, ApiError } from '@/api'
import { fromInputs } from '@/entryTime'
import { i18n } from '@/i18n'

vi.mock('@/api', async (importOriginal) => ({
  ...(await importOriginal()),
  api: {
    getCustomers: vi.fn(),
    createCustomer: vi.fn(),
    getActiveEntry: vi.fn(),
    getTasks: vi.fn(),
    getProjects: vi.fn(),
    getCustomerTimeEntries: vi.fn(), getCustomerBilling: vi.fn(), getProjectRates: vi.fn(),
    getMonthlyReport: vi.fn(),
    getReportOverview: vi.fn(),
    deleteProject: vi.fn(),
    stopTimeEntry: vi.fn(),
    createTimeEntry: vi.fn(),
    resumeTimeEntry: vi.fn(),
    setTask: vi.fn(),
    deleteTimeEntry: vi.fn(),
    updateCustomer: vi.fn(),
    deleteCustomer: vi.fn(),
    getDashboard: vi.fn(),
    getSettings: vi.fn(),
    updateSettings: vi.fn(),
    getLogo: vi.fn(),
    searchTimeEntries: vi.fn(),
  },
}))

const running = {
  id: 42, project_id: 7, project_name: 'Website', customer_id: 1, customer_name: 'Muster GmbH', description: null,
  start_time: new Date().toISOString(),
}

// The running timer in the header
const runningTimer = (name = 'Laufender Timer') => screen.findByRole('region', { name })

// Opens the "new customer" dialog and returns it
async function openNewCustomer() {
  await userEvent.click(await screen.findByRole('button', { name: 'Neuer Kunde' }))
  return screen.getByRole('dialog', { name: 'Neuer Kunde' })
}

const emptyDashboard = { entries: [], recent: [], projects: [], lastMonthReports: { month: 8, year: 2026, reports: [] } }

// The app starts on the Dashboard; most tests are about the Time tracking page
async function renderTimeTracking() {
  const result = render(<App />)
  await userEvent.click(await screen.findByRole('link', { name: /^(Zeiterfassung|Time tracking)$/ }))
  return result
}

beforeEach(() => {
  vi.resetAllMocks()
  api.getDashboard.mockResolvedValue(emptyDashboard)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  api.getActiveEntry.mockResolvedValue(null)
  api.getTasks.mockResolvedValue([])
  api.getSettings.mockResolvedValue({})
  api.getLogo.mockRejectedValue(new ApiError(404, 'No logo stored'))
  api.getProjects.mockResolvedValue([{ id: 7, name: 'Website', hourly_rate: '80.00' }])
  api.getCustomerTimeEntries.mockResolvedValue([])
  api.getCustomerBilling.mockResolvedValue({ unit: 0, adjustments: [] })
  api.getProjectRates.mockResolvedValue([])
  api.getReportOverview.mockResolvedValue({ reports: [], total: 0, months: [] })
})

describe('App', () => {
  test('has a logout button in the header that calls onLogout', async () => {
    api.getCustomers.mockResolvedValue([])
    const onLogout = vi.fn()
    render(<App onLogout={onLogout} />)

    await userEvent.click(await screen.findByRole('button', { name: 'Abmelden' }))

    expect(onLogout).toHaveBeenCalledTimes(1)
  })

  test('moves focus to the page content after a login, but not otherwise', async () => {
    api.getCustomers.mockResolvedValue([])
    const first = render(<App onLogout={() => {}} focusOnStart />)
    await screen.findByRole('button', { name: 'Abmelden' })
    await waitFor(() => expect(screen.getByRole('main')).toHaveFocus())
    first.unmount()

    render(<App onLogout={() => {}} />)
    await screen.findByRole('button', { name: 'Abmelden' })
    expect(screen.getByRole('main')).not.toHaveFocus()
  })

  test('shows why logging out failed', async () => {
    api.getCustomers.mockResolvedValue([])
    render(<App onLogout={() => {}} logoutError="Abmelden fehlgeschlagen. Bitte versuche es erneut." />)

    expect(await screen.findByRole('alert')).toHaveTextContent('Abmelden fehlgeschlagen.')
  })

  test('shows an error with a retry button when customers fail to load', async () => {
    api.getCustomers.mockRejectedValue(new ApiError(0, 'unreachable'))
    render(<App />)

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Kunden konnten nicht geladen werden. Der Server ist nicht erreichbar.'
    )
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('loads the customers again on retry', async () => {
    api.getCustomers
      .mockRejectedValueOnce(new ApiError(500, 'boom'))
      .mockResolvedValueOnce([{ id: 1, name: 'Muster GmbH' }])
    render(<App />)

    await userEvent.click(await screen.findByRole('button', { name: 'Erneut versuchen' }))
    await userEvent.click(screen.getByRole('link', { name: 'Zeiterfassung' }))

    expect(await screen.findByRole('button', { name: 'Muster GmbH' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('keeps the typed name and shows an error when adding a customer fails', async () => {
    api.getCustomers.mockResolvedValue([])
    api.createCustomer.mockRejectedValue(new ApiError(500, 'boom'))
    await renderTimeTracking()

    const dialog = await openNewCustomer()
    const input = within(dialog).getByLabelText('Name')
    await userEvent.type(input, 'Muster GmbH')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Kunde konnte nicht angelegt werden.')
    expect(input).toHaveValue('Muster GmbH')
    expect(screen.getByRole('dialog', { name: 'Neuer Kunde' })).toBeInTheDocument()
  })

  test('resumes a running timer after a reload', async () => {
    api.getCustomers.mockResolvedValue([])
    api.getActiveEntry.mockResolvedValue(running)
    await renderTimeTracking()

    expect(await runningTimer()).toHaveTextContent('Website')
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Stop Timer' })).toBeInTheDocument()
  })

  test('after a reload, selects the customer and project of the running timer', async () => {
    api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH' }])
    api.getProjects.mockResolvedValue([{ id: 3, name: 'Andere', hourly_rate: '50.00' }, { id: 7, name: 'Website', hourly_rate: '80.00' }])
    api.getActiveEntry.mockResolvedValue(running)
    await renderTimeTracking()

    expect(await screen.findByRole('heading', { name: 'Einträge für Website' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Website/, pressed: true })).toBeInTheDocument()
    expect(api.getProjects).toHaveBeenCalledWith(1)
  })

  test('keeps focus on the timer button after stopping a resumed timer', async () => {
    api.getCustomers.mockResolvedValue([])
    api.getActiveEntry.mockResolvedValue(running)
    api.stopTimeEntry.mockResolvedValue({ ...running, end_time: new Date().toISOString() })
    await renderTimeTracking()

    await userEvent.click(await screen.findByRole('button', { name: 'Stop' }))

    expect(await screen.findByRole('button', { name: 'Start' })).toHaveFocus()
    expect(screen.getByRole('status')).toHaveTextContent('Timer gestoppt')
    expect(screen.queryByRole('region', { name: 'Laufender Timer' })).not.toBeInTheDocument()
  })

  test('stops the timer from the header on any page, moves focus to the page and announces it', async () => {
    api.getCustomers.mockResolvedValue([])
    api.getActiveEntry.mockResolvedValue(running)
    api.stopTimeEntry.mockResolvedValue({ ...running, end_time: new Date().toISOString() })
    render(<App />)
    await runningTimer()
    await userEvent.click(screen.getByRole('link', { name: 'Berichte' }))

    await userEvent.click(screen.getByRole('button', { name: 'Stop Timer' }))

    expect(api.stopTimeEntry).toHaveBeenCalledWith(42, expect.any(String))
    expect(screen.queryByRole('region', { name: 'Laufender Timer' })).not.toBeInTheDocument()
    expect(screen.getByRole('main')).toHaveFocus()
    expect(screen.getByRole('status')).toHaveTextContent('Timer gestoppt')
  })

  test('starts the timer for the selected project, shows it in the header and reloads the entries', async () => {
    api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH' }])
    api.createTimeEntry.mockResolvedValue({ id: 42, project_id: 7, start_time: new Date().toISOString() })
    await renderTimeTracking()
    await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))
    await userEvent.click(await screen.findByRole('button', { name: /Website/, pressed: false }))

    await userEvent.click(screen.getByRole('button', { name: 'Start' }))

    expect(await runningTimer()).toHaveTextContent('Website · Muster GmbH')
    expect(screen.getByRole('status')).toHaveTextContent('Timer gestartet für Website')
    expect(screen.getByRole('button', { name: /^Muster GmbH\s*, Timer läuft$/, pressed: true })).toBeInTheDocument()
    await waitFor(() => expect(api.getCustomerTimeEntries).toHaveBeenCalledTimes(2))
  })

  describe('Resume on an entry', () => {
    const past = { id: 5, project_id: 7, project_name: 'Website', description: 'Login reparieren', start_time: '2026-09-21T08:00:00Z', end_time: '2026-09-21T09:30:00Z' }

    async function openEntries() {
      api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH' }])
      api.getCustomerTimeEntries.mockResolvedValue([past])
      await renderTimeTracking()
      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))
      return screen.findByRole('button', { name: 'Fortsetzen: Website, Login reparieren' })
    }

    test('runs the same entry on, announces it and moves focus to Stop', async () => {
      api.resumeTimeEntry.mockResolvedValue({ ...past, end_time: null })
      await userEvent.click(await openEntries())

      expect(api.resumeTimeEntry).toHaveBeenCalledWith(5)
      expect(api.createTimeEntry).not.toHaveBeenCalled()
      expect(await runningTimer()).toHaveTextContent('Website · Muster GmbH')
      expect(screen.getByRole('status')).toHaveTextContent('Timer gestartet für Website')
      await waitFor(() => expect(screen.getByRole('button', { name: 'Stop' })).toHaveFocus())
      expect(await screen.findByRole('button', { name: 'Fortsetzen: Website, Login reparieren' })).toHaveAttribute('aria-disabled', 'true')
    })

    test('reloads the entries, so the resumed entry shows as running without buttons', async () => {
      api.resumeTimeEntry.mockResolvedValue({ ...past, end_time: null })
      const button = await openEntries()
      api.getCustomerTimeEntries.mockResolvedValue([{ ...past, end_time: null }])
      await userEvent.click(button)

      await runningTimer()
      await waitFor(() => expect(screen.queryByRole('button', { name: 'Fortsetzen: Website, Login reparieren' })).not.toBeInTheDocument())
      expect(screen.queryByRole('button', { name: /^Eintrag vom .* löschen$/ })).not.toBeInTheDocument()
    })

    test('shows an error and starts nothing when the start fails', async () => {
      api.resumeTimeEntry.mockRejectedValue(new ApiError(500, 'boom'))
      await userEvent.click(await openEntries())

      expect(await screen.findByRole('alert')).toHaveTextContent('Timer konnte nicht fortgesetzt werden.')
      expect(screen.queryByRole('region', { name: 'Laufender Timer' })).not.toBeInTheDocument()
    })

    test('a double click sends one request', async () => {
      api.resumeTimeEntry.mockResolvedValue({ ...past, end_time: null })
      await userEvent.dblClick(await openEntries())

      await runningTimer()
      expect(api.resumeTimeEntry).toHaveBeenCalledTimes(1)
    })
  })

  describe('Resume from the Dashboard and the Entries page', () => {
    const past = { id: 5, project_id: 7, project_name: 'Website', customer_id: 1, customer_name: 'Muster GmbH', description: 'Login reparieren', start_time: '2026-09-21T08:00:00Z', end_time: '2026-09-21T09:30:00Z' }
    const resumed = { ...past, end_time: null }
    const resumeButton = () => screen.findByRole('button', { name: 'Fortsetzen: Website, Login reparieren' })

    beforeEach(() => {
      api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH' }])
      api.getDashboard.mockResolvedValue({ ...emptyDashboard, recent: [past], projects: [{ id: 7, name: 'Website', customer_id: 1, customer_name: 'Muster GmbH', hourly_rate: '80.00' }] })
      api.searchTimeEntries.mockResolvedValue({ entries: [past], total: 1, hours: 1.5, limit: 50, offset: 0 })
    })

    test('on the Dashboard, runs the entry on, shows it in the header, announces it and moves focus to Stop timer', async () => {
      api.resumeTimeEntry.mockResolvedValue(resumed)
      render(<App />)

      await userEvent.click(await resumeButton())

      expect(api.resumeTimeEntry).toHaveBeenCalledWith(5)
      expect(api.createTimeEntry).not.toHaveBeenCalled()
      expect(await runningTimer()).toHaveTextContent('Website · Muster GmbH')
      expect(screen.getByRole('status')).toHaveTextContent('Timer gestartet für Website')
      await waitFor(() => expect(screen.getByRole('button', { name: 'Stop Timer' })).toHaveFocus())
    })

    test('on the Entries page, does the same and loads the results again', async () => {
      api.resumeTimeEntry.mockResolvedValue(resumed)
      api.searchTimeEntries.mockResolvedValueOnce({ entries: [past], total: 1, hours: 1.5, limit: 50, offset: 0 })
      render(<App />)
      await userEvent.click(await screen.findByRole('link', { name: 'Einträge' }))
      api.searchTimeEntries.mockResolvedValue({ entries: [resumed], total: 1, hours: 1.5, limit: 50, offset: 0 })

      await userEvent.click(await resumeButton())

      expect(await runningTimer()).toHaveTextContent('Website · Muster GmbH')
      await waitFor(() => expect(screen.getByRole('button', { name: 'Stop Timer' })).toHaveFocus())
      await waitFor(() => expect(screen.queryByRole('button', { name: /^Fortsetzen/ })).not.toBeInTheDocument())
      expect(api.searchTimeEntries).toHaveBeenCalledTimes(2)
    })

    test('after a failed resume, shows the error and leaves focus alone', async () => {
      api.resumeTimeEntry.mockRejectedValue(new ApiError(500, 'boom'))
      render(<App />)
      await userEvent.click(await screen.findByRole('link', { name: 'Einträge' }))

      const button = await resumeButton()
      await userEvent.click(button)

      expect(await screen.findByRole('alert')).toHaveTextContent('Timer konnte nicht fortgesetzt werden.')
      expect(screen.queryByRole('region', { name: 'Laufender Timer' })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Stop Timer' })).not.toBeInTheDocument()
    })

    test('with another timer running, the Resume button on the Entries page does not call the backend and does not move focus', async () => {
      api.getActiveEntry.mockResolvedValue(running)
      api.resumeTimeEntry.mockRejectedValue(new ApiError(409, 'running'))
      render(<App />)
      await runningTimer()
      await userEvent.click(await screen.findByRole('link', { name: 'Einträge' }))

      const button = await resumeButton()
      await userEvent.click(button)

      expect(api.resumeTimeEntry).not.toHaveBeenCalled()
      expect(screen.getByRole('button', { name: 'Stop Timer' })).not.toHaveFocus()
      expect(button).toHaveAccessibleDescription('Stoppe zuerst den laufenden Timer.')
    })

    test('on the Dashboard, a failed resume shows the error and no timer', async () => {
      api.resumeTimeEntry.mockRejectedValue(new ApiError(409, 'running'))
      render(<App />)

      await userEvent.click(await resumeButton())

      expect(await screen.findByRole('alert')).toHaveTextContent('Es läuft bereits ein Timer.')
      expect(screen.queryByRole('region', { name: 'Laufender Timer' })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Stop Timer' })).not.toBeInTheDocument()
    })

    test('on the Dashboard, shows the error of a failed resume also while the Manual entry tab is open', async () => {
      api.resumeTimeEntry.mockRejectedValue(new ApiError(500, 'boom'))
      render(<App />)
      await userEvent.click(await screen.findByRole('tab', { name: 'Nachtragen' }))

      await userEvent.click(await resumeButton())

      expect(await screen.findByRole('alert')).toHaveTextContent('Timer konnte nicht fortgesetzt werden.')
    })

    test('when another tab already runs a timer (409), shows that timer but leaves focus alone', async () => {
      const other = { id: 77, project_id: 7, project_name: 'Website', customer_id: 1, customer_name: 'Muster GmbH', description: null, start_time: new Date().toISOString() }
      api.resumeTimeEntry.mockRejectedValue(new ApiError(409, 'A timer is already running'))
      api.getActiveEntry.mockResolvedValueOnce(null).mockResolvedValue(other)
      render(<App />)

      const button = await resumeButton()
      await userEvent.click(button)

      expect(await runningTimer()).toHaveTextContent('Website · Muster GmbH')
      expect(screen.getByRole('button', { name: 'Stop Timer' })).not.toHaveFocus()
    })

    test('a later start from another place does not take focus to the header', async () => {
      api.resumeTimeEntry.mockRejectedValue(new ApiError(500, 'boom'))
      api.createTimeEntry.mockResolvedValue({ id: 60, project_id: 7, start_time: new Date().toISOString() })
      render(<App />)
      await userEvent.click(await resumeButton())
      await screen.findByRole('alert')

      await userEvent.click(await screen.findByRole('button', { name: 'Start' }))

      await runningTimer()
      expect(screen.getByRole('button', { name: 'Stop Timer' })).not.toHaveFocus()
    })
  })

  test('the month summary counts the rounded hours and names the rule, while the entry list stays exact', async () => {
    const now = new Date()
    const at = (hour, minute) => new Date(now.getFullYear(), now.getMonth(), 2, hour, minute).toISOString()
    // The rule comes with the entries, from the server that rounded them
    const rule = { minutes: 15, direction: 'up' }
    api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH' }])
    api.getProjects.mockResolvedValue([{ id: 7, name: 'Website', hourly_rate: '95.00' }])
    // 65 min is 1.25 h = 118.75 and 20 min is 0.50 h = 47.50 (billed_* come from the server); exact: 1.42 h in all
    api.getCustomerTimeEntries.mockResolvedValue([
      { id: 1, project_id: 7, project_name: 'Website', description: 'Konzept', start_time: at(9, 0), end_time: at(10, 5), billed_hours: '1.25', billed_amount: '118.75', billed_rule: rule },
      { id: 2, project_id: 7, project_name: 'Website', description: 'Abstimmung', start_time: at(11, 0), end_time: at(11, 20), billed_hours: '0.50', billed_amount: '47.50', billed_rule: rule },
    ])
    await renderTimeTracking()

    await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))

    const summary = within(await screen.findByRole('region', { name: new RegExp(String(now.getFullYear())) }))
    expect(summary.getByText('Stunden diesen Monat').nextElementSibling).toHaveTextContent('1:45 h')
    expect(summary.getByText('Abrechenbarer Betrag').nextElementSibling).toHaveTextContent(/166,25\s€/)
    expect(summary.getByText('Stunden auf Viertelstunden aufgerundet.')).toBeInTheDocument()
    // the entries below show the exact times and total
    expect(screen.getByText('Konzept').closest('tr')).toHaveTextContent('1:05 h')
    expect(screen.getByText('Abstimmung').closest('tr')).toHaveTextContent('0:20 h')
    expect(screen.getByText(/1:25 h gesamt/)).toBeInTheDocument()
  })

  test('the month summary names no rule when there is no rounding', async () => {
    api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH' }])
    api.getSettings.mockResolvedValue({ showAmounts: false, roundingMinutes: 0, roundingDirection: 'up', showRoundingNote: false })
    await renderTimeTracking()

    await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))
    await screen.findByText('Stunden diesen Monat')

    expect(screen.queryByText(/gerundet/)).not.toBeInTheDocument()
  })

  test('the month summary names the rule of its figures even when the settings could not be loaded', async () => {
    const now = new Date()
    const at = (hour, minute) => new Date(now.getFullYear(), now.getMonth(), 2, hour, minute).toISOString()
    api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH' }])
    api.getSettings.mockRejectedValue(new ApiError('down', 0))
    // The figures and the note both come from the entries, so a failed settings request can not separate them
    api.getCustomerTimeEntries.mockResolvedValue([
      { id: 1, project_id: 7, project_name: 'Website', start_time: at(9, 0), end_time: at(10, 5), billed_hours: '1.25', billed_amount: '118.75', billed_rule: { minutes: 30, direction: 'nearest' } },
    ])
    await renderTimeTracking()

    await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))

    expect(await screen.findByText('Stunden diesen Monat')).toBeInTheDocument()
    expect(screen.getByText('Stunden diesen Monat').nextElementSibling).toHaveTextContent('1:15 h')
    expect(screen.getByText('Stunden auf die nächstgelegene halbe Stunde gerundet.')).toBeInTheDocument()
  })

  test('the month summary counts the exact hours and names no rule when the entries are not rounded', async () => {
    const now = new Date()
    api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH' }])
    api.getCustomerTimeEntries.mockResolvedValue([
      { id: 1, project_id: 7, project_name: 'Website', start_time: new Date(now.getFullYear(), now.getMonth(), 2, 9, 0).toISOString(), end_time: new Date(now.getFullYear(), now.getMonth(), 2, 10, 0).toISOString() },
    ])
    await renderTimeTracking()

    await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))

    expect(await screen.findByText('Stunden diesen Monat')).toBeInTheDocument()
    expect(screen.getByText('Stunden diesen Monat').nextElementSibling).toHaveTextContent('1:00 h')
    expect(screen.queryByText(/gerundet/)).not.toBeInTheDocument()
  })

  describe('the address and tax ID of a customer, for invoices', () => {
    const addressLabel = 'Adresse für Rechnungen (optional)'
    const taxIdLabel = 'Steuernummer (optional)'

    test('the form has an address with several lines and a tax ID, both empty at first, with the limits of the backend', async () => {
      api.getCustomers.mockResolvedValue([])
      await renderTimeTracking()
      const dialog = await openNewCustomer()

      const address = within(dialog).getByLabelText(addressLabel)
      expect(address.tagName).toBe('TEXTAREA')
      expect(address).toHaveValue('')
      expect(address).toHaveAttribute('maxlength', '300')
      expect(within(dialog).getByLabelText(taxIdLabel)).toHaveValue('')
      expect(within(dialog).getByLabelText(taxIdLabel)).toHaveAttribute('maxlength', '30')
    })

    test('a new customer is saved with the typed address and tax ID, trimmed', async () => {
      api.getCustomers.mockResolvedValue([])
      api.createCustomer.mockResolvedValue({ id: 2, name: 'Eigen AG' })
      await renderTimeTracking()
      const dialog = await openNewCustomer()

      await userEvent.type(within(dialog).getByLabelText('Name'), 'Eigen AG')
      await userEvent.type(within(dialog).getByLabelText(addressLabel), '  Musterweg 1{Enter}12345 Beispielstadt  ')
      await userEvent.type(within(dialog).getByLabelText(taxIdLabel), ' DE123456789 ')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))

      expect(api.createCustomer).toHaveBeenCalledWith('Eigen AG', '', expect.objectContaining({ address: 'Musterweg 1\n12345 Beispielstadt', taxId: 'DE123456789' }))
    })

    test('spaces only count as empty: null is sent', async () => {
      api.getCustomers.mockResolvedValue([])
      api.createCustomer.mockResolvedValue({ id: 2, name: 'Eigen AG' })
      await renderTimeTracking()
      const dialog = await openNewCustomer()

      await userEvent.type(within(dialog).getByLabelText('Name'), 'Eigen AG')
      await userEvent.type(within(dialog).getByLabelText(addressLabel), '   ')
      await userEvent.type(within(dialog).getByLabelText(taxIdLabel), '  ')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))

      expect(api.createCustomer).toHaveBeenCalledWith('Eigen AG', '', expect.objectContaining({ address: null, taxId: null }))
    })

    test('an address of more than 6 lines is refused next to the field and nothing is sent', async () => {
      api.getCustomers.mockResolvedValue([])
      await renderTimeTracking()
      const dialog = await openNewCustomer()

      await userEvent.type(within(dialog).getByLabelText('Name'), 'Eigen AG')
      await userEvent.type(within(dialog).getByLabelText(addressLabel), '1{Enter}2{Enter}3{Enter}4{Enter}5{Enter}6{Enter}7')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))

      expect(within(dialog).getByText('Verwende höchstens 6 Zeilen.')).toBeInTheDocument()
      expect(within(dialog).getByLabelText(addressLabel)).toHaveAttribute('aria-invalid', 'true')
      expect(api.createCustomer).not.toHaveBeenCalled()
    })

    test('6 lines are fine', async () => {
      api.getCustomers.mockResolvedValue([])
      api.createCustomer.mockResolvedValue({ id: 2, name: 'Eigen AG' })
      await renderTimeTracking()
      const dialog = await openNewCustomer()

      await userEvent.type(within(dialog).getByLabelText('Name'), 'Eigen AG')
      await userEvent.type(within(dialog).getByLabelText(addressLabel), '1{Enter}2{Enter}3{Enter}4{Enter}5{Enter}6')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))

      expect(api.createCustomer).toHaveBeenCalledWith('Eigen AG', '', expect.objectContaining({ address: '1\n2\n3\n4\n5\n6' }))
    })

    test('the customer shows its address, with the lines, and its tax ID', async () => {
      api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH', email: null, address: 'Musterweg 1\n12345 Beispielstadt', tax_id: 'DE123456789' }])
      await renderTimeTracking()

      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))

      const address = await screen.findByText(/Musterweg 1/)
      expect(address).toHaveTextContent('Musterweg 1 12345 Beispielstadt')
      expect(address).toHaveClass('whitespace-pre-line')
      expect(screen.getByText('Steuernummer: DE123456789')).toBeInTheDocument()
    })

    test('a customer without them shows neither', async () => {
      api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH', email: null, address: null, tax_id: null }])
      await renderTimeTracking()

      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))

      await screen.findByRole('heading', { name: 'Muster GmbH' })
      expect(screen.queryByText(/Steuernummer:/)).not.toBeInTheDocument()
    })

    test('the edit form shows them and saves changed ones, and removes one with null', async () => {
      api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH', email: null, address: 'Musterweg 1', tax_id: 'DE1' }])
      api.updateCustomer.mockResolvedValue({ id: 1 })
      await renderTimeTracking()
      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))

      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH bearbeiten' }))
      expect(screen.getByLabelText(addressLabel)).toHaveValue('Musterweg 1')
      expect(screen.getByLabelText(taxIdLabel)).toHaveValue('DE1')
      await userEvent.clear(screen.getByLabelText(addressLabel))
      await userEvent.type(screen.getByLabelText(addressLabel), 'Neuweg 2')
      await userEvent.clear(screen.getByLabelText(taxIdLabel))
      await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))

      expect(api.updateCustomer).toHaveBeenCalledWith(1, 'Muster GmbH', '', expect.objectContaining({ address: 'Neuweg 2', taxId: null }))
    })

    test('a customer without the fields (an older answer) has empty ones in the edit form', async () => {
      api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH', email: null }])
      await renderTimeTracking()
      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))

      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH bearbeiten' }))

      expect(screen.getByLabelText(addressLabel)).toHaveValue('')
      expect(screen.getByLabelText(taxIdLabel)).toHaveValue('')
    })

    test('the edit form refuses too many lines too', async () => {
      api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH', email: null }])
      await renderTimeTracking()
      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))
      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH bearbeiten' }))

      await userEvent.type(screen.getByLabelText(addressLabel), '1{Enter}2{Enter}3{Enter}4{Enter}5{Enter}6{Enter}7')
      await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))

      expect(screen.getByText('Verwende höchstens 6 Zeilen.')).toBeInTheDocument()
      expect(api.updateCustomer).not.toHaveBeenCalled()
    })

    test('a stored address with HTML is shown as text, not as markup', async () => {
      api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH', email: null, address: '<img src=x onerror=alert(1)>\n<b>fett</b>', tax_id: '<i>DE1</i>' }])
      await renderTimeTracking()

      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))

      expect(await screen.findByText(/<b>fett<\/b>/)).toBeInTheDocument()
      expect(screen.getByText('Steuernummer: <i>DE1</i>')).toBeInTheDocument()
      expect(document.querySelector('img[src="x"], b')).toBeNull()
    })

    test('the form with the new fields, and with the lines error, has no accessibility violations', async () => {
      api.getCustomers.mockResolvedValue([])
      await renderTimeTracking()
      const dialog = await openNewCustomer()
      expect(await axe(dialog)).toHaveNoViolations()

      await userEvent.type(within(dialog).getByLabelText('Name'), 'Eigen AG')
      await userEvent.type(within(dialog).getByLabelText(addressLabel), '1{Enter}2{Enter}3{Enter}4{Enter}5{Enter}6{Enter}7')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))

      expect(within(dialog).getByLabelText(addressLabel)).toHaveAccessibleDescription(/höchstens 6 Zeilen/)
      expect(await axe(dialog)).toHaveNoViolations()
    })

    test('the shown address and tax ID have no accessibility violations', async () => {
      api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH', email: null, address: 'Musterweg 1\n12345 Beispielstadt', tax_id: 'DE1' }])
      const { container } = await renderTimeTracking()

      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))
      await screen.findByText('Steuernummer: DE1')

      expect(await axe(container)).toHaveNoViolations()
    })

    test('Escape in the edit form cancels it without saving', async () => {
      api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH', email: null, address: 'Musterweg 1', tax_id: 'DE1' }])
      await renderTimeTracking()
      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))
      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH bearbeiten' }))

      await userEvent.type(screen.getByLabelText(addressLabel), ' geändert{Escape}')

      expect(api.updateCustomer).not.toHaveBeenCalled()
      expect(screen.queryByLabelText(addressLabel)).not.toBeInTheDocument()
      expect(screen.getByText('Musterweg 1')).toBeInTheDocument()
    })
  })

  describe('the report language of a customer', () => {
    const labelOf = 'Berichtssprache'

    test('the form offers the language of the app, German and English, and starts with the language of the app', async () => {
      api.getCustomers.mockResolvedValue([])
      await renderTimeTracking()
      const dialog = await openNewCustomer()

      const select = within(dialog).getByLabelText(labelOf)
      expect(select).toHaveValue('app')
      expect(within(select).getAllByRole('option').map((o) => [o.value, o.textContent])).toEqual([
        ['app', 'Wie die App'], ['de', 'Deutsch'], ['en', 'Englisch'],
      ])
    })

    test('a new customer is saved with the chosen language', async () => {
      api.getCustomers.mockResolvedValue([])
      api.createCustomer.mockResolvedValue({ id: 2, name: 'Eigen AG' })
      await renderTimeTracking()
      const dialog = await openNewCustomer()

      await userEvent.type(within(dialog).getByLabelText('Name'), 'Eigen AG')
      await userEvent.selectOptions(within(dialog).getByLabelText(labelOf), 'en')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))

      expect(api.createCustomer).toHaveBeenCalledWith('Eigen AG', '', { roundingMinutes: null, roundingDirection: null, billableUnitMinutes: null, reportLanguage: 'en', address: null, taxId: null })
    })

    test('a new customer without a choice uses the language of the app (null)', async () => {
      api.getCustomers.mockResolvedValue([])
      api.createCustomer.mockResolvedValue({ id: 2, name: 'Eigen AG' })
      await renderTimeTracking()
      const dialog = await openNewCustomer()

      await userEvent.type(within(dialog).getByLabelText('Name'), 'Eigen AG')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))

      expect(api.createCustomer).toHaveBeenCalledWith('Eigen AG', '', expect.objectContaining({ reportLanguage: null }))
    })

    test('the edit form shows the language of the customer and saves a changed one', async () => {
      api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH', email: null, report_language: 'de' }])
      api.updateCustomer.mockResolvedValue({ id: 1 })
      await renderTimeTracking()
      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))

      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH bearbeiten' }))
      expect(screen.getByLabelText(labelOf)).toHaveValue('de')
      await userEvent.selectOptions(screen.getByLabelText(labelOf), 'en')
      await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))

      expect(api.updateCustomer).toHaveBeenCalledWith(1, 'Muster GmbH', '', expect.objectContaining({ reportLanguage: 'en' }))
    })

    test('the edit form can go back to the language of the app', async () => {
      api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH', email: null, report_language: 'en' }])
      api.updateCustomer.mockResolvedValue({ id: 1 })
      await renderTimeTracking()
      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))

      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH bearbeiten' }))
      await userEvent.selectOptions(screen.getByLabelText(labelOf), 'app')
      await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))

      expect(api.updateCustomer).toHaveBeenCalledWith(1, 'Muster GmbH', '', expect.objectContaining({ reportLanguage: null }))
    })

    test('a customer without the field (an older answer) shows the language of the app', async () => {
      api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH', email: null }])
      await renderTimeTracking()
      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))

      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH bearbeiten' }))

      expect(screen.getByLabelText(labelOf)).toHaveValue('app')
    })

    test('changing only the language does not reload the entries (the rounding is unchanged)', async () => {
      api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH', email: null, report_language: null }])
      api.updateCustomer.mockResolvedValue({ id: 1 })
      await renderTimeTracking()
      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))
      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH bearbeiten' }))
      const loads = api.getCustomerTimeEntries.mock.calls.length

      await userEvent.selectOptions(screen.getByLabelText(labelOf), 'en')
      await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))
      await waitFor(() => expect(api.updateCustomer).toHaveBeenCalled())

      expect(api.getCustomerTimeEntries.mock.calls.length).toBe(loads)
    })
  })

  describe('the rounding rule of a customer', () => {
    const labelOf = 'Rundung'

    test('a new customer uses the global setting unless a rule is chosen', async () => {
      api.getCustomers.mockResolvedValue([])
      api.createCustomer.mockResolvedValue({ id: 2, name: 'Eigen AG' })
      await renderTimeTracking()
      const dialog = await openNewCustomer()

      expect(within(dialog).getByLabelText(labelOf)).toHaveValue('global')
      await userEvent.type(within(dialog).getByLabelText('Name'), 'Eigen AG')
      await userEvent.selectOptions(within(dialog).getByLabelText(labelOf), 'Viertelstunde (15 Minuten), Auf- oder abrunden (nächstgelegene Stufe)')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))

      expect(api.createCustomer).toHaveBeenCalledWith('Eigen AG', '', { roundingMinutes: 15, roundingDirection: 'nearest', billableUnitMinutes: null, reportLanguage: null, address: null, taxId: null })
    })

    test('offers the global setting, no rounding and every step in both directions', async () => {
      api.getCustomers.mockResolvedValue([])
      await renderTimeTracking()
      const dialog = await openNewCustomer()

      const options = within(within(dialog).getByLabelText(labelOf)).getAllByRole('option')

      expect(options).toHaveLength(2 + 5 * 2)
      expect(options.slice(0, 4).map((o) => o.textContent)).toEqual([
        'Globale Einstellung verwenden', 'Keine Rundung', '5 Minuten, Aufrunden', '5 Minuten, Auf- oder abrunden (nächstgelegene Stufe)',
      ])
      expect(options.map((o) => o.value)).toEqual(['global', 'none', '5-up', '5-nearest', '10-up', '10-nearest', '15-up', '15-nearest', '30-up', '30-nearest', '60-up', '60-nearest'])
    })

    test('the edit form shows the customer\'s rule and saves a changed one', async () => {
      api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH', email: null, rounding_minutes: 30, rounding_direction: 'up' }])
      api.updateCustomer.mockResolvedValue({ id: 1 })
      await renderTimeTracking()
      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))

      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH bearbeiten' }))
      expect(screen.getByLabelText(labelOf)).toHaveValue('30-up')
      await userEvent.selectOptions(screen.getByLabelText(labelOf), 'none')
      await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))

      expect(api.updateCustomer).toHaveBeenCalledWith(1, 'Muster GmbH', '', { roundingMinutes: 0, roundingDirection: 'up', billableUnitMinutes: null, reportLanguage: null, address: null, taxId: null })
    })

    test('a changed rule loads the customer\'s entries again, so the month summary follows it; an unchanged rule does not', async () => {
      const now = new Date()
      const at = (hour, minute) => new Date(now.getFullYear(), now.getMonth(), 2, hour, minute).toISOString()
      const entry = (extra) => ({ id: 1, project_id: 7, project_name: 'Website', description: 'Konzept', start_time: at(9, 0), end_time: at(10, 5), ...extra })
      api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH', rounding_minutes: 15, rounding_direction: 'up' }])
      api.getCustomerTimeEntries
        .mockResolvedValueOnce([entry({ billed_hours: '1.25', billed_amount: '118.75', billed_rule: { minutes: 15, direction: 'up' } })])
        .mockResolvedValue([entry({ billed_hours: '2.00', billed_amount: '190.00', billed_rule: { minutes: 60, direction: 'up' } })])
      api.updateCustomer.mockResolvedValue({ id: 1 })
      await renderTimeTracking()
      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))
      expect(await screen.findByText('Stunden auf Viertelstunden aufgerundet.')).toBeInTheDocument()
      expect(screen.getByText('Stunden diesen Monat').nextElementSibling).toHaveTextContent('1:15 h')
      expect(api.getCustomerTimeEntries).toHaveBeenCalledTimes(1)

      // the rule stays: no new load
      await userEvent.click(screen.getByRole('button', { name: 'Muster GmbH bearbeiten' }))
      await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))
      await waitFor(() => expect(api.updateCustomer).toHaveBeenCalledTimes(1))
      await screen.findByRole('button', { name: 'Muster GmbH bearbeiten' })
      expect(api.getCustomerTimeEntries).toHaveBeenCalledTimes(1)

      // the rule changes: the entries are loaded again and the summary shows the new rounding
      await userEvent.click(screen.getByRole('button', { name: 'Muster GmbH bearbeiten' }))
      await userEvent.selectOptions(screen.getByLabelText('Rundung'), '60-up')
      await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))

      expect(await screen.findByText('Stunden auf volle Stunden aufgerundet.')).toBeInTheDocument()
      expect(screen.getByText('Stunden diesen Monat').nextElementSibling).toHaveTextContent('2:00 h')
      expect(api.getCustomerTimeEntries).toHaveBeenCalledTimes(2)
    })

    test('the edit form can go back to the global setting', async () => {
      api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH', rounding_minutes: 60, rounding_direction: 'nearest' }])
      api.updateCustomer.mockResolvedValue({ id: 1 })
      await renderTimeTracking()
      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))

      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH bearbeiten' }))
      await userEvent.selectOptions(screen.getByLabelText(labelOf), 'global')
      await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))

      expect(api.updateCustomer).toHaveBeenCalledWith(1, 'Muster GmbH', '', { roundingMinutes: null, roundingDirection: null, billableUnitMinutes: null, reportLanguage: null, address: null, taxId: null })
    })

    test('a failed save keeps the dialog with the chosen rule, shows the error and sends nothing twice', async () => {
      api.getCustomers.mockResolvedValue([])
      api.createCustomer.mockRejectedValueOnce(new ApiError('Server error', 500))
      await renderTimeTracking()
      const dialog = await openNewCustomer()

      await userEvent.type(within(dialog).getByLabelText('Name'), 'Eigen AG')
      await userEvent.selectOptions(within(dialog).getByLabelText(labelOf), '60-up')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))

      expect(await within(dialog).findByRole('alert')).toHaveTextContent('Kunde konnte nicht angelegt werden.')
      expect(within(dialog).getByLabelText(labelOf)).toHaveValue('60-up')
      expect(api.createCustomer).toHaveBeenCalledTimes(1)
    })

    test('the select is reached with Tab after name and email (jsdom cannot open a native select), and Escape closes the dialog without saving', async () => {
      api.getCustomers.mockResolvedValue([])
      await renderTimeTracking()
      const dialog = await openNewCustomer()
      const select = within(dialog).getByLabelText(labelOf)

      within(dialog).getByLabelText('Name').focus()
      await userEvent.tab()
      await userEvent.tab()
      expect(select).toHaveFocus()
      await userEvent.keyboard('{Escape}')

      expect(api.createCustomer).not.toHaveBeenCalled()
      expect(screen.getByRole('button', { name: 'Neuer Kunde' })).toHaveFocus()
    })

    test('the select of the new customer dialog has no accessibility violations, in German and English', async () => {
      api.getCustomers.mockResolvedValue([])
      const { container, unmount } = await renderTimeTracking()
      await openNewCustomer()
      expect(await axe(container)).toHaveNoViolations()
      unmount()

      i18n.activate('en')
      const english = await renderTimeTracking()
      await userEvent.click(await screen.findByRole('button', { name: 'New customer' }))
      expect(within(screen.getByRole('dialog', { name: 'New customer' })).getByLabelText('Rounding')).toHaveValue('global')
      expect(await axe(english.container)).toHaveNoViolations()
    })

    test('a failed update of the rule shows the error and does not load the entries again', async () => {
      api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH', rounding_minutes: 15, rounding_direction: 'up' }])
      api.updateCustomer.mockRejectedValue(new ApiError('Server error', 500))
      await renderTimeTracking()
      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))
      await waitFor(() => expect(api.getCustomerTimeEntries).toHaveBeenCalledTimes(1))

      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH bearbeiten' }))
      await userEvent.selectOptions(screen.getByLabelText(labelOf), '60-up')
      await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))

      expect(await screen.findByRole('alert')).toBeInTheDocument()
      expect(api.getCustomerTimeEntries).toHaveBeenCalledTimes(1)
      expect(screen.getByLabelText(labelOf)).toHaveValue('60-up')
    })

    test('a customer with an own rule can be deleted', async () => {
      api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH', rounding_minutes: 15, rounding_direction: 'up' }])
      api.deleteCustomer.mockResolvedValue({})
      await renderTimeTracking()
      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))

      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH löschen' }))
      await userEvent.click(screen.getByRole('button', { name: /^(Löschen|Ja, löschen)/ }))

      await waitFor(() => expect(api.deleteCustomer).toHaveBeenCalledWith(1))
    })

    test('the header follows a language switch', async () => {
      api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH', rounding_minutes: 30, rounding_direction: 'nearest' }])
      await renderTimeTracking()
      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))
      expect(await screen.findByText('Rundung: Halbe Stunde (30 Minuten), Auf- oder abrunden (nächstgelegene Stufe)')).toBeInTheDocument()

      act(() => { i18n.activate('en') })

      expect(await screen.findByText('Rounding: Half hour (30 minutes), To the nearest')).toBeInTheDocument()
    })

    test('the customer\'s header names an own rule, and shows nothing for the global setting', async () => {
      api.getCustomers.mockResolvedValue([
        { id: 1, name: 'Muster GmbH', rounding_minutes: 15, rounding_direction: 'up' },
        { id: 2, name: 'Global AG', rounding_minutes: null, rounding_direction: null },
        { id: 3, name: 'Exakt AG', rounding_minutes: 0, rounding_direction: 'up' },
      ])
      await renderTimeTracking()

      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))
      expect(await screen.findByText('Rundung: Viertelstunde (15 Minuten), Aufrunden')).toBeInTheDocument()

      await userEvent.click(screen.getByRole('button', { name: 'Global AG' }))
      await screen.findByRole('heading', { level: 1, name: 'Global AG' })
      expect(screen.queryByText(/^Rundung:/)).not.toBeInTheDocument()

      await userEvent.click(screen.getByRole('button', { name: 'Exakt AG' }))
      expect(await screen.findByText('Rundung: Keine Rundung')).toBeInTheDocument()
    })
  })

  describe('the smallest billable unit of a customer', () => {
    const labelOf = 'Kleinste abrechenbare Einheit'
    const created = (unit) => ({ roundingMinutes: null, roundingDirection: null, billableUnitMinutes: unit, reportLanguage: null, address: null, taxId: null })

    test('is offered after the rounding with the global setting first, and a new customer starts on it', async () => {
      api.getCustomers.mockResolvedValue([])
      await renderTimeTracking()
      const dialog = await openNewCustomer()

      const select = within(dialog).getByLabelText(labelOf)

      expect(select).toHaveValue('global')
      expect(within(select).getAllByRole('option').map((o) => [o.value, o.textContent])).toEqual([
        ['global', 'Globale Einstellung verwenden'], ['0', 'Kein Minimum'], ['30', 'Halbe Stunde (0,5 Stunden)'], ['60', '1 Stunde'],
      ])
      const fields = within(dialog).getAllByRole('combobox').map((field) => field.id)
      expect(fields.indexOf(select.id)).toBe(fields.indexOf(within(dialog).getByLabelText('Rundung').id) + 1)
    })

    test.each([['Halbe Stunde (0,5 Stunden)', 30], ['1 Stunde', 60], ['Kein Minimum', 0], ['Globale Einstellung verwenden', null]])('a new customer saves %s as %s', async (label, minutes) => {
      api.getCustomers.mockResolvedValue([])
      api.createCustomer.mockResolvedValue({ id: 2, name: 'Eigen AG' })
      await renderTimeTracking()
      const dialog = await openNewCustomer()

      await userEvent.type(within(dialog).getByLabelText('Name'), 'Eigen AG')
      await userEvent.selectOptions(within(dialog).getByLabelText(labelOf), label)
      await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))

      expect(api.createCustomer).toHaveBeenCalledWith('Eigen AG', '', created(minutes))
    })

    test.each([[30, '30'], [0, '0'], [null, 'global']])('the edit form shows the stored unit %s as %s', async (stored, value) => {
      api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH', email: null, billable_unit_minutes: stored }])
      await renderTimeTracking()
      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))

      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH bearbeiten' }))

      expect(screen.getByLabelText(labelOf)).toHaveValue(value)
    })

    test('the edit form saves a changed unit, and the global setting again with null', async () => {
      api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH', email: null, billable_unit_minutes: 30 }])
      api.updateCustomer.mockResolvedValue({ id: 1 })
      await renderTimeTracking()
      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))

      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH bearbeiten' }))
      await userEvent.selectOptions(screen.getByLabelText(labelOf), '60')
      await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))
      expect(api.updateCustomer).toHaveBeenLastCalledWith(1, 'Muster GmbH', '', created(60))

      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH bearbeiten' }))
      await userEvent.selectOptions(screen.getByLabelText(labelOf), 'global')
      await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))
      expect(api.updateCustomer).toHaveBeenLastCalledWith(1, 'Muster GmbH', '', created(null))
    })

    test('an unchanged form sends the stored unit again, also 0', async () => {
      api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH', email: null, billable_unit_minutes: 0 }])
      api.updateCustomer.mockResolvedValue({ id: 1 })
      await renderTimeTracking()
      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))

      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH bearbeiten' }))
      await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))

      expect(api.updateCustomer).toHaveBeenCalledWith(1, 'Muster GmbH', '', created(0))
    })

    test('a failed save keeps the form with the chosen unit and shows the error', async () => {
      api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH', billable_unit_minutes: null }])
      api.updateCustomer.mockRejectedValue(new ApiError('Server error', 500))
      await renderTimeTracking()
      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))

      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH bearbeiten' }))
      await userEvent.selectOptions(screen.getByLabelText(labelOf), '30')
      await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))

      expect(await screen.findByRole('alert')).toBeInTheDocument()
      expect(screen.getByLabelText(labelOf)).toHaveValue('30')
    })

    test('the line under the name shows an own unit only (also "no minimum"), not the global setting', async () => {
      api.getCustomers.mockResolvedValue([
        { id: 1, name: 'Muster GmbH', billable_unit_minutes: 60 },
        { id: 2, name: 'Global AG', billable_unit_minutes: null },
        { id: 3, name: 'Exakt AG', billable_unit_minutes: 0 },
      ])
      await renderTimeTracking()

      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))
      expect(await screen.findByText('Abrechenbare Einheit: 1 Stunde')).toBeInTheDocument()

      await userEvent.click(screen.getByRole('button', { name: 'Global AG' }))
      await screen.findByRole('heading', { level: 1, name: 'Global AG' })
      expect(screen.queryByText(/^Abrechenbare Einheit:/)).not.toBeInTheDocument()

      await userEvent.click(screen.getByRole('button', { name: 'Exakt AG' }))
      expect(await screen.findByText('Abrechenbare Einheit: Kein Minimum')).toBeInTheDocument()
    })

    test('the line and the select follow a language switch', async () => {
      api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH', billable_unit_minutes: 30 }])
      await renderTimeTracking()
      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))
      expect(await screen.findByText('Abrechenbare Einheit: Halbe Stunde (0,5 Stunden)')).toBeInTheDocument()

      act(() => { i18n.activate('en') })

      expect(await screen.findByText('Billable unit: Half hour (0.5 hours)')).toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'Edit Muster GmbH' }))
      expect(screen.getByLabelText('Smallest billable unit')).toHaveValue('30')
      expect(within(screen.getByLabelText('Smallest billable unit')).getByRole('option', { name: 'Use the global setting' })).toBeInTheDocument()
    })

    test('the edit form has no accessibility violations, in German and English', async () => {
      api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH', billable_unit_minutes: 30 }])
      const { container } = await renderTimeTracking()
      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))
      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH bearbeiten' }))
      expect(await axe(container)).toHaveNoViolations()

      act(() => { i18n.activate('en') })
      expect(await screen.findByLabelText('Smallest billable unit')).toBeInTheDocument()
      expect(await axe(container)).toHaveNoViolations()
    })
  })

  test('opens the report of the selected customer from the month summary', async () => {
    api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH' }])
    api.getMonthlyReport.mockResolvedValue({ entries: [], totalHours: '0.00' })
    await renderTimeTracking()
    await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))

    await userEvent.click(await screen.findByRole('link', { name: 'Bericht öffnen' }))

    expect(screen.getByRole('link', { name: 'Berichte' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByLabelText('Kunde')).toHaveValue('1')
    expect(api.getMonthlyReport).toHaveBeenCalledWith(1, new Date().getMonth() + 1, new Date().getFullYear(), false, false)
  })

  test('keeps the running timer when switching pages', async () => {
    api.getCustomers.mockResolvedValue([])
    api.getActiveEntry.mockResolvedValue(running)
    render(<App />)
    await runningTimer()

    await userEvent.click(screen.getByRole('link', { name: 'Berichte' }))
    expect(await runningTimer()).toHaveTextContent('Website')

    await userEvent.click(screen.getByRole('link', { name: 'Zeiterfassung' }))
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument()
    expect(api.getActiveEntry).toHaveBeenCalledTimes(1)
  })

  test('keeps the selected customer after adding another one', async () => {
    api.getCustomers
      .mockResolvedValueOnce([{ id: 1, name: 'Muster GmbH' }])
      .mockResolvedValueOnce([{ id: 1, name: 'Muster GmbH' }, { id: 2, name: 'Neu AG' }])
    api.createCustomer.mockResolvedValue({ id: 2, name: 'Neu AG' })
    await renderTimeTracking()

    await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))
    await userEvent.click(await screen.findByRole('button', { name: /Website/, pressed: false }))
    expect(screen.getByRole('button', { name: /Website/, pressed: true })).toBeInTheDocument()

    const dialog = await openNewCustomer()
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Neu AG')
    await userEvent.type(within(dialog).getByLabelText('E-Mail (optional)'), 'info@neu.de')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))

    expect(api.createCustomer).toHaveBeenCalledWith('Neu AG', 'info@neu.de', { roundingMinutes: null, roundingDirection: null, billableUnitMinutes: null, reportLanguage: null, address: null, taxId: null })
    expect(await screen.findByRole('button', { name: 'Neu AG', pressed: false })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Neuer Kunde' })).toHaveFocus()
    expect(screen.getByRole('button', { name: /Website/, pressed: true })).toBeInTheDocument()
  })

  test('has no detectable accessibility violations on the Dashboard with a running timer', async () => {
    api.getCustomers.mockResolvedValue([])
    api.getActiveEntry.mockResolvedValue(running)
    render(<App />)
    await runningTimer()
    await screen.findByRole('heading', { name: 'Zeit erfassen' })

    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('switches to English without a reload and keeps the running timer and typed text', async () => {
    api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH' }])
    api.getActiveEntry.mockResolvedValue(running)
    await renderTimeTracking()
    await runningTimer()
    // typed into an inline edit form: while a modal dialog is open, the page behind it can't be used
    await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH bearbeiten' }))
    const name = screen.getByLabelText('Name')
    await userEvent.type(name, ' AG')

    await userEvent.click(screen.getByRole('button', { name: 'English' }))

    expect(await runningTimer('Running timer')).toHaveTextContent('Website')
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Edit customer' })).toBeInTheDocument()
    expect(screen.getByLabelText('Name')).toHaveValue('Muster GmbH AG')
    expect(screen.getByRole('link', { name: 'Reports' })).toBeInTheDocument()
    expect(document.documentElement.lang).toBe('en')
    expect(api.getActiveEntry).toHaveBeenCalledTimes(1)
    expect(api.getCustomers).toHaveBeenCalledTimes(1)
  })

  test('starts on the Dashboard and names the pages in both languages', async () => {
    api.getCustomers.mockResolvedValue([])
    render(<App />)

    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('navigation').textContent).toBe('DashboardZeiterfassungEinträgeBerichteRechnungenEinstellungen')
    expect(api.getDashboard).toHaveBeenCalledTimes(1)

    await userEvent.click(screen.getByRole('link', { name: 'Zeiterfassung' }))
    expect(screen.getByRole('heading', { level: 1, name: 'Zeiterfassung' })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'English' }))
    expect(screen.getByRole('heading', { level: 1, name: 'Time tracking' })).toBeInTheDocument()
    expect(screen.getByRole('navigation').textContent).toBe('DashboardTime trackingEntriesReportsInvoicesSettings')
  })

  test('the Entries page searches all customers and opens a result on the Time tracking page', async () => {
    api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH' }])
    api.getProjects.mockResolvedValue([{ id: 7, name: 'Website', hourly_rate: '80.00' }])
    api.searchTimeEntries.mockResolvedValue({
      entries: [{ id: 5, customer_id: 1, customer_name: 'Muster GmbH', project_id: 7, project_name: 'Website', description: 'Konzept',
        start_time: '2026-09-21T08:00:00Z', end_time: '2026-09-21T09:00:00Z' }],
      total: 1, hours: 1, limit: 50, offset: 0,
    })
    render(<App />)

    await userEvent.click(await screen.findByRole('link', { name: 'Einträge' }))
    expect(screen.getByRole('link', { name: 'Einträge' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('heading', { level: 1, name: 'Einträge' })).toBeInTheDocument()

    await userEvent.click(await screen.findByRole('link', { name: /^Öffnen\s+in Zeiterfassung/ }))

    expect(screen.getByRole('link', { name: 'Zeiterfassung' })).toHaveAttribute('aria-current', 'page')
    expect(await screen.findByRole('heading', { name: 'Einträge für Website' })).toBeInTheDocument()
  })

  test('selecting a recent entry on the Dashboard opens its customer and project on the Time tracking page', async () => {
    api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH' }])
    api.getProjects.mockResolvedValue([{ id: 3, name: 'App', hourly_rate: '50.00' }, { id: 7, name: 'Website', hourly_rate: '80.00' }])
    api.getDashboard.mockResolvedValue({
      ...emptyDashboard,
      recent: [{ id: 5, customer_id: 1, customer_name: 'Muster GmbH', project_id: 7, project_name: 'Website', description: 'Konzept',
        start_time: '2026-09-21T08:00:00Z', end_time: '2026-09-21T09:00:00Z' }],
    })
    render(<App />)

    await userEvent.click(await screen.findByRole('link', { name: /Konzept/ }))

    expect(screen.getByRole('link', { name: 'Zeiterfassung' })).toHaveAttribute('aria-current', 'page')
    expect(await screen.findByRole('heading', { name: 'Einträge für Website' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Muster GmbH', pressed: true })).toBeInTheDocument()
  })

  test('opens last month\'s report of a customer from the Dashboard', async () => {
    api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH' }])
    api.getMonthlyReport.mockResolvedValue({ entries: [], totalHours: '0.00', status: 'draft' })
    api.getDashboard.mockResolvedValue({
      ...emptyDashboard,
      lastMonthReports: { month: 8, year: 2026, reports: [{ customer_id: 1, customer_name: 'Muster GmbH', status: 'ready' }] },
    })
    render(<App />)

    await userEvent.click(await screen.findByRole('link', { name: 'Abrechnung für Muster GmbH öffnen' }))

    expect(screen.getByRole('link', { name: 'Berichte' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByLabelText('Kunde')).toHaveValue('1')
    expect(api.getMonthlyReport).toHaveBeenCalledWith(1, 8, 2026, false, false)
  })

  test('an error that is already shown follows the language switch', async () => {
    api.getCustomers.mockRejectedValue(new ApiError(0, 'unreachable'))
    render(<App />)
    await screen.findByRole('alert')

    await userEvent.click(screen.getByRole('button', { name: 'English' }))

    expect(screen.getByRole('alert')).toHaveTextContent('Customers could not be loaded. The server is not reachable.')
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })

  test('starts in the stored language', async () => {
    window.localStorage.setItem('language', 'en')
    const { detectLocale, activateLocale } = await import('@/i18n')
    activateLocale(detectLocale())
    api.getCustomers.mockResolvedValue([])
    await renderTimeTracking()

    expect(await screen.findByRole('heading', { name: 'Customers' })).toBeInTheDocument()
  })

  test('adds time manually, for the first project when none is selected, and shows it in the list', async () => {
    const added = { id: 9, project_id: 7, start_time: fromInputs('2026-09-21', '08:00'), end_time: fromInputs('2026-09-21', '09:30'), description: 'Nachgetragen' }
    api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH' }])
    api.getCustomerTimeEntries.mockResolvedValueOnce([]).mockResolvedValueOnce([added])
    api.createTimeEntry.mockResolvedValue(added)
    await renderTimeTracking()
    await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))

    await userEvent.click(await screen.findByRole('button', { name: 'Zeit nachtragen' }))
    const form = screen.getByRole('dialog', { name: 'Zeit nachtragen' })
    await userEvent.clear(within(form).getByLabelText('Datum'))
    await userEvent.type(within(form).getByLabelText('Datum'), '2026-09-21')
    await userEvent.type(within(form).getByLabelText('Start'), '08:00')
    await userEvent.type(within(form).getByLabelText('Ende'), '09:30')
    await userEvent.type(within(form).getByLabelText('Beschreibung (optional)'), 'Nachgetragen')
    expect(within(form).getByLabelText('Projekt')).toHaveValue('7')
    await userEvent.click(within(form).getByRole('button', { name: 'Speichern' }))

    expect(api.createTimeEntry).toHaveBeenCalledWith(7, fromInputs('2026-09-21', '08:00'), 'Nachgetragen', fromInputs('2026-09-21', '09:30'), '', true)
    expect(await screen.findByText('Nachgetragen')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Zeit nachtragen' })).toHaveFocus()
  })

  test('starts the timer with the typed task, and offers the tasks of the project from its entries', async () => {
    const earlier = { id: 5, project_id: 7, start_time: '2026-09-20T08:00:00Z', end_time: '2026-09-20T09:00:00Z', description: null, task: 'Fix login' }
    api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH' }])
    api.getCustomerTimeEntries.mockResolvedValue([earlier])
    api.createTimeEntry.mockResolvedValue({ id: 42, project_id: 7, task: 'Review', start_time: new Date().toISOString() })
    await renderTimeTracking()
    await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))
    await userEvent.click(await screen.findByRole('button', { name: /Website/, pressed: false }))

    const field = screen.getByLabelText('Aufgabe (optional)')
    expect([...field.list.options].map((option) => option.value)).toEqual(['Fix login'])
    await userEvent.type(field, 'Review')
    await userEvent.click(screen.getByRole('button', { name: 'Start' }))

    expect(api.createTimeEntry).toHaveBeenCalledWith(7, expect.any(String), '', undefined, 'Review', true)
    expect(await runningTimer()).toHaveTextContent('Review')
  })

  test('sets the task of the selected entries, reloads them, announces it and puts the focus on the status', async () => {
    const entries = [
      { id: 5, project_id: 7, start_time: '2026-09-20T08:00:00Z', end_time: '2026-09-20T09:00:00Z', description: 'Fehler gefunden', task: null },
      { id: 6, project_id: 7, start_time: '2026-09-21T08:00:00Z', end_time: '2026-09-21T08:30:00Z', description: 'Tests', task: null },
      { id: 7, project_id: 7, start_time: '2026-09-22T08:00:00Z', end_time: '2026-09-22T09:30:00Z', description: 'Konzept', task: 'Konzept' },
    ]
    api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH' }])
    api.getCustomerTimeEntries.mockResolvedValueOnce(entries).mockResolvedValue(entries.map((e) => (e.id === 7 ? e : { ...e, task: 'Fix login' })))
    api.setTask.mockResolvedValue({ updated: 2 })
    await renderTimeTracking()
    await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))
    await screen.findByText('Fehler gefunden')

    await userEvent.click(screen.getByRole('checkbox', { name: /^Auswählen: Website.*Fehler gefunden$/ }))
    await userEvent.click(screen.getByRole('checkbox', { name: /^Auswählen: Website.*Tests$/ }))
    expect(screen.getByText('2 Einträge ausgewählt')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Aufgabe setzen' }))
    await userEvent.type(screen.getByLabelText('Aufgabe'), 'Fix login')
    await userEvent.click(screen.getByRole('button', { name: 'Übernehmen' }))

    await waitFor(() => expect(api.setTask).toHaveBeenCalledWith([5, 6], 'Fix login'))
    const message = await screen.findByText('Aufgabe für 2 Einträge geändert.')
    expect(message).toHaveFocus()
    expect(await screen.findAllByText('Fix login')).not.toHaveLength(0)
    expect(screen.queryByText('2 Einträge ausgewählt')).not.toBeInTheDocument()
  })

  test('the selection is gone when another project is selected', async () => {
    const entries = [{ id: 5, project_id: 7, start_time: '2026-09-20T08:00:00Z', end_time: '2026-09-20T09:00:00Z', description: 'Fehler gefunden', task: null }]
    api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH' }])
    api.getCustomerTimeEntries.mockResolvedValue(entries)
    await renderTimeTracking()
    await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))
    await userEvent.click(await screen.findByRole('button', { name: /Website/, pressed: false }))
    await userEvent.click(await screen.findByRole('checkbox', { name: /^Auswählen: Website.*Fehler gefunden$/ }))
    expect(screen.getByText('1 Eintrag ausgewählt')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /Alle Projekte/ }))

    expect(screen.queryByText('1 Eintrag ausgewählt')).not.toBeInTheDocument()
  })

  test('an entry that is deleted drops out of the selection, and the rest is sent', async () => {
    const entries = [
      { id: 5, project_id: 7, start_time: '2026-09-20T08:00:00Z', end_time: '2026-09-20T09:00:00Z', description: 'Fehler gefunden', task: null },
      { id: 6, project_id: 7, start_time: '2026-09-21T08:00:00Z', end_time: '2026-09-21T08:30:00Z', description: 'Tests', task: null },
    ]
    api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH' }])
    api.getCustomerTimeEntries.mockResolvedValueOnce(entries).mockResolvedValue([entries[1]])
    api.deleteTimeEntry.mockResolvedValue({ id: 5 })
    api.setTask.mockResolvedValue({ updated: 1 })
    await renderTimeTracking()
    await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))
    await screen.findByText('Fehler gefunden')
    await userEvent.click(screen.getByRole('checkbox', { name: /^Auswählen: Website.*Fehler gefunden$/ }))
    await userEvent.click(screen.getByRole('checkbox', { name: /^Auswählen: Website.*Tests$/ }))
    expect(screen.getByText('2 Einträge ausgewählt')).toBeInTheDocument()

    await userEvent.click(screen.getAllByRole('button', { name: /^Eintrag vom .* löschen$/ })[0])
    await userEvent.click(screen.getByRole('button', { name: 'Löschen' }))

    expect(await screen.findByText('1 Eintrag ausgewählt')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Aufgabe setzen' }))
    await userEvent.click(screen.getByRole('button', { name: 'Übernehmen' }))
    await waitFor(() => expect(api.setTask).toHaveBeenCalledWith([6], ''))
  })

  test('adds time manually with a task, and the form offers the earlier tasks', async () => {
    const earlier = { id: 5, project_id: 7, start_time: '2026-09-20T08:00:00Z', end_time: '2026-09-20T09:00:00Z', description: null, task: 'Fix login' }
    api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH' }])
    api.getCustomerTimeEntries.mockResolvedValue([earlier])
    api.createTimeEntry.mockResolvedValue({ id: 9 })
    await renderTimeTracking()
    await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))

    await userEvent.click(await screen.findByRole('button', { name: 'Zeit nachtragen' }))
    const form = screen.getByRole('dialog', { name: 'Zeit nachtragen' })
    expect([...within(form).getByLabelText('Aufgabe (optional)').list.options].map((option) => option.value)).toEqual(['Fix login'])
    await userEvent.clear(within(form).getByLabelText('Datum'))
    await userEvent.type(within(form).getByLabelText('Datum'), '2026-09-21')
    await userEvent.type(within(form).getByLabelText('Start'), '08:00')
    await userEvent.type(within(form).getByLabelText('Ende'), '09:30')
    await userEvent.type(within(form).getByLabelText('Aufgabe (optional)'), 'Fix login')
    await userEvent.click(within(form).getByRole('button', { name: 'Speichern' }))

    expect(api.createTimeEntry).toHaveBeenCalledWith(7, fromInputs('2026-09-21', '08:00'), '', fromInputs('2026-09-21', '09:30'), 'Fix login', true)
  })

  test('renaming the selected customer keeps it and its project selected', async () => {
    api.getCustomers
      .mockResolvedValueOnce([{ id: 1, name: 'Muster GmbH' }])
      .mockResolvedValueOnce([{ id: 1, name: 'Muster AG' }])
    api.updateCustomer.mockResolvedValue({ id: 1, name: 'Muster AG' })
    await renderTimeTracking()
    await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))
    await userEvent.click(await screen.findByRole('button', { name: /Website/, pressed: false }))
    await screen.findByRole('heading', { name: 'Einträge für Website' })

    await userEvent.click(screen.getByRole('button', { name: 'Muster GmbH bearbeiten' }))
    const name = screen.getByLabelText('Name')
    await userEvent.clear(name)
    await userEvent.type(name, 'Muster AG')
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))

    expect(api.updateCustomer).toHaveBeenCalledWith(1, 'Muster AG', '', { roundingMinutes: null, roundingDirection: null, billableUnitMinutes: null, reportLanguage: null, address: null, taxId: null })
    expect(await screen.findByRole('button', { name: 'Muster AG', pressed: true })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Einträge für Website' })).toBeInTheDocument()
    expect(api.getProjects).toHaveBeenCalledTimes(1)
  })

  test('deleting the selected customer clears its projects', async () => {
    api.getCustomers
      .mockResolvedValueOnce([{ id: 1, name: 'Muster GmbH' }])
      .mockResolvedValueOnce([])
    api.deleteCustomer.mockResolvedValue({ id: 1 })
    await renderTimeTracking()
    await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))
    await screen.findByRole('heading', { name: 'Einträge für Muster GmbH' })

    await userEvent.click(screen.getByRole('button', { name: 'Muster GmbH löschen' }))
    expect(screen.getByRole('group', { name: 'Muster GmbH und alle Projekte und Zeiteinträge löschen?' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Löschen' }))

    expect(api.deleteCustomer).toHaveBeenCalledWith(1)
    expect(await screen.findByText('Wähle einen Kunden')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /Einträge für/ })).not.toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Kunden' })).toHaveFocus()
  })

  test('selecting a customer shows all its entries grouped by project, and a project narrows them', async () => {
    api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH' }])
    api.getProjects.mockResolvedValue([{ id: 3, name: 'App', hourly_rate: '50.00' }, { id: 7, name: 'Website', hourly_rate: '80.00' }])
    api.getCustomerTimeEntries.mockResolvedValue([
      { id: 1, project_id: 3, start_time: '2026-09-21T08:00:00Z', end_time: '2026-09-21T09:00:00Z', description: 'App-Arbeit' },
      { id: 2, project_id: 7, start_time: '2026-09-21T10:00:00Z', end_time: '2026-09-21T12:00:00Z', description: 'Website-Arbeit' },
    ])
    await renderTimeTracking()

    await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))

    expect(await screen.findByRole('heading', { name: 'Einträge für Muster GmbH' })).toBeInTheDocument()
    expect(api.getCustomerTimeEntries).toHaveBeenCalledWith(1)
    expect(screen.getByRole('button', { name: /Website/, pressed: false })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /App/, pressed: false })).toBeInTheDocument()
    expect(screen.getByRole('table', { name: /^App/ })).toHaveTextContent('App-Arbeit')
    expect(screen.getByRole('table', { name: /^Website/ })).toHaveTextContent('Website-Arbeit')
    expect(screen.getByText('Wähle ein Projekt, um den Timer zu starten.')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /Website/, pressed: false }))
    expect(screen.getByRole('heading', { name: 'Einträge für Website' })).toBeInTheDocument()
    expect(screen.queryByText('App-Arbeit')).not.toBeInTheDocument()
    expect(screen.getByText('Website-Arbeit')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /Website/, pressed: true }))
    expect(screen.getByRole('heading', { name: 'Einträge für Muster GmbH' })).toBeInTheDocument()
    expect(screen.getByText('App-Arbeit')).toBeInTheDocument()
    expect(api.getCustomerTimeEntries).toHaveBeenCalledTimes(1)
  })

  test('ignores late answers for a customer that is no longer selected', async () => {
    api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH' }, { id: 2, name: 'Berger' }])
    const late = {}
    api.getProjects.mockImplementation((id) => (id === 1
      ? new Promise((resolve) => { late.projects = resolve })
      : Promise.resolve([{ id: 9, name: 'Pflege', hourly_rate: '85.00' }])))
    api.getCustomerTimeEntries.mockImplementation((id) => (id === 1
      ? new Promise((resolve) => { late.entries = resolve })
      : Promise.resolve([{ id: 3, project_id: 9, start_time: '2026-09-22T13:00:00Z', end_time: '2026-09-22T14:00:00Z', description: 'Berger-Arbeit' }])))
    await renderTimeTracking()

    await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))
    await userEvent.click(screen.getByRole('button', { name: 'Berger' }))
    await screen.findByText('Berger-Arbeit')
    await act(async () => {
      late.projects([{ id: 7, name: 'Website', hourly_rate: '80.00' }])
      late.entries([{ id: 2, project_id: 7, start_time: '2026-09-21T10:00:00Z', end_time: '2026-09-21T12:00:00Z', description: 'Muster-Arbeit' }])
    })

    expect(screen.getByRole('heading', { name: 'Berger' })).toBeInTheDocument()
    expect(screen.getByText('Berger-Arbeit')).toBeInTheDocument()
    expect(screen.queryByText('Muster-Arbeit')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Website/ })).not.toBeInTheDocument()
  })

  test('deleting a project reloads the entries of the customer', async () => {
    api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH' }])
    api.getProjects
      .mockResolvedValueOnce([{ id: 7, name: 'Website', hourly_rate: '80.00' }])
      .mockResolvedValueOnce([])
    api.getCustomerTimeEntries
      .mockResolvedValueOnce([{ id: 2, project_id: 7, start_time: '2026-09-21T10:00:00Z', end_time: '2026-09-21T12:00:00Z', description: 'Website-Arbeit' }])
      .mockResolvedValueOnce([])
    api.deleteProject.mockResolvedValue({ id: 7 })
    await renderTimeTracking()
    await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))
    await screen.findByText('Website-Arbeit')
    expect(screen.queryByRole('button', { name: 'Website löschen' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Website/, pressed: false }))

    await userEvent.click(screen.getByRole('button', { name: 'Website löschen' }))
    await userEvent.click(screen.getByRole('button', { name: 'Löschen' }))

    expect(await screen.findByText('Noch keine Einträge')).toBeInTheDocument()
    expect(api.getCustomerTimeEntries).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('group', { name: 'Projekte' })).toHaveFocus()
    expect(screen.queryByRole('button', { name: 'Zeit nachtragen' })).not.toBeInTheDocument()
  })

  test('the form for a new project starts with the default hourly rate of the settings, which stays editable', async () => {
    api.getSettings.mockResolvedValue({ defaultHourlyRate: 85 })
    api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH' }])
    api.getProjects.mockResolvedValue([{ id: 7, name: 'Website', hourly_rate: '80.00' }])
    api.createProject = vi.fn().mockResolvedValue({ id: 8 })
    await renderTimeTracking()
    await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))

    await userEvent.click(await screen.findByRole('button', { name: 'Neues Projekt' }))
    const dialog = screen.getByRole('dialog', { name: 'Neues Projekt' })
    expect(within(dialog).getByLabelText('Stundensatz (€)')).toHaveValue(85)
    await userEvent.type(within(dialog).getByLabelText('Name'), 'App')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))
    expect(api.createProject).toHaveBeenLastCalledWith(1, 'App', 85, { hours: null, amount: null })

    await userEvent.click(await screen.findByRole('button', { name: 'Neues Projekt' }))
    const again = screen.getByRole('dialog', { name: 'Neues Projekt' })
    await userEvent.clear(within(again).getByLabelText('Stundensatz (€)'))
    await userEvent.type(within(again).getByLabelText('Stundensatz (€)'), '99.5')
    await userEvent.type(within(again).getByLabelText('Name'), 'Other')
    await userEvent.click(within(again).getByRole('button', { name: 'Speichern' }))
    expect(api.createProject).toHaveBeenLastCalledWith(1, 'Other', 99.5, { hours: null, amount: null })
  })

  test('the form for a new project starts without a rate when there is no default, as before', async () => {
    api.getSettings.mockResolvedValue({ defaultHourlyRate: null })
    api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH' }])
    api.getProjects.mockResolvedValue([])
    await renderTimeTracking()
    await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))

    await userEvent.click(await screen.findByRole('button', { name: 'Neues Projekt' }))

    expect(within(screen.getByRole('dialog', { name: 'Neues Projekt' })).getByLabelText('Stundensatz (€)')).toHaveValue(null)
  })

  test('a default rate of 0 fills the form with 0', async () => {
    api.getSettings.mockResolvedValue({ defaultHourlyRate: 0 })
    api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH' }])
    api.getProjects.mockResolvedValue([])
    await renderTimeTracking()
    await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))

    await userEvent.click(await screen.findByRole('button', { name: 'Neues Projekt' }))

    expect(within(screen.getByRole('dialog', { name: 'Neues Projekt' })).getByLabelText('Stundensatz (€)')).toHaveValue(0)
  })

  test('the default rate does not change the form of an existing project', async () => {
    api.getSettings.mockResolvedValue({ defaultHourlyRate: 85 })
    api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH' }])
    api.getProjects.mockResolvedValue([{ id: 7, name: 'Website', hourly_rate: '80.00' }])
    await renderTimeTracking()
    await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))
    await userEvent.click(await screen.findByRole('button', { name: /Website/, pressed: false }))

    await userEvent.click(await screen.findByRole('button', { name: 'Website bearbeiten' }))

    expect(screen.getByLabelText('Stundensatz (€)')).toHaveValue(80)
  })

  test('adds a project in a dialog and keeps the selected project', async () => {
    api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH' }])
    api.getProjects
      .mockResolvedValueOnce([{ id: 7, name: 'Website', hourly_rate: '80.00' }])
      .mockResolvedValueOnce([{ id: 7, name: 'Website', hourly_rate: '80.00' }, { id: 8, name: 'App', hourly_rate: '95.00' }])
    api.createProject = vi.fn().mockResolvedValue({ id: 8 })
    await renderTimeTracking()
    await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))
    await userEvent.click(await screen.findByRole('button', { name: /Website/, pressed: false }))

    await userEvent.click(await screen.findByRole('button', { name: 'Neues Projekt' }))
    const dialog = screen.getByRole('dialog', { name: 'Neues Projekt' })
    await userEvent.type(within(dialog).getByLabelText('Name'), 'App')
    await userEvent.type(within(dialog).getByLabelText('Stundensatz (€)'), '95')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))

    expect(api.createProject).toHaveBeenCalledWith(1, 'App', 95, { hours: null, amount: null })
    expect(await screen.findByRole('button', { name: /App/, pressed: false })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Website/, pressed: true })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  test('cancelling a dialog discards the input', async () => {
    api.getCustomers.mockResolvedValue([])
    await renderTimeTracking()

    let dialog = await openNewCustomer()
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Verworfen')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(api.createCustomer).not.toHaveBeenCalled()

    dialog = await openNewCustomer()
    expect(within(dialog).getByLabelText('Name')).toHaveValue('')
  })

  test('has no detectable accessibility violations with a dialog open', async () => {
    api.getCustomers.mockResolvedValue([])
    const { container } = await renderTimeTracking()
    await openNewCustomer()

    expect(await axe(container)).toHaveNoViolations()
  })
})

// Shows where the router is and moves it like the browser's back and forward buttons
function Location() {
  const location = useLocation()
  const navigate = useNavigate()
  return (
    <div>
      <p data-testid="path">{location.pathname}</p>
      <button onClick={() => navigate(-1)}>history back</button>
      <button onClick={() => navigate(1)}>history forward</button>
    </div>
  )
}

const renderAt = (route) => render(<><App /><Location /></>, { route })
const path = () => screen.getByTestId('path').textContent

describe('App addresses', () => {
  beforeEach(() => {
    api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH' }])
    api.getMonthlyReport.mockResolvedValue({ entries: [], totalHours: '0.00', status: 'draft' })
  })

  test('the navigation items are links to the pages, and the current one is marked', async () => {
    renderAt('/')

    const nav = within(await screen.findByRole('navigation', { name: 'Hauptnavigation' }))
    expect(nav.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(
      ['/', '/time-tracking', '/entries', '/reports', '/invoices', '/settings']
    )
    expect(nav.getByRole('link', { name: 'Dashboard' })).toHaveAttribute('aria-current', 'page')
    expect(nav.getByRole('link', { name: 'Berichte' })).not.toHaveAttribute('aria-current')
  })

  test('opens the Settings page from the navigation, with its title and focus on the heading', async () => {
    renderAt('/')

    await userEvent.click(await screen.findByRole('link', { name: 'Einstellungen' }))

    const heading = await screen.findByRole('heading', { level: 1, name: 'Einstellungen' })
    expect(screen.getByRole('link', { name: 'Einstellungen' })).toHaveAttribute('aria-current', 'page')
    await waitFor(() => expect(document.title).toBe('Einstellungen · Time Tracking'))
    await waitFor(() => expect(heading).toHaveFocus())
  })

  test('a saved setting applies on the Reports page without a reload', async () => {
    api.getSettings.mockResolvedValue({ showAmounts: false })
    api.updateSettings.mockResolvedValue({ showAmounts: true })
    const now = new Date()
    api.getReportOverview.mockResolvedValue({
      reports: [{ customerId: 1, customerName: 'Muster GmbH', year: now.getFullYear(), month: now.getMonth() + 1, minutes: 60, status: 'draft' }],
      total: 1,
      months: [],
    })
    renderAt('/settings')

    await userEvent.click(await screen.findByRole('checkbox', { name: 'Stundensatz und Beträge in Berichten anzeigen' }))
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))
    expect(await screen.findByText('Einstellungen gespeichert.')).toBeInTheDocument()
    expect(api.updateSettings).toHaveBeenCalledWith({ showAmounts: true })

    await userEvent.click(screen.getByRole('link', { name: 'Berichte' }))
    await userEvent.click(await screen.findByRole('link', { name: /Bericht öffnen/ }))

    expect(await screen.findByLabelText('Stundensatz und Beträge anzeigen')).toBeChecked()
    await waitFor(() => expect(api.getMonthlyReport).toHaveBeenLastCalledWith(1, new Date().getMonth() + 1, new Date().getFullYear(), true, false))
    expect(api.getSettings).toHaveBeenCalledTimes(1)
  })

  test('a saved first day of the week applies on the Dashboard without a reload', async () => {
    api.getSettings.mockResolvedValue({ weekStart: 'monday' })
    api.updateSettings.mockResolvedValue({ weekStart: 'sunday' })
    renderAt('/')
    const weekNote = async () => (await screen.findByText('Diese Woche')).parentElement.textContent
    expect(await weekNote()).toMatch(/Mo\./)

    await userEvent.click(screen.getByRole('link', { name: 'Einstellungen' }))
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Erster Tag der Woche' }), 'Sonntag')
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))
    expect(await screen.findByText('Einstellungen gespeichert.')).toBeInTheDocument()
    expect(api.updateSettings).toHaveBeenCalledWith({ weekStart: 'sunday' })
    await userEvent.click(screen.getByRole('link', { name: 'Dashboard' }))

    expect(await weekNote()).toMatch(/So\./)
    expect(api.getSettings).toHaveBeenCalledTimes(1)
  })

  test('loads the settings once, however many pages are visited', async () => {
    api.getCustomers.mockResolvedValue([])
    renderAt('/')

    await userEvent.click(await screen.findByRole('link', { name: 'Einstellungen' }))
    await userEvent.click(screen.getByRole('link', { name: 'Zeiterfassung' }))
    await userEvent.click(screen.getByRole('link', { name: 'Einstellungen' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Einstellungen' })).toBeInTheDocument()
    expect(api.getSettings).toHaveBeenCalledTimes(1)
  })

  test('a deep link opens that page, with or without a trailing slash', async () => {
    const first = renderAt('/reports')
    expect(await screen.findByRole('heading', { level: 1, name: 'Berichte' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Berichte' })).toHaveAttribute('aria-current', 'page')
    first.unmount()

    renderAt('/entries/')
    expect(await screen.findByRole('heading', { level: 1, name: 'Einträge' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Einträge' })).toHaveAttribute('aria-current', 'page')
  })

  test('back and forward move between the visited pages', async () => {
    renderAt('/')
    await userEvent.click(await screen.findByRole('link', { name: 'Berichte' }))
    await waitFor(() => expect(path()).toBe('/reports'))
    await userEvent.click(screen.getByRole('link', { name: 'Zeiterfassung' }))
    await waitFor(() => expect(path()).toBe('/time-tracking'))

    await userEvent.click(screen.getByRole('button', { name: 'history back' }))
    await waitFor(() => expect(path()).toBe('/reports'))
    expect(await screen.findByRole('heading', { level: 1, name: 'Berichte' })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'history forward' }))
    await waitFor(() => expect(screen.getByRole('link', { name: 'Zeiterfassung' })).toHaveAttribute('aria-current', 'page'))
  })

  test('an unknown address shows the not-found page with a link home, and marks no page as current', async () => {
    renderAt('/gibt-es-nicht')

    expect(await screen.findByRole('heading', { level: 1, name: 'Seite nicht gefunden' })).toBeInTheDocument()
    expect(within(screen.getByRole('navigation')).queryByRole('link', { current: 'page' })).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('link', { name: 'Zum Dashboard' }))

    await waitFor(() => expect(path()).toBe('/'))
    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument()
  })

  test('has no detectable accessibility violations on the not-found page', async () => {
    const { container } = renderAt('/nope')
    await screen.findByRole('heading', { level: 1, name: 'Seite nicht gefunden' })

    expect(await axe(container)).toHaveNoViolations()
  })

  test('the page title names the page in both languages and follows a language switch', async () => {
    renderAt('/')
    await screen.findByRole('heading', { level: 1, name: 'Dashboard' })
    await waitFor(() => expect(document.title).toBe('Dashboard · Time Tracking'))

    await userEvent.click(screen.getByRole('link', { name: 'Berichte' }))
    await waitFor(() => expect(document.title).toBe('Berichte · Time Tracking'))

    await userEvent.click(screen.getByRole('button', { name: 'English' }))
    await waitFor(() => expect(document.title).toBe('Reports · Time Tracking'))

    await userEvent.click(screen.getByRole('link', { name: 'Time tracking' }))
    await waitFor(() => expect(document.title).toBe('Time tracking · Time Tracking'))
  })

  test('the not-found page has its own title', async () => {
    renderAt('/nope')
    await screen.findByRole('heading', { level: 1, name: 'Seite nicht gefunden' })
    await waitFor(() => expect(document.title).toBe('Seite nicht gefunden · Time Tracking'))

    await userEvent.click(screen.getByRole('button', { name: 'English' }))
    await waitFor(() => expect(document.title).toBe('Page not found · Time Tracking'))
  })

  test('moves focus to the new page\'s heading, but not on the first render', async () => {
    renderAt('/')
    await screen.findByRole('heading', { level: 1, name: 'Dashboard' })
    await act(async () => {}) // let the effects of the first render run: nothing may take the focus
    expect(document.body).toHaveFocus()

    await userEvent.click(screen.getByRole('link', { name: 'Einträge' }))
    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'Einträge' })).toHaveFocus())

    // Reports has a visually hidden heading
    await userEvent.click(screen.getByRole('link', { name: 'Berichte' }))
    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'Berichte' })).toHaveFocus())
  })

  test('on the Time tracking page without a customer, the visually hidden heading takes the focus', async () => {
    renderAt('/')
    await userEvent.click(await screen.findByRole('link', { name: 'Zeiterfassung' }))

    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'Zeiterfassung' })).toHaveFocus())
  })

  test('focus goes to the new page when a page is opened from the Dashboard', async () => {
    api.getDashboard.mockResolvedValue({
      ...emptyDashboard,
      lastMonthReports: { month: 8, year: 2026, reports: [{ customer_id: 1, customer_name: 'Muster GmbH', status: 'ready' }] },
    })
    renderAt('/')
    await userEvent.click(await screen.findByRole('link', { name: 'Abrechnung für Muster GmbH öffnen' }))

    await waitFor(() => expect(path()).toBe('/reports/1/2026-08'))
    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'Berichte' })).toHaveFocus())
  })

  test('does not move focus when the same page stays open', async () => {
    renderAt('/reports')
    await screen.findByRole('heading', { level: 1, name: 'Berichte' })
    const link = screen.getByRole('link', { name: 'Berichte' })
    await userEvent.click(link)
    await act(async () => {}) // let the effects of the navigation run: the focus must stay on the link

    expect(link).toHaveFocus()
  })

  test('after a login the focus goes to the page content, not to the heading', async () => {
    render(<App focusOnStart />, { route: '/reports' })
    await screen.findByRole('heading', { level: 1, name: 'Berichte' })

    await waitFor(() => expect(screen.getByRole('main')).toHaveFocus())
  })

  test('the running timer stays when the page changes', async () => {
    api.getActiveEntry.mockResolvedValue(running)
    renderAt('/')
    const region = await runningTimer()

    await userEvent.click(screen.getByRole('link', { name: 'Berichte' }))
    await userEvent.click(screen.getByRole('link', { name: 'Einträge' }))

    expect(await runningTimer()).toBe(region)
    expect(api.getActiveEntry).toHaveBeenCalledTimes(1)
    expect(api.getCustomers).toHaveBeenCalledTimes(1)
  })

  test('opening the report from the Time tracking page changes the address', async () => {
    renderAt('/time-tracking')
    await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))
    await userEvent.click(await screen.findByRole('link', { name: 'Bericht öffnen' }))

    await waitFor(() => expect(path()).toBe('/reports/1'))
    expect(screen.getByLabelText('Kunde')).toHaveValue('1')
  })

  test.each(['/reports/1/foo', '/reports/1/2026-13', '/time-tracking/1/2/3', '/entries/1', '/api/customers'])(
    '%s shows the not-found page', async (route) => {
      renderAt(route)

      expect(await screen.findByRole('heading', { level: 1, name: 'Seite nicht gefunden' })).toBeInTheDocument()
    })

  test.each(['/reports/1/foo', '/time-tracking/1/2/3'])('%s marks no page as current while the not-found page is shown', async (route) => {
    renderAt(route)
    await screen.findByRole('heading', { level: 1, name: 'Seite nicht gefunden' })

    expect(within(screen.getByRole('navigation')).queryByRole('link', { current: 'page' })).not.toBeInTheDocument()
  })

  test.each([['/time-tracking/1', 'Zeiterfassung'], ['/time-tracking/1/7', 'Zeiterfassung'], ['/reports/1', 'Berichte'], ['/reports/1/2026-09', 'Berichte']])(
    'the link of the page stays current on %s', async (route, name) => {
      api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH' }])
      api.getProjects.mockResolvedValue([{ id: 7, name: 'Website', hourly_rate: '80.00' }])
      renderAt(route)

      expect(await screen.findByRole('link', { name })).toHaveAttribute('aria-current', 'page')
    })

  test('a trailing slash keeps the page and its link current', async () => {
    renderAt('/time-tracking/')

    expect(await screen.findByRole('link', { name: 'Zeiterfassung' })).toHaveAttribute('aria-current', 'page')
  })

  test('moves focus to the heading of the page that back returns to', async () => {
    renderAt('/')
    await userEvent.click(await screen.findByRole('link', { name: 'Berichte' }))
    await userEvent.click(screen.getByRole('link', { name: 'Einträge' }))

    await userEvent.click(screen.getByRole('button', { name: 'history back' }))
    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'Berichte' })).toHaveFocus())
  })

  test('navigating makes no new calls for the customers or the timer', async () => {
    renderAt('/')
    await screen.findByRole('heading', { level: 1, name: 'Dashboard' })

    await userEvent.click(screen.getByRole('link', { name: 'Einträge' }))
    await userEvent.click(screen.getByRole('link', { name: 'Zeiterfassung' }))

    expect(api.getCustomers).toHaveBeenCalledTimes(1)
    expect(api.getActiveEntry).toHaveBeenCalledTimes(1)
  })
})

describe('App selections in the address', () => {
  // A project chip (the edit and delete buttons of the selected project are outside of the group)
  const chip = (name) => within(screen.getByRole('group', { name: 'Projekte' })).getByRole('button', { name })

  beforeEach(() => {
    api.getCustomers.mockResolvedValue([{ id: 1, name: 'Muster GmbH' }, { id: 2, name: 'Neu AG' }])
    api.getProjects.mockResolvedValue([{ id: 7, name: 'Website', hourly_rate: '80.00' }, { id: 8, name: 'Wartung', hourly_rate: '60.00' }])
  })

  test('choosing a customer and a project puts them into the address, and choosing the project again removes it', async () => {
    renderAt('/time-tracking')

    await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH' }))
    expect(path()).toBe('/time-tracking/1')
    await waitFor(() => expect(chip(/Website/)).toBeInTheDocument())
    await userEvent.click(chip(/Website/))
    expect(path()).toBe('/time-tracking/1/7')
    expect(chip(/Website/)).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(chip(/Website/))
    expect(path()).toBe('/time-tracking/1')
    await userEvent.click(chip(/Website/))
    await userEvent.click(chip('Alle Projekte'))
    expect(path()).toBe('/time-tracking/1')
    expect(chip('Alle Projekte')).toHaveAttribute('aria-pressed', 'true')
  })

  test('an address with a customer and a project opens them, also after a reload', async () => {
    renderAt('/time-tracking/1/8')

    expect(await screen.findByRole('heading', { level: 1, name: 'Muster GmbH' })).toBeInTheDocument()
    await screen.findByRole('group', { name: 'Projekte' })
    await waitFor(() => expect(chip(/Wartung/)).toHaveAttribute('aria-pressed', 'true'))
    expect(screen.getByRole('heading', { name: 'Einträge für Wartung' })).toBeInTheDocument()
    expect(api.getProjects).toHaveBeenCalledWith(1)
    expect(screen.getByRole('link', { name: 'Zeiterfassung' })).toHaveAttribute('aria-current', 'page')
  })

  test('Back returns to the customer that was open before', async () => {
    renderAt('/time-tracking/1')
    await screen.findByRole('heading', { level: 1, name: 'Muster GmbH' })

    await userEvent.click(screen.getByRole('button', { name: 'Neu AG' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Neu AG' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'history back' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Muster GmbH' })).toBeInTheDocument()
    expect(path()).toBe('/time-tracking/1')
  })

  test('does not move the focus when only the selection changes', async () => {
    renderAt('/time-tracking/1')
    await screen.findByRole('heading', { level: 1, name: 'Muster GmbH' })
    const button = screen.getByRole('button', { name: 'Neu AG' })

    await userEvent.click(button)
    await screen.findByRole('heading', { level: 1, name: 'Neu AG' })
    await act(async () => {})

    expect(button).toHaveFocus()
  })

  test('opens the project of the running timer with a customer that has one', async () => {
    api.getActiveEntry.mockResolvedValue(running)
    renderAt('/time-tracking')
    await runningTimer()

    await waitFor(() => expect(path()).toBe('/time-tracking/1/7'))
    expect(await screen.findByRole('heading', { level: 1, name: 'Muster GmbH' })).toBeInTheDocument()
  })

  test('replaces the address of the running timer, so Back leaves the page', async () => {
    api.getActiveEntry.mockResolvedValue(running)
    renderAt('/')
    await userEvent.click(await screen.findByRole('link', { name: 'Zeiterfassung' }))
    await waitFor(() => expect(path()).toBe('/time-tracking/1/7'))

    await userEvent.click(screen.getByRole('button', { name: 'history back' }))

    expect(path()).toBe('/')
  })

  test('selects the running timer\'s project when its customer is chosen', async () => {
    api.getActiveEntry.mockResolvedValue({ ...running, customer_id: 2, customer_name: 'Neu AG' })
    renderAt('/time-tracking/1')
    await screen.findByRole('heading', { level: 1, name: 'Muster GmbH' })

    await userEvent.click(screen.getByRole('button', { name: /^Neu AG\s*, Timer läuft$/ }))

    expect(path()).toBe('/time-tracking/2/7')
  })

  test('clicking the open customer or the selected "All projects" adds no history entry', async () => {
    renderAt(['/', '/time-tracking/1'])
    await screen.findByRole('heading', { level: 1, name: 'Muster GmbH' })

    await userEvent.click(screen.getByRole('button', { name: 'Muster GmbH' }))
    await userEvent.click(chip('Alle Projekte'))
    await userEvent.click(screen.getByRole('button', { name: 'history back' }))

    expect(path()).toBe('/')
  })

  test('following the link of a message moves focus to the heading', async () => {
    renderAt('/time-tracking/1/99')
    await userEvent.click(await screen.findByRole('link', { name: 'Alle Projekte anzeigen' }))

    expect(screen.getByRole('heading', { level: 1, name: 'Muster GmbH' })).toHaveFocus()
  })

  test('says so for a customer that does not exist, and links back', async () => {
    renderAt('/time-tracking/99')

    expect(await screen.findByRole('alert')).toHaveTextContent('Dieser Kunde existiert nicht (mehr).')
    expect(screen.getByText('Wähle einen Kunden')).toBeInTheDocument()
    expect(api.getProjects).not.toHaveBeenCalled()
    expect(api.getCustomerTimeEntries).not.toHaveBeenCalled()

    await userEvent.click(screen.getByRole('link', { name: 'Zurück zu Zeiterfassung' }))
    expect(path()).toBe('/time-tracking')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test.each(['abc', '0', '1x'])('treats the customer %s in the address as one that does not exist', async (id) => {
    renderAt(`/time-tracking/${id}`)

    expect(await screen.findByRole('alert')).toHaveTextContent('Dieser Kunde existiert nicht (mehr).')
  })

  test('says so for a project that does not exist, only after the projects are loaded, and keeps the customer', async () => {
    let resolveProjects
    api.getProjects.mockReturnValue(new Promise((resolve) => { resolveProjects = resolve }))
    renderAt('/time-tracking/1/99')
    await screen.findByRole('heading', { level: 1, name: 'Muster GmbH' })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    await act(async () => resolveProjects([{ id: 7, name: 'Website', hourly_rate: '80.00' }]))

    expect(await screen.findByRole('alert')).toHaveTextContent('Dieses Projekt existiert nicht (mehr).')
    expect(screen.getByRole('heading', { name: 'Einträge für Muster GmbH' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('link', { name: 'Alle Projekte anzeigen' }))
    expect(path()).toBe('/time-tracking/1')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('a project of another customer does not exist for this one', async () => {
    api.getProjects.mockImplementation(async (customerId) => (customerId === 1 ? [{ id: 7, name: 'Website', hourly_rate: '80.00' }] : []))
    renderAt('/time-tracking/2/7')

    expect(await screen.findByRole('alert')).toHaveTextContent('Dieses Projekt existiert nicht (mehr).')
  })

  test('deleting the selected customer replaces the address with the page without one', async () => {
    api.getCustomers.mockResolvedValueOnce([{ id: 1, name: 'Muster GmbH' }]).mockResolvedValueOnce([])
    api.deleteCustomer.mockResolvedValue({ id: 1 })
    renderAt('/time-tracking/1')
    await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH löschen' }))
    await userEvent.click(screen.getByRole('button', { name: 'Löschen' }))

    await waitFor(() => expect(path()).toBe('/time-tracking'))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'history back' }))
    expect(path()).not.toBe('/time-tracking/1')
  })

  test('deleting the selected project goes back to its customer without a message', async () => {
    api.getProjects
      .mockResolvedValueOnce([{ id: 7, name: 'Website', hourly_rate: '80.00' }])
      .mockResolvedValueOnce([])
    api.deleteProject.mockResolvedValue({ id: 7 })
    renderAt('/time-tracking/1/7')
    await userEvent.click(await screen.findByRole('button', { name: 'Website löschen' }))
    await userEvent.click(screen.getByRole('button', { name: 'Löschen' }))

    await waitFor(() => expect(path()).toBe('/time-tracking/1'))
    await screen.findByText('Noch keine Einträge')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('the month summary links to the report of the customer', async () => {
    renderAt('/time-tracking/2/8')

    expect(await screen.findByRole('link', { name: 'Bericht öffnen' })).toHaveAttribute('href', '/reports/2')
  })

  test('opens the selection for an address in capital letters and with a trailing slash', async () => {
    renderAt('/Time-Tracking/1/7/')

    expect(await screen.findByRole('heading', { level: 1, name: 'Muster GmbH' })).toBeInTheDocument()
    await waitFor(() => expect(chip(/Website/)).toHaveAttribute('aria-pressed', 'true'))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test.each(['1e3', '99999999999999999999', '-1', '01'])('treats the customer %s in the address as one that does not exist', async (id) => {
    renderAt(`/time-tracking/${id}`)

    expect(await screen.findByRole('alert')).toHaveTextContent('Dieser Kunde existiert nicht (mehr).')
    expect(api.getProjects).not.toHaveBeenCalled()
  })

  test.each(['abc', '1e3', '0'])('says so at once for the project %s, which cannot be an id, and keeps the customer', async (id) => {
    renderAt(`/time-tracking/1/${id}`)

    expect(await screen.findByRole('alert')).toHaveTextContent('Dieses Projekt existiert nicht (mehr).')
    expect(screen.getByRole('heading', { level: 1, name: 'Muster GmbH' })).toBeInTheDocument()
  })

  test('shows no message for a project while the projects load, and none once it is among them', async () => {
    let resolveProjects
    api.getProjects.mockReturnValue(new Promise((resolve) => { resolveProjects = resolve }))
    renderAt('/time-tracking/1/8')
    await screen.findByRole('heading', { level: 1, name: 'Muster GmbH' })

    await act(async () => resolveProjects([{ id: 8, name: 'Wartung', hourly_rate: '60.00' }]))

    await waitFor(() => expect(chip(/Wartung/)).toHaveAttribute('aria-pressed', 'true'))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('drops the projects and entries that arrive late for the customer chosen before', async () => {
    let resolveFirst
    api.getProjects.mockImplementation((customerId) => (
      customerId === 1
        ? new Promise((resolve) => { resolveFirst = resolve })
        : Promise.resolve([{ id: 9, name: 'Pflege', hourly_rate: '50.00' }])
    ))
    renderAt('/time-tracking/1')
    await screen.findByRole('heading', { level: 1, name: 'Muster GmbH' })

    await userEvent.click(screen.getByRole('button', { name: 'Neu AG' }))
    await waitFor(() => expect(chip(/Pflege/)).toBeInTheDocument())
    await act(async () => resolveFirst([{ id: 7, name: 'Website', hourly_rate: '80.00' }]))

    expect(screen.queryByRole('button', { name: /Website/ })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Neu AG' })).toBeInTheDocument()
  })

  test('opens the running timer only once: choosing no project afterwards stays on the customer', async () => {
    api.getActiveEntry.mockResolvedValue(running)
    renderAt('/time-tracking')
    await waitFor(() => expect(path()).toBe('/time-tracking/1/7'))
    await waitFor(() => expect(chip(/Website/)).toBeInTheDocument())

    await userEvent.click(chip('Alle Projekte'))
    await act(async () => {})

    expect(path()).toBe('/time-tracking/1')
  })

  test('leaves an address with a customer alone while a timer runs for another one', async () => {
    api.getActiveEntry.mockResolvedValue({ ...running, customer_id: 2, customer_name: 'Neu AG' })
    renderAt('/time-tracking/1')
    await runningTimer()
    await screen.findByRole('heading', { level: 1, name: 'Muster GmbH' })
    await act(async () => {})

    expect(path()).toBe('/time-tracking/1')
  })

  test('does not open the customer of a running timer that is not in the list', async () => {
    api.getActiveEntry.mockResolvedValue({ ...running, customer_id: 99 })
    renderAt('/time-tracking')
    await runningTimer()
    await act(async () => {})

    expect(path()).toBe('/time-tracking')
    expect(screen.getByText('Wähle einen Kunden')).toBeInTheDocument()
  })

  test('the link back from a missing customer stays on the page, even with a timer running', async () => {
    api.getActiveEntry.mockResolvedValue(running)
    renderAt('/time-tracking/99')
    await runningTimer()

    await userEvent.click(await screen.findByRole('link', { name: 'Zurück zu Zeiterfassung' }))
    await act(async () => {})

    expect(path()).toBe('/time-tracking')
    expect(screen.getByText('Wähle einen Kunden')).toBeInTheDocument()
  })

  test('has no accessibility violations for a missing customer and a missing project', async () => {
    const first = renderAt('/time-tracking/99')
    await screen.findByRole('alert')
    expect(await axe(first.container)).toHaveNoViolations()
    first.unmount()

    const second = renderAt('/time-tracking/1/99')
    await screen.findByRole('alert')
    expect(await axe(second.container)).toHaveNoViolations()
  })
})
