import { beforeEach, describe, expect, test, vi } from 'vitest'
import { renderWithRouter as render, screen, waitFor, within } from '../support/render'
import userEvent from '@testing-library/user-event'
import { useLocation } from 'react-router'
import { axe } from '../support/axe'
import App from '@/App'
import { api, ApiError } from '@/api'
import { switchLocale } from '@/i18n'

vi.mock('@/api', async (importOriginal) => ({
  ...(await importOriginal()),
  api: {
    getCustomers: vi.fn(), getActiveEntry: vi.fn(), getTasks: vi.fn(), getProjects: vi.fn(), getCustomerTimeEntries: vi.fn(), getCustomerBilling: vi.fn(), getProjectRates: vi.fn(),
    archiveCustomer: vi.fn(), unarchiveCustomer: vi.fn(), archiveProject: vi.fn(), unarchiveProject: vi.fn(),
    getDashboard: vi.fn(), getSettings: vi.fn(), getLogo: vi.fn(), createTimeEntry: vi.fn(), resumeTimeEntry: vi.fn(),
  },
}))

const muster = { id: 1, name: 'Muster GmbH', archived_at: null }
const alt = { id: 2, name: 'Alt AG', archived_at: '2026-09-01T10:00:00.000Z' }
const website = { id: 7, customer_id: 1, name: 'Website', hourly_rate: '80.00', archived_at: null }
const old = { id: 8, customer_id: 1, name: 'Relaunch', hourly_rate: '70.00', archived_at: '2026-09-01T10:00:00.000Z' }
const entryOf = (id, projectId, name) => ({
  id, project_id: projectId, project_name: name, start_time: '2026-09-03T08:00:00.000Z', end_time: '2026-09-03T09:00:00.000Z', description: 'Arbeit', task: null,
})

function Location() {
  return <p data-testid="path">{useLocation().pathname}</p>
}
const path = () => screen.getByTestId('path').textContent
const renderAt = (route) => render(<><App /><Location /></>, { route })
const customerList = () => screen.getByRole('list', { name: 'Kunden' })
const showArchived = () => screen.queryByRole('checkbox', { name: 'Archivierte anzeigen' })

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  api.getCustomers.mockResolvedValue([muster, alt])
  api.getActiveEntry.mockResolvedValue(null)
  api.getTasks.mockResolvedValue([])
  api.getSettings.mockResolvedValue({})
  api.getLogo.mockRejectedValue(new ApiError(404, 'No logo stored'))
  api.getProjects.mockResolvedValue([website, old])
  api.getCustomerTimeEntries.mockResolvedValue([entryOf(1, 7, 'Website'), entryOf(2, 8, 'Relaunch')])
  api.getCustomerBilling.mockResolvedValue({ unit: 0, adjustments: [] })
  api.getProjectRates.mockResolvedValue([])
})

describe('archived customers and projects on the Time tracking page', () => {
  test('hides archived customers until Show archived is on, and marks them as archived', async () => {
    renderAt('/time-tracking')
    await screen.findByRole('button', { name: 'Muster GmbH' })

    expect(within(customerList()).queryByRole('button', { name: /Alt AG/ })).not.toBeInTheDocument()
    await userEvent.click(showArchived())

    const archived = within(customerList()).getByRole('button', { name: /Alt AG/ })
    expect(archived).toHaveTextContent('Archiviert')
    await userEvent.click(showArchived())
    expect(within(customerList()).queryByRole('button', { name: /Alt AG/ })).not.toBeInTheDocument()
  })

  test('has no toggle when nothing is archived', async () => {
    api.getCustomers.mockResolvedValue([muster])
    api.getProjects.mockResolvedValue([website])
    renderAt('/time-tracking/1')
    await screen.findByRole('heading', { name: 'Muster GmbH' })

    expect(showArchived()).not.toBeInTheDocument()
  })

  test('offers the toggle for an archived project, too, and hides and shows its chip', async () => {
    api.getCustomers.mockResolvedValue([muster])
    renderAt('/time-tracking/1')
    const filter = await screen.findByRole('group', { name: 'Projekte' })
    await within(filter).findByRole('button', { name: /Website/ })

    expect(within(filter).queryByRole('button', { name: /Relaunch/ })).not.toBeInTheDocument()
    await userEvent.click(showArchived())
    expect(within(filter).getByRole('button', { name: /Relaunch/ })).toHaveTextContent('Archiviert')
  })

  test('keeps the entries of an archived project in the list, and its Resume button disabled', async () => {
    api.getCustomers.mockResolvedValue([muster])
    renderAt('/time-tracking/1')
    const relaunch = await screen.findByRole('table', { name: /Relaunch/ })
    const resume = within(relaunch).getByRole('button', { name: /Fortsetzen: Relaunch/ })
    expect(resume).toHaveAttribute('aria-disabled', 'true')
    expect(resume).toHaveAccessibleDescription('Dieses Projekt ist archiviert. Stelle es zuerst wieder her.')
    const active = within(screen.getByRole('table', { name: /Website/ })).getByRole('button', { name: /Fortsetzen: Website/ })
    expect(active).not.toHaveAttribute('aria-disabled', 'true')
  })

  test('opens an archived customer by its address, shows that it is archived and cannot track time for it', async () => {
    renderAt('/time-tracking/2/')
    api.getProjects.mockResolvedValue([{ ...website, id: 9, customer_id: 2 }])

    expect(await screen.findByRole('heading', { name: 'Alt AG' })).toBeInTheDocument()
    expect(screen.getByText('Dieser Kunde ist archiviert. Stelle ihn wieder her, um wieder Zeit zu erfassen.')).toBeInTheDocument()
    // It stays in the list while it is selected, even with the toggle off
    expect(within(customerList()).getByRole('button', { name: /Alt AG/ })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByRole('button', { name: 'Zeit nachtragen' })).not.toBeInTheDocument()
  })

  test('says an archived project cannot start the timer and does not offer Add time for it', async () => {
    api.getCustomers.mockResolvedValue([muster])
    api.getProjects.mockResolvedValue([old])
    renderAt('/time-tracking/1/8')

    expect(await screen.findByText('Dieses Projekt ist archiviert. Stelle es wieder her, um wieder Zeit zu erfassen.')).toBeInTheDocument()
    const start = screen.getByRole('button', { name: 'Start' })
    expect(start).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByText('Dieses Projekt oder sein Kunde ist archiviert. Stelle es wieder her, um den Timer zu starten.')).toBeInTheDocument()
    await userEvent.click(start)
    expect(api.createTimeEntry).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'Zeit nachtragen' })).not.toBeInTheDocument()
  })

  test('Add time offers only the active projects', async () => {
    api.getCustomers.mockResolvedValue([muster])
    renderAt('/time-tracking/1')
    await userEvent.click(await screen.findByRole('button', { name: 'Zeit nachtragen' }))

    const select = within(screen.getByRole('dialog')).getByLabelText('Projekt')

    expect([...select.options].map((o) => o.textContent)).toEqual(['Website'])
  })

  test('the edit form of an entry does not offer an archived project to move it to', async () => {
    api.getCustomers.mockResolvedValue([muster])
    renderAt('/time-tracking/1')
    await screen.findByRole('table', { name: /Website/ })

    await userEvent.click(screen.getAllByRole('button', { name: /Eintrag vom .* bearbeiten/ })[0])
    const options = [...screen.getByLabelText('Projekt').options].map((o) => o.textContent)

    expect(options).toContain('Website')
    expect(options).not.toContain('Relaunch')
  })

  test('the edit form of an entry of an archived customer offers no other project', async () => {
    api.getProjects.mockResolvedValue([{ ...website, customer_id: 2 }, { ...old, customer_id: 2, archived_at: null, name: 'Zweites' }])
    api.getCustomerTimeEntries.mockResolvedValue([entryOf(1, 7, 'Website')])
    renderAt('/time-tracking/2')
    await screen.findByRole('table', { name: /Website/ })

    await userEvent.click(screen.getByRole('button', { name: /Eintrag vom .* bearbeiten/ }))

    expect([...screen.getByLabelText('Projekt').options].map((o) => o.textContent)).toEqual(['Website'])
  })

  test('has no New project button for an archived customer', async () => {
    renderAt('/time-tracking/2')
    await screen.findByRole('heading', { name: 'Alt AG' })

    expect(screen.queryByRole('button', { name: 'Neues Projekt' })).not.toBeInTheDocument()
  })

  test('has the New project button for an active customer', async () => {
    renderAt('/time-tracking/1')

    expect(await screen.findByRole('button', { name: 'Neues Projekt' })).toBeInTheDocument()
  })

  describe('archiving a customer', () => {
    test('archives it, takes it out of the list and moves focus to the list', async () => {
      api.getCustomers.mockResolvedValueOnce([muster, alt]).mockResolvedValue([{ ...muster, archived_at: '2026-11-28T10:00:00.000Z' }, alt])
      api.archiveCustomer.mockResolvedValue({ ...muster, archived_at: '2026-11-28T10:00:00.000Z' })
      renderAt('/time-tracking/1')

      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH archivieren' }))

      expect(api.archiveCustomer).toHaveBeenCalledWith(1)
      await waitFor(() => expect(path()).toBe('/time-tracking'))
      expect(within(customerList()).queryByRole('button', { name: /Muster GmbH/ })).not.toBeInTheDocument()
      expect(customerList()).toHaveFocus()
    })

    test('with Show archived on, it stays, is marked, and the same button restores it', async () => {
      const archivedMuster = { ...muster, archived_at: '2026-11-28T10:00:00.000Z' }
      api.getCustomers.mockResolvedValueOnce([muster, alt]).mockResolvedValueOnce([archivedMuster, alt]).mockResolvedValue([muster, alt])
      api.archiveCustomer.mockResolvedValue(archivedMuster)
      api.unarchiveCustomer.mockResolvedValue(muster)
      renderAt('/time-tracking/1')
      await userEvent.click(await screen.findByRole('checkbox', { name: 'Archivierte anzeigen' }))

      const button = screen.getByRole('button', { name: 'Muster GmbH archivieren' })
      await userEvent.click(button)

      expect(await screen.findByText('Dieser Kunde ist archiviert. Stelle ihn wieder her, um wieder Zeit zu erfassen.')).toBeInTheDocument()
      expect(path()).toBe('/time-tracking/1')
      await userEvent.click(screen.getByRole('button', { name: 'Muster GmbH wiederherstellen' }))
      await waitFor(() => expect(screen.queryByText(/Dieser Kunde ist archiviert/)).not.toBeInTheDocument())
      expect(api.unarchiveCustomer).toHaveBeenCalledWith(1)
    })

    test('restores an archived customer that is open', async () => {
      api.unarchiveCustomer.mockResolvedValue({ ...alt, archived_at: null })
      api.getCustomers.mockResolvedValueOnce([muster, alt]).mockResolvedValue([muster, { ...alt, archived_at: null }])
      renderAt('/time-tracking/2')

      await userEvent.click(await screen.findByRole('button', { name: 'Alt AG wiederherstellen' }))

      await waitFor(() => expect(screen.getByRole('button', { name: 'Alt AG archivieren' })).toBeInTheDocument())
      expect(api.unarchiveCustomer).toHaveBeenCalledWith(2)
    })

    test('shows an error and keeps the customer when it cannot be archived', async () => {
      api.archiveCustomer.mockRejectedValue(new ApiError(500, 'boom'))
      renderAt('/time-tracking/1')

      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH archivieren' }))

      expect(await screen.findByRole('alert')).toHaveTextContent('Kunde konnte nicht archiviert werden.')
      expect(path()).toBe('/time-tracking/1')
      expect(screen.getByRole('heading', { name: 'Muster GmbH' })).toBeInTheDocument()
    })

    test('says to stop the running timer first when the server answers 409', async () => {
      api.archiveCustomer.mockRejectedValue(new ApiError(409, 'Stop the running timer before archiving'))
      renderAt('/time-tracking/1')

      await userEvent.click(await screen.findByRole('button', { name: 'Muster GmbH archivieren' }))

      expect(await screen.findByRole('alert')).toHaveTextContent('Kunde konnte nicht archiviert werden. Stoppe zuerst den laufenden Timer.')
    })

    test('says so when it cannot be restored', async () => {
      api.unarchiveCustomer.mockRejectedValue(new ApiError(0, 'offline'))
      renderAt('/time-tracking/2')

      await userEvent.click(await screen.findByRole('button', { name: 'Alt AG wiederherstellen' }))

      expect(await screen.findByRole('alert')).toHaveTextContent('Kunde konnte nicht wiederhergestellt werden.')
    })
  })

  describe('archiving a project', () => {
    const archivedWebsite = { ...website, archived_at: '2026-11-28T10:00:00.000Z' }

    test('archives it, selects the customer again and moves focus to the project filter', async () => {
      api.getCustomers.mockResolvedValue([muster])
      api.getProjects.mockResolvedValueOnce([website, old]).mockResolvedValue([archivedWebsite, old])
      api.archiveProject.mockResolvedValue(archivedWebsite)
      renderAt('/time-tracking/1/7')

      await userEvent.click(await screen.findByRole('button', { name: 'Website archivieren' }))

      expect(api.archiveProject).toHaveBeenCalledWith(7)
      await waitFor(() => expect(path()).toBe('/time-tracking/1'))
      expect(screen.queryByRole('button', { name: /^Website/ })).not.toBeInTheDocument()
      await waitFor(() => expect(screen.getByRole('group', { name: 'Projekte' })).toHaveFocus())
    })

    test('restores an archived project that is open, and the timer can start again', async () => {
      api.getCustomers.mockResolvedValue([muster])
      api.getProjects.mockResolvedValueOnce([website, old]).mockResolvedValue([website, { ...old, archived_at: null }])
      api.unarchiveProject.mockResolvedValue({ ...old, archived_at: null })
      renderAt('/time-tracking/1/8')
      const restore = await screen.findByRole('button', { name: 'Relaunch wiederherstellen' })
      expect(screen.getByRole('button', { name: 'Start' })).toHaveAttribute('aria-disabled', 'true')

      await userEvent.click(restore)

      await waitFor(() => expect(screen.getByRole('button', { name: 'Start' })).not.toHaveAttribute('aria-disabled', 'true'))
      expect(api.unarchiveProject).toHaveBeenCalledWith(8)
    })

    test('shows an error and keeps the project when it cannot be archived', async () => {
      api.getCustomers.mockResolvedValue([muster])
      api.archiveProject.mockRejectedValue(new ApiError(409, 'Stop the running timer before archiving'))
      renderAt('/time-tracking/1/7')

      await userEvent.click(await screen.findByRole('button', { name: 'Website archivieren' }))

      expect(await screen.findByRole('alert')).toHaveTextContent('Projekt konnte nicht archiviert werden. Stoppe zuerst den laufenden Timer.')
      expect(path()).toBe('/time-tracking/1/7')
    })
  })

  test('is in English, too', async () => {
    switchLocale('en')
    renderAt('/time-tracking/1')

    expect(await screen.findByRole('button', { name: 'Archive Muster GmbH' })).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Show archived' })).toBeInTheDocument()
  })

  test('has no accessibility violations with archived records shown', async () => {
    const { container } = renderAt('/time-tracking/2')
    api.getProjects.mockResolvedValue([old])
    await screen.findByRole('heading', { name: 'Alt AG' })
    await userEvent.click(screen.getByRole('checkbox', { name: 'Archivierte anzeigen' }))

    expect(await axe(container)).toHaveNoViolations()
  })
})
