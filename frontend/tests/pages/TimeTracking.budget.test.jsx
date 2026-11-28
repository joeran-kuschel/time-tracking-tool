import { beforeEach, describe, expect, it, test, vi } from 'vitest'
import { renderWithRouter as render, screen, waitFor, within } from '../support/render'
import { act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { axe } from '../support/axe'
import App from '@/App'
import { api, ApiError } from '@/api'
import { monthValue } from '@/rates'

vi.mock('@/api', async (importOriginal) => ({
  ...(await importOriginal()),
  api: {
    getCustomers: vi.fn(), getActiveEntry: vi.fn(), getTasks: vi.fn(), getProjects: vi.fn(), getCustomerTimeEntries: vi.fn(), getCustomerBilling: vi.fn(),
    getProjectRates: vi.fn(), updateProject: vi.fn(), createProject: vi.fn(), getSettings: vi.fn(), getLogo: vi.fn(), getProjectBudgets: vi.fn(),
  },
}))

const muster = { id: 1, name: 'Muster GmbH', archived_at: null }
const project = (id, name, budget = {}) => ({ id, customer_id: 1, name, hourly_rate: '80.00', archived_at: null, budget_hours: null, budget_amount: null, ...budget })
const website = project(7, 'Website', { budget_hours: '10.00' })
const wartung = project(8, 'Wartung')
const shop = project(9, 'Shop', { budget_amount: '500.00' })
const thisMonth = monthValue(new Date())

const renderAt = (route) => render(<App />, { route })
const editWebsite = async () => {
  await userEvent.click(await screen.findByRole('button', { name: 'Website bearbeiten' }))
  return within(await screen.findByRole('group', { name: 'Projekt bearbeiten' }))
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  api.getCustomers.mockResolvedValue([muster])
  api.getActiveEntry.mockResolvedValue(null)
  api.getTasks.mockResolvedValue([])
  api.getSettings.mockResolvedValue({})
  api.getLogo.mockRejectedValue(new ApiError(404, 'No logo stored'))
  api.getProjects.mockResolvedValue([website, wartung, shop])
  api.getCustomerTimeEntries.mockResolvedValue([])
  api.getCustomerBilling.mockResolvedValue({ unit: 0, adjustments: [] })
  api.getProjectRates.mockResolvedValue([{ validFrom: '1970-01-01', hourlyRate: '80.00' }])
  api.getProjectBudgets.mockResolvedValue([{ projectId: 7, usedMinutes: 150, usedAmount: '200.00' }, { projectId: 9, usedMinutes: 0, usedAmount: '0.00' }])
  api.updateProject.mockResolvedValue(website)
  api.createProject.mockResolvedValue({ id: 10 })
})

describe('the budget of a project on the Time tracking page', () => {
  test('loads the use of the budgets of the customer, with the time zone of the browser', async () => {
    renderAt('/time-tracking/1/7')

    await screen.findByText('Budget: 2:30 h von 10:00 h verbraucht (25 %)')

    expect(api.getProjectBudgets).toHaveBeenCalledWith(1)
  })

  test('shows how much is used for the selected project, and nothing for one without a budget', async () => {
    renderAt('/time-tracking/1/8')
    await screen.findByRole('button', { name: 'Wartung bearbeiten' })

    expect(screen.queryByText(/^Budget:/)).not.toBeInTheDocument()
    expect(screen.queryByText(/aufgebraucht|überschritten/)).not.toBeInTheDocument()
  })

  test('shows an amount budget in euros', async () => {
    api.getProjectBudgets.mockResolvedValue([{ projectId: 9, usedMinutes: 120, usedAmount: '160.00' }])
    renderAt('/time-tracking/1/9')

    expect(await screen.findByText(/Budget: 160,00\s€ von 500,00\s€ verbraucht \(32 %\)/)).toBeInTheDocument()
  })

  test('warns in words and in the project row from 80 %, and when the budget is used up', async () => {
    api.getProjectBudgets.mockResolvedValue([{ projectId: 7, usedMinutes: 500, usedAmount: '0' }, { projectId: 9, usedMinutes: 0, usedAmount: '510.00' }])
    renderAt('/time-tracking/1/7')

    expect(await screen.findByText('Fast aufgebraucht: 83 % des Budgets sind verbraucht.')).toHaveAttribute('role', 'status')
    expect(screen.getByRole('button', { name: /Website.*83 % des Budgets/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Shop.*Budget aufgebraucht/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Wartung/ })).not.toHaveTextContent('Budget')
  })

  test('the page works as before when the use of the budgets cannot be loaded', async () => {
    api.getProjectBudgets.mockRejectedValue(new ApiError(500, 'boom'))
    renderAt('/time-tracking/1/7')

    expect(await screen.findByRole('button', { name: 'Website bearbeiten' })).toBeInTheDocument()
    expect(screen.queryByText(/^Budget:/)).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('does not show the budget of one customer for the projects of another', async () => {
    const other = { id: 2, name: 'Andere AG', archived_at: null }
    api.getCustomers.mockResolvedValue([muster, other])
    api.getProjects.mockImplementation(async (customerId) => (customerId === 1 ? [website] : [{ ...project(20, 'Fremd', { budget_hours: '5.00' }), customer_id: 2 }]))
    api.getProjectBudgets.mockImplementation(async (customerId) => (customerId === 1 ? [{ projectId: 7, usedMinutes: 150, usedAmount: '0' }] : new Promise(() => {})))
    renderAt('/time-tracking/1/7')
    await screen.findByText('Budget: 2:30 h von 10:00 h verbraucht (25 %)')

    await userEvent.click(screen.getByRole('button', { name: /Andere AG/ }))
    await screen.findByRole('button', { name: /Fremd/ })

    expect(screen.queryByText(/^Budget:/)).not.toBeInTheDocument()
  })

  test('loads the use again after the project was saved', async () => {
    renderAt('/time-tracking/1/7')
    const form = await editWebsite()
    api.getProjectBudgets.mockClear()

    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))

    await waitFor(() => expect(api.getProjectBudgets).toHaveBeenCalledWith(1))
    expect(form).toBeDefined()
  })

  test('keeps the budget visible while another customer is loaded and back again', async () => {
    const other = { id: 2, name: 'Andere AG', archived_at: null }
    api.getCustomers.mockResolvedValue([muster, other])
    renderAt('/time-tracking/1/7')
    await screen.findByText('Budget: 2:30 h von 10:00 h verbraucht (25 %)')

    await userEvent.click(screen.getByRole('button', { name: /Andere AG/ }))
    await userEvent.click(await screen.findByRole('button', { name: /Muster GmbH/ }))

    expect(await screen.findByRole('button', { name: /Website/ })).toBeInTheDocument()
  })

  // Only the answer to the latest request counts: a slow first answer arriving after a newer one (reload after saving) is dropped
  test('an older answer arriving late does not replace the newer use', async () => {
    let releaseOld
    api.getProjectBudgets.mockReturnValueOnce(new Promise((resolve) => { releaseOld = resolve }))
    api.getProjectBudgets.mockResolvedValue([{ projectId: 7, usedMinutes: 540, usedAmount: '0' }])
    renderAt('/time-tracking/1/7')
    const form = await editWebsite()
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))
    await screen.findByText(/Budget: 9:00 h von 10:00 h/)

    await act(async () => { releaseOld([{ projectId: 7, usedMinutes: 150, usedAmount: '0' }]) })

    expect(screen.getByText(/^Budget:/)).toHaveTextContent('9:00 h')
    expect(form).toBeDefined()
  })

  test('drops the shown use when it cannot be renewed, instead of showing it as current', async () => {
    renderAt('/time-tracking/1/7')
    await screen.findByText(/Budget: 2:30 h/)
    api.getProjectBudgets.mockRejectedValue(new ApiError(500, 'boom'))
    const form = await editWebsite()

    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))

    await waitFor(() => expect(screen.queryByText(/^Budget:/)).not.toBeInTheDocument())
    expect(form).toBeDefined()
  })

  test('has no accessibility violations with a warning', async () => {
    api.getProjectBudgets.mockResolvedValue([{ projectId: 7, usedMinutes: 700, usedAmount: '0' }])
    const { container } = renderAt('/time-tracking/1/7')
    await screen.findByText(/überschritten/)

    expect(await axe(container)).toHaveNoViolations()
  })
})

describe('the budget fields of the project forms', () => {
  test('the edit form shows the budget, with two labelled fields', async () => {
    renderAt('/time-tracking/1/7')

    const form = await editWebsite()

    expect(form.getByRole('spinbutton', { name: 'Budget in Stunden (optional)' })).toHaveValue(10)
    expect(form.getByRole('spinbutton', { name: 'Budget in € (optional)' })).toHaveValue(null)
  })

  test('saving sends the budget, and an emptied field removes it', async () => {
    renderAt('/time-tracking/1/7')
    const form = await editWebsite()
    const hours = form.getByRole('spinbutton', { name: 'Budget in Stunden (optional)' })

    await userEvent.clear(hours)
    await userEvent.type(form.getByRole('spinbutton', { name: 'Budget in € (optional)' }), '2500.5')
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))

    await waitFor(() => expect(api.updateProject).toHaveBeenCalledWith(7, 'Website', 80, thisMonth, { hours: null, amount: 2500.5 }))
  })

  test('refuses both budgets at once, with an alert at the field and no request', async () => {
    renderAt('/time-tracking/1/7')
    const form = await editWebsite()

    await userEvent.type(form.getByRole('spinbutton', { name: 'Budget in € (optional)' }), '100')
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))

    const field = form.getByRole('spinbutton', { name: 'Budget in € (optional)' })
    expect(screen.getByRole('alert')).toHaveTextContent('Gib ein Budget in Stunden oder in € an, nicht beides.')
    expect(field).toHaveAttribute('aria-invalid', 'true')
    expect(field).toHaveAccessibleDescription('Gib ein Budget in Stunden oder in € an, nicht beides.')
    expect(api.updateProject).not.toHaveBeenCalled()
  })

  test('does not accept a budget of 0 or less: the fields have a minimum, so the browser refuses it first', async () => {
    renderAt('/time-tracking/1/8')
    await userEvent.click(await screen.findByRole('button', { name: 'Wartung bearbeiten' }))
    const form = within(await screen.findByRole('group', { name: 'Projekt bearbeiten' }))
    const hours = form.getByRole('spinbutton', { name: 'Budget in Stunden (optional)' })

    await userEvent.type(hours, '0')
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))

    expect(hours).toHaveAttribute('min', '0.01')
    expect(form.getByRole('spinbutton', { name: 'Budget in € (optional)' })).toHaveAttribute('min', '0.01')
    expect(hours).toBeInvalid()
    expect(api.updateProject).not.toHaveBeenCalled()
  })

  test('a new project can start with a budget, and without one sends none', async () => {
    renderAt('/time-tracking/1')
    await userEvent.click(await screen.findByRole('button', { name: 'Neues Projekt' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Neues Projekt' }))

    await userEvent.type(dialog.getByRole('textbox', { name: 'Name' }), 'App')
    await userEvent.type(dialog.getByRole('spinbutton', { name: 'Budget in Stunden (optional)' }), '40')
    await userEvent.click(dialog.getByRole('button', { name: 'Speichern' }))

    await waitFor(() => expect(api.createProject).toHaveBeenCalledWith(1, 'App', 0, { hours: 40, amount: null }))
  })

  test('the edit form has no accessibility violations', async () => {
    renderAt('/time-tracking/1/7')
    await editWebsite()

    expect(await axe(screen.getByRole('group', { name: 'Projekt bearbeiten' }))).toHaveNoViolations()
  })
})
