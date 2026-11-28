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
    getProjectRates: vi.fn(), getSettings: vi.fn(), getLogo: vi.fn(), getProjectBudgets: vi.fn(), createTimeEntry: vi.fn(), updateTimeEntry: vi.fn(),
  },
}))

const muster = { id: 1, name: 'Muster GmbH', archived_at: null }
const website = { id: 7, customer_id: 1, name: 'Website', hourly_rate: '80.00', archived_at: null, budget_hours: null, budget_amount: null }
const entry = (id, description, billable) => ({
  id, project_id: 7, project_name: 'Website', description, task: null, billable,
  start_time: '2026-09-21T08:00:00.000Z', end_time: '2026-09-21T09:00:00.000Z',
})
const billed = entry(1, 'Konzept', true)
const internal = entry(2, 'Teamsitzung', false)

const renderAt = (route) => render(<App />, { route })

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  api.getCustomers.mockResolvedValue([muster])
  api.getActiveEntry.mockResolvedValue(null)
  api.getTasks.mockResolvedValue([])
  api.getSettings.mockResolvedValue({})
  api.getLogo.mockRejectedValue(new ApiError(404, 'No logo stored'))
  api.getProjects.mockResolvedValue([website])
  api.getCustomerTimeEntries.mockResolvedValue([billed, internal])
  api.getCustomerBilling.mockResolvedValue({ unit: 0, adjustments: [] })
  api.getProjectRates.mockResolvedValue([{ validFrom: '1970-01-01', hourlyRate: '80.00' }])
  api.getProjectBudgets.mockResolvedValue([])
  api.createTimeEntry.mockResolvedValue({ id: 9, project_id: 7, project_name: 'Website', customer_id: 1, customer_name: 'Muster GmbH', start_time: '2026-11-20T08:00:00.000Z', end_time: null, billable: false })
  api.updateTimeEntry.mockResolvedValue(billed)
})

describe('time that is not billed on the Time tracking page', () => {
  test('says Nicht abrechenbar in the row of a not billable entry, and not in the others', async () => {
    renderAt('/time-tracking/1/7')

    const rows = await screen.findAllByRole('row')

    const rowOf = (text) => rows.find((row) => within(row).queryByText(new RegExp(text)))
    expect(within(rowOf('Teamsitzung')).getByText('Nicht abrechenbar')).toBeInTheDocument()
    expect(within(rowOf('Konzept')).queryByText('Nicht abrechenbar')).not.toBeInTheDocument()
  })

  test('starts the timer as not billable when the checkbox is ticked', async () => {
    renderAt('/time-tracking/1/7')
    const timer = within(await screen.findByRole('region', { name: 'Timer' }))

    await userEvent.click(timer.getByRole('checkbox', { name: 'Nicht abrechenbar' }))
    await userEvent.click(timer.getByRole('button', { name: 'Start' }))

    await waitFor(() => expect(api.createTimeEntry).toHaveBeenCalledWith(7, expect.any(String), '', undefined, '', false))
  })

  test('starts the timer as billable by default', async () => {
    renderAt('/time-tracking/1/7')

    await userEvent.click(within(await screen.findByRole('region', { name: 'Timer' })).getByRole('button', { name: 'Start' }))

    await waitFor(() => expect(api.createTimeEntry).toHaveBeenCalledWith(7, expect.any(String), '', undefined, '', true))
  })

  test('adds time as not billable from the dialog', async () => {
    renderAt('/time-tracking/1/7')
    await userEvent.click(await screen.findByRole('button', { name: 'Zeit nachtragen' }))
    const form = within(await screen.findByRole('dialog', { name: 'Zeit nachtragen' }))

    await userEvent.type(form.getByLabelText('Start'), '08:00')
    await userEvent.type(form.getByLabelText('Ende'), '09:00')
    await userEvent.click(form.getByRole('checkbox', { name: 'Nicht abrechenbar' }))
    await userEvent.click(form.getByRole('button', { name: 'Speichern' }))

    await waitFor(() => expect(api.createTimeEntry).toHaveBeenCalledWith(7, expect.any(String), '', expect.any(String), '', false))
  })

  test('an entry is switched to not billable in its edit form, which opens with the flag it has', async () => {
    renderAt('/time-tracking/1/7')
    const rows = await screen.findAllByRole('row')
    const row = rows.find((r) => within(r).queryByText(/Konzept/))
    await userEvent.click(within(row).getByRole('button', { name: /bearbeiten/i }))
    // The timer has the same checkbox; the one of the edit form is the last one, in the row below
    const box = (await screen.findAllByRole('checkbox', { name: 'Nicht abrechenbar' })).at(-1)
    const form = within(box.closest('form'))
    expect(box).not.toBeChecked()
    await userEvent.click(box)
    await userEvent.click(form.getByRole('button', { name: 'Speichern' }))

    await waitFor(() => expect(api.updateTimeEntry).toHaveBeenCalledWith(1, expect.objectContaining({ billable: false })))
  })

  test('the timer and the entry dialog have no accessibility violations', async () => {
    renderAt('/time-tracking/1/7')
    await userEvent.click(await screen.findByRole('button', { name: 'Zeit nachtragen' }))

    expect(await axe(await screen.findByRole('dialog', { name: 'Zeit nachtragen' }))).toHaveNoViolations()
    expect(await axe(screen.getByRole('region', { name: 'Timer' }))).toHaveNoViolations()
  })
})
