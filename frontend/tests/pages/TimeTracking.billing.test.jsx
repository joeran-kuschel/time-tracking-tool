import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { renderWithRouter as render, screen, waitFor, within } from '../support/render'
import userEvent from '@testing-library/user-event'
import { axe } from '../support/axe'
import App from '@/App'
import { api, ApiError } from '@/api'
import { i18n } from '@/i18n'

vi.mock('@/api', async (importOriginal) => ({
  ...(await importOriginal()),
  api: {
    getCustomers: vi.fn(), getActiveEntry: vi.fn(), getTasks: vi.fn(), getProjects: vi.fn(), getCustomerTimeEntries: vi.fn(), getCustomerBilling: vi.fn(),
    deleteTimeEntry: vi.fn(), getDashboard: vi.fn(), getSettings: vi.fn(), getLogo: vi.fn(),
  },
}))

// The month summary of Time tracking with a billable unit: the entries and the unit's adjustments are loaded together
const muster = { id: 1, name: 'Muster GmbH', archived_at: null }
const berger = { id: 2, name: 'Berger', archived_at: null }
const website = { id: 7, customer_id: 1, name: 'Website', hourly_rate: '60.00', archived_at: null }
const pflege = { id: 9, customer_id: 2, name: 'Pflege', hourly_rate: '80.00', archived_at: null }
const entryOf = (id, projectId, name, start, end) => ({
  id, project_id: projectId, project_name: name, start_time: start, end_time: end, description: `Arbeit ${id}`, task: null,
})
// 40 + 30 minutes in September at 60.00: 70 minutes; a unit of 60 rounds them up to 120 (+50 minutes, 50.00)
const entries = [
  entryOf(1, 7, 'Website', '2026-09-03T08:00:00', '2026-09-03T08:40:00'),
  entryOf(2, 7, 'Website', '2026-09-04T08:00:00', '2026-09-04T08:30:00'),
]
const billing = { unit: 60, adjustments: [{ projectId: 7, minutes: 50, amount: '50.00' }] }
const sentence = 'Monatsstunden je Projekt auf volle Stunden aufgerundet.'

const summary = () => screen.getByRole('region', { name: /September 2026/ })
const figure = (label) => within(summary()).getByText(label).nextElementSibling

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  // Thursday, 24 September 2026; only the date is fake
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 8, 24, 15, 0))
  api.getCustomers.mockResolvedValue([muster, berger])
  api.getActiveEntry.mockResolvedValue(null)
  api.getTasks.mockResolvedValue([])
  api.getSettings.mockResolvedValue({})
  api.getLogo.mockRejectedValue(new ApiError(404, 'No logo stored'))
  api.getProjects.mockImplementation(async (customerId) => (customerId === 1 ? [website] : [pflege]))
  api.getCustomerTimeEntries.mockResolvedValue(entries)
  api.getCustomerBilling.mockResolvedValue(billing)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('the month summary on the Time tracking page with a billable unit', () => {
  test('asks for the billing of the current month together with the entries', async () => {
    render(<App />, { route: '/time-tracking/1' })
    await screen.findByText(sentence)

    expect(api.getCustomerTimeEntries).toHaveBeenCalledWith(1)
    expect(api.getCustomerBilling).toHaveBeenCalledWith(1, { month: 9, year: 2026 })
  })

  test('shows the billed hours and amount and names the unit; the entry list stays exact', async () => {
    render(<App />, { route: '/time-tracking/1' })
    await screen.findByText(sentence)

    expect(figure('Stunden diesen Monat')).toHaveTextContent('2:00 h')
    expect(figure('Abrechenbarer Betrag')).toHaveTextContent(/120,00\s€/)
    expect(await screen.findByText('Arbeit 1')).toBeInTheDocument()
    expect(screen.getAllByText('0:40 h').length).toBeGreaterThan(0)
  })

  test('without a unit it shows the sum of the entries and no note', async () => {
    api.getCustomerBilling.mockResolvedValue({ unit: 0, adjustments: [] })
    render(<App />, { route: '/time-tracking/1' })
    await screen.findByText('Arbeit 1')

    expect(figure('Stunden diesen Monat')).toHaveTextContent('1:10 h')
    expect(figure('Abrechenbarer Betrag')).toHaveTextContent(/70,00\s€/)
    expect(screen.queryByText(sentence)).not.toBeInTheDocument()
  })

  test('shows the entries and the billing at once: no figures without the unit before the billing arrives', async () => {
    let answer
    api.getCustomerBilling.mockReturnValue(new Promise((resolve) => { answer = resolve }))
    render(<App />, { route: '/time-tracking/1' })
    await waitFor(() => expect(api.getCustomerBilling).toHaveBeenCalled())

    expect(screen.queryByText('Arbeit 1')).not.toBeInTheDocument()
    answer(billing)

    expect(await screen.findByText('Arbeit 1')).toBeInTheDocument()
    expect(figure('Stunden diesen Monat')).toHaveTextContent('2:00 h')
  })

  test('loads the billing again after an entry is deleted, so the figures follow', async () => {
    api.getCustomerTimeEntries.mockResolvedValueOnce(entries).mockResolvedValue([entries[1]])
    // 30 minutes left: 30 -> 60 (+30 minutes, 30.00)
    api.getCustomerBilling.mockResolvedValueOnce(billing).mockResolvedValue({ unit: 60, adjustments: [{ projectId: 7, minutes: 30, amount: '30.00' }] })
    api.deleteTimeEntry.mockResolvedValue({ id: 1 })
    render(<App />, { route: '/time-tracking/1' })
    await screen.findByText('Arbeit 1')
    expect(figure('Stunden diesen Monat')).toHaveTextContent('2:00 h')

    await userEvent.click(screen.getAllByRole('button', { name: /^Eintrag vom .* löschen$/ })[1])
    await userEvent.click(screen.getByRole('button', { name: 'Löschen' }))

    await waitFor(() => expect(figure('Stunden diesen Monat')).toHaveTextContent('1:00 h'))
    expect(figure('Abrechenbarer Betrag')).toHaveTextContent(/60,00\s€/)
    expect(api.getCustomerBilling).toHaveBeenCalledTimes(2)
    expect(api.getCustomerBilling).toHaveBeenLastCalledWith(1, { month: 9, year: 2026 })
  })

  test('another customer gets its own billing, and the note of the first one is gone', async () => {
    api.getCustomerTimeEntries.mockImplementation(async (id) => (id === 1 ? entries : [entryOf(5, 9, 'Pflege', '2026-09-10T08:00:00', '2026-09-10T09:00:00')]))
    api.getCustomerBilling.mockImplementation(async (id) => (id === 1 ? billing : { unit: 0, adjustments: [] }))
    render(<App />, { route: '/time-tracking/1' })
    await screen.findByText(sentence)

    await userEvent.click(screen.getByRole('button', { name: 'Berger' }))

    await screen.findByText('Arbeit 5')
    expect(api.getCustomerBilling).toHaveBeenLastCalledWith(2, { month: 9, year: 2026 })
    expect(screen.queryByText(sentence)).not.toBeInTheDocument()
    expect(figure('Stunden diesen Monat')).toHaveTextContent('1:00 h')
    expect(figure('Abrechenbarer Betrag')).toHaveTextContent(/80,00\s€/)
  })

  test('names the unit in English', async () => {
    i18n.activate('en')
    api.getCustomerBilling.mockResolvedValue({ unit: 30, adjustments: [] })
    render(<App />, { route: '/time-tracking/1' })

    expect(await screen.findByText('Monthly hours of each project rounded up to half hours.')).toBeInTheDocument()
  })

  test('shows an error and no entries when the billing can not be loaded', async () => {
    api.getCustomerBilling.mockRejectedValue(new ApiError(500, 'Failed to fetch the billing of the month'))
    render(<App />, { route: '/time-tracking/1' })

    expect(await screen.findByRole('alert')).toHaveTextContent('Einträge konnten nicht geladen werden.')
    expect(screen.queryByText('Arbeit 1')).not.toBeInTheDocument()
    expect(screen.queryByText(sentence)).not.toBeInTheDocument()
  })

  test('shows an error when the server can not be reached (status 0)', async () => {
    api.getCustomerBilling.mockRejectedValue(new ApiError(0, 'Server nicht erreichbar'))
    render(<App />, { route: '/time-tracking/1' })

    expect(await screen.findByRole('alert')).toHaveTextContent('Einträge konnten nicht geladen werden.')
  })

  test('has no detectable accessibility violations with the note', async () => {
    const { container } = render(<App />, { route: '/time-tracking/1' })
    await screen.findByText(sentence)

    expect(await axe(container)).toHaveNoViolations()
  })
})
