import { beforeEach, describe, expect, test, vi } from 'vitest'
import { renderWithRouter as render, screen, waitFor, within } from '../support/render'
import userEvent from '@testing-library/user-event'
import { axe } from '../support/axe'
import App from '@/App'
import { api, ApiError } from '@/api'

vi.mock('@/api', async (importOriginal) => ({
  ...(await importOriginal()),
  api: {
    getCustomers: vi.fn(), getActiveEntry: vi.fn(), getTasks: vi.fn(), getProjects: vi.fn(), getCustomerTimeEntries: vi.fn(), getCustomerBilling: vi.fn(),
    getProjectRates: vi.fn(), getSettings: vi.fn(), getLogo: vi.fn(), downloadPeriodCSV: vi.fn(),
  },
}))

const muster = { id: 1, name: 'Muster GmbH', archived_at: null }
const website = { id: 7, customer_id: 1, name: 'Website', hourly_rate: '80.00', archived_at: null }
const wartung = { id: 8, customer_id: 1, name: 'Wartung', hourly_rate: '60.00', archived_at: null }

const open = async (route) => {
  render(<App />, { route })
  await userEvent.click(await screen.findByRole('button', { name: 'CSV exportieren' }))
  return screen.findByRole('dialog', { name: 'CSV exportieren' })
}
const setDate = async (dialog, label, value) => {
  const field = within(dialog).getByLabelText(label)
  await userEvent.clear(field)
  await userEvent.type(field, value)
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  api.getCustomers.mockResolvedValue([muster])
  api.getActiveEntry.mockResolvedValue(null)
  api.getTasks.mockResolvedValue([])
  api.getSettings.mockResolvedValue({})
  api.getLogo.mockRejectedValue(new ApiError(404, 'No logo stored'))
  api.getProjects.mockResolvedValue([website, wartung])
  api.getCustomerTimeEntries.mockResolvedValue([])
  api.getCustomerBilling.mockResolvedValue({ unit: 0, adjustments: [] })
  api.getProjectRates.mockResolvedValue([{ validFrom: '1970-01-01', hourlyRate: '80.00' }])
  api.downloadPeriodCSV.mockResolvedValue(undefined)
})

describe('exporting a free period on the Time tracking page', () => {
  test('exports the selected project for the chosen days, in the language of the app, and closes the dialog', async () => {
    const dialog = await open('/time-tracking/1/7')
    await setDate(dialog, 'Von', '2026-09-21')
    await setDate(dialog, 'Bis (einschließlich)', '2026-10-02')

    expect(within(dialog).getByText('Einträge für Website, die an diesen Tagen beginnen.')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'CSV herunterladen' }))

    await waitFor(() => expect(api.downloadPeriodCSV).toHaveBeenCalledWith(1, '2026-09-21', '2026-10-02', 'de', 7))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'CSV exportieren' })).not.toBeInTheDocument())
  })

  test('exports all projects of the customer when none is selected', async () => {
    const dialog = await open('/time-tracking/1')

    expect(within(dialog).getByText('Einträge für Muster GmbH, die an diesen Tagen beginnen.')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'CSV herunterladen' }))

    await waitFor(() => expect(api.downloadPeriodCSV).toHaveBeenCalledWith(1, expect.stringMatching(/^\d{4}-\d{2}-01$/), expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), 'de', null))
  })

  test('refuses a first day after the last day without calling the server', async () => {
    const dialog = await open('/time-tracking/1/7')
    await setDate(dialog, 'Von', '2026-10-02')
    await setDate(dialog, 'Bis (einschließlich)', '2026-09-21')

    await userEvent.click(within(dialog).getByRole('button', { name: 'CSV herunterladen' }))

    expect(within(dialog).getByRole('alert')).toHaveTextContent('Der erste Tag darf nicht nach dem letzten Tag liegen.')
    expect(api.downloadPeriodCSV).not.toHaveBeenCalled()
  })

  test('says there are no entries when the period is empty, and keeps the dialog open', async () => {
    api.downloadPeriodCSV.mockRejectedValue(new ApiError(404, 'No time entries found for the specified period'))
    const dialog = await open('/time-tracking/1/7')

    await userEvent.click(within(dialog).getByRole('button', { name: 'CSV herunterladen' }))

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('CSV konnte nicht heruntergeladen werden. In diesem Zeitraum gibt es keine Einträge.')
    expect(dialog).toBeInTheDocument()
  })

  test('asks to check the dates when the server refuses them', async () => {
    api.downloadPeriodCSV.mockRejectedValue(new ApiError(400, 'from and to are required as dates (YYYY-MM-DD)'))
    const dialog = await open('/time-tracking/1/7')

    await userEvent.click(within(dialog).getByRole('button', { name: 'CSV herunterladen' }))

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('CSV konnte nicht heruntergeladen werden. Bitte die Daten prüfen.')
  })

  test('shows a failed download and forgets the error when the dialog is opened again', async () => {
    api.downloadPeriodCSV.mockRejectedValue(new ApiError(500, 'boom'))
    const dialog = await open('/time-tracking/1/7')
    await userEvent.click(within(dialog).getByRole('button', { name: 'CSV herunterladen' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('CSV konnte nicht heruntergeladen werden.')

    await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }))
    await userEvent.click(screen.getByRole('button', { name: 'CSV exportieren' }))

    expect(within(await screen.findByRole('dialog', { name: 'CSV exportieren' })).queryByRole('alert')).not.toBeInTheDocument()
  })

  test('the dialog has no accessibility violations', async () => {
    const dialog = await open('/time-tracking/1/7')

    expect(await axe(dialog)).toHaveNoViolations()
  })
})
