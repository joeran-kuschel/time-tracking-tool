import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { renderWithRouter as render, screen, waitFor, within } from '../support/render'
import userEvent from '@testing-library/user-event'
import { axe } from '../support/axe'
import Dashboard from '@/pages/Dashboard'
import { api, ApiError } from '@/api'
import { fromInputs } from '@/entryTime'
import { i18n } from '@/i18n'

vi.mock('@/api', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    api: { getDashboard: vi.fn(), getTasks: vi.fn(), createTimeEntry: vi.fn(), pdfPreviewUrl: actual.api.pdfPreviewUrl },
  }
})

const muster = { customer_id: 1, customer_name: 'Muster GmbH' }
const berger = { customer_id: 2, customer_name: 'Berger' }
const entry = (id, customer, projectId, projectName, rate, start, end, description = null) => ({
  id, ...customer, project_id: projectId, project_name: projectName, hourly_rate: rate, start_time: start, end_time: end, description,
})

const data = {
  entries: [
    entry(1, muster, 7, 'Website', '95.00', '2026-09-01T09:00:00', '2026-09-01T12:30:00'),
    entry(2, muster, 8, 'Shop', '80.00', '2026-09-21T09:00:00', '2026-09-21T10:30:00'),
    entry(3, berger, 9, 'Pflege', '85.00', '2026-09-22T13:00:00', '2026-09-22T17:00:00', 'Updates'),
  ],
  recent: [
    entry(3, berger, 9, 'Pflege', '85.00', '2026-09-22T13:00:00', '2026-09-22T17:00:00', 'Updates'),
    entry(2, muster, 8, 'Shop', '80.00', '2026-09-21T09:00:00', '2026-09-21T10:30:00'),
  ],
  projects: [
    { id: 9, name: 'Pflege', customer_id: 2, customer_name: 'Berger', hourly_rate: '85.00' },
    { id: 8, name: 'Shop', customer_id: 1, customer_name: 'Muster GmbH', hourly_rate: '80.00' },
    { id: 7, name: 'Website', customer_id: 1, customer_name: 'Muster GmbH', hourly_rate: '95.00' },
  ],
  lastMonthReports: {
    month: 8, year: 2026,
    reports: [{ ...berger, status: 'sent' }, { ...muster, status: 'ready' }],
  },
}

const stoppedTimer = () => ({ activeEntry: null, start: vi.fn(), stop: vi.fn(), error: null, busy: false })

function renderDashboard(timer = stoppedTimer(), onResume = vi.fn()) {
  const result = render(<Dashboard timer={timer} onResume={onResume} />)
  return { ...result, timer, onResume }
}

const loaded = () => screen.findByRole('heading', { name: 'Zeit erfassen' })

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  // Thursday, 24 September 2026; only the date is fake, userEvent still needs real timers
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 8, 24, 15, 0))
  api.getDashboard.mockResolvedValue(data)
  api.getTasks.mockResolvedValue([])
})

afterEach(() => {
  vi.useRealTimers()
})

describe('Dashboard', () => {
  test('loads the month and the current week in one request', async () => {
    renderDashboard()
    await loaded()

    expect(api.getDashboard).toHaveBeenCalledWith(
      new Date(2026, 8, 1).toISOString(), new Date(2026, 9, 1).toISOString(), 9, 2026
    )
    expect(screen.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument()
    expect(screen.getByText('Donnerstag, 24. September 2026')).toBeInTheDocument()
  })

  test('shows the key figures', async () => {
    renderDashboard()
    const figures = within(await screen.findByRole('region', { name: 'Kennzahlen' }))

    expect(figures.getByText('Diese Woche').nextSibling).toHaveTextContent('5:30 h')
    expect(figures.getByText('Dieser Monat').nextSibling).toHaveTextContent('9:00 h')
    expect(figures.getByText('18 Arbeitstage, 0:30 h pro Tag')).toBeInTheDocument()
    expect(figures.getByText('Abrechenbar im September').nextSibling).toHaveTextContent(/792,50\s€/)
    expect(figures.getByText('Abrechnungen für August verschickt').nextSibling).toHaveTextContent('1 von 2')
  })

  test('the chart shows the month total, and the value of a bar on hover or with the arrow keys', async () => {
    renderDashboard()
    await loaded()
    const readout = screen.getByText('9:00 h in diesem Monat')
    expect(readout).toHaveAttribute('aria-live', 'polite')

    const bars = screen.getByRole('group', { name: 'Balken, mit den Pfeiltasten die Werte lesen' })
    await userEvent.tab()
    while (document.activeElement !== bars) await userEvent.tab()
    await userEvent.keyboard('{ArrowRight}')
    expect(readout).toHaveTextContent('Di., 1. Sept.: 3:30 h')
    await userEvent.keyboard('{End}')
    expect(readout).toHaveTextContent('Mi., 30. Sept.: noch offen')

    await userEvent.hover(bars.children[2 + 20]) // two gridlines, then 21 September
    expect(readout).toHaveTextContent('Mo., 21. Sept.: 1:30 h')
    await userEvent.unhover(bars)
    expect(readout).toHaveTextContent('9:00 h in diesem Monat')
  })

  test('switches the chart to weeks, with a table of the values for screen readers', async () => {
    renderDashboard()
    await loaded()
    expect(screen.getByRole('table', { name: 'Stunden pro Tag, September 2026' }).querySelectorAll('tbody tr')).toHaveLength(30)

    await userEvent.click(screen.getByRole('button', { name: 'Wochen', pressed: false }))

    expect(screen.getByRole('heading', { name: 'Stunden pro Woche' })).toBeInTheDocument()
    const table = screen.getByRole('table', { name: 'Stunden pro Woche, September 2026' })
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows.map((row) => row.textContent)).toEqual([
      'Woche 36, 1. Sept. – 6. Sept.3:30 h',
      'Woche 37, 7. Sept. – 13. Sept.0:00 h',
      'Woche 38, 14. Sept. – 20. Sept.0:00 h',
      'Woche 39, 21. Sept. – 27. Sept.5:30 h',
      'Woche 40, 28. Sept. – 30. Sept.noch offen',
    ])
  })

  test('with weeks from Sunday the chart has Sunday bars, labels the Sundays and numbers the weeks by their Monday', async () => {
    render(<Dashboard timer={stoppedTimer()} onResume={vi.fn()} firstDay={0} />)
    await loaded()

    await userEvent.click(screen.getByRole('button', { name: 'Wochen', pressed: false }))

    const table = screen.getByRole('table', { name: 'Stunden pro Woche, September 2026' })
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows.map((row) => row.textContent)).toEqual([
      'Woche 36, 1. Sept. – 5. Sept.3:30 h',
      'Woche 37, 6. Sept. – 12. Sept.0:00 h',
      'Woche 38, 13. Sept. – 19. Sept.0:00 h',
      'Woche 39, 20. Sept. – 26. Sept.5:30 h',
      'Woche 40, 27. Sept. – 30. Sept.noch offen',
    ])
  })

  test('with weeks from Sunday the key figure counts from Sunday and the day labels move to Sundays', async () => {
    api.getDashboard.mockResolvedValue({ ...data, entries: [entry(4, muster, 8, 'Shop', '80.00', '2026-09-20T09:00:00', '2026-09-20T10:00:00'), ...data.entries] })
    render(<Dashboard timer={stoppedTimer()} onResume={vi.fn()} firstDay={0} />)
    const figures = within(await screen.findByRole('region', { name: 'Kennzahlen' }))

    expect(figures.getByText('Diese Woche').nextSibling).toHaveTextContent('6:30 h')
    expect(figures.getByText('So., 20. bis Do., 24. Sept.')).toBeInTheDocument()
  })

  test('shows hours per customer and opens a customer on the Time tracking page', async () => {
    renderDashboard()
    const section = within(await screen.findByRole('region', { name: 'Nach Kunde · September' }))

    const links = section.getAllByRole('link')
    expect(links[0]).toHaveTextContent(/Muster GmbH5:00 h, 56 % vom GesamtwertWebsite, Shop · 452,50\s€/)
    expect(links[1]).toHaveTextContent(/Berger4:00 h, 44 % vom GesamtwertPflege · 340,00\s€/)
    expect(links[0]).toHaveAttribute('href', '/time-tracking/1')
    expect(links[1]).toHaveAttribute('href', '/time-tracking/2')
  })

  test('shows the billing table with PDF previews and the reports of last month that are not sent', async () => {
    renderDashboard()
    const table = await screen.findByRole('table', { name: 'Abrechnung · September 2026' })

    const [, first, , total] = within(table).getAllByRole('row')
    expect(first).toHaveTextContent(/Muster GmbH25:00 h80,00\s€\/h, 95,00\s€\/h452,50\s€PDF ansehen/)
    expect(total).toHaveTextContent(/Gesamt9:00 h792,50\s€/)
    const preview = within(first).getByRole('link', { name: 'PDF ansehen für Muster GmbH (öffnet in einem neuen Tab)' })
    expect(preview).toHaveAttribute('href', expect.stringMatching(/\/reports\/customer\/1\/pdf\?month=9&year=2026&lang=de&tz=[^&]+&inline=1$/))
    expect(preview).toHaveAttribute('target', '_blank')

    expect(screen.getByText('August: 1 von 2 Abrechnungen verschickt.')).toBeInTheDocument()
    expect(screen.getByText('Muster GmbH: bereit zum Versand')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Abrechnung für Muster GmbH öffnen' })).toHaveAttribute('href', '/reports/1/2026-08')
    expect(within(first).getByRole('link', { name: 'Muster GmbH' })).toHaveAttribute('href', '/time-tracking/1')
  })

  test('lists recent entries; selecting one opens its customer and project, View all the newest customer', async () => {
    renderDashboard()
    const section = within(await screen.findByRole('region', { name: 'Letzte Einträge' }))

    expect(section.getByRole('link', { name: /Updates.*Berger · Pflege.*4:00 h/ })).toBeInTheDocument()
    expect(section.getByRole('link', { name: /Ohne Beschreibung.*Muster GmbH · Shop/ })).toHaveAttribute('href', '/time-tracking/1/8')
    expect(section.getByRole('link', { name: 'Alle ansehen' })).toHaveAttribute('href', '/time-tracking/2')
  })

  describe('archived customers and projects', () => {
    const archivedAt = '2026-09-01T10:00:00Z'
    const withArchived = {
      ...data,
      projects: [
        { ...data.projects[0], customer_archived_at: archivedAt },
        { ...data.projects[1], archived_at: archivedAt },
        data.projects[2],
      ],
    }

    test('leaves archived projects and projects of archived customers out of the Track time choices', async () => {
      api.getDashboard.mockResolvedValue(withArchived)
      renderDashboard()

      const select = await screen.findByLabelText('Kunde und Projekt')

      expect([...select.options].map((o) => o.textContent)).toEqual(['Muster GmbH · Website'])
    })

    test('does not preselect the project of the newest entry when it is archived', async () => {
      api.getDashboard.mockResolvedValue(withArchived)
      renderDashboard()

      expect(await screen.findByLabelText('Kunde und Projekt')).toHaveValue('7')
    })

    test('keeps archived work in the figures and the recent entries, with a disabled Resume button', async () => {
      api.getDashboard.mockResolvedValue(withArchived)
      const { onResume } = renderDashboard()
      const section = within(await screen.findByRole('region', { name: 'Letzte Einträge' }))

      const archivedResume = section.getByRole('button', { name: 'Fortsetzen: Pflege, Updates' })
      await userEvent.click(archivedResume)

      expect(archivedResume).toHaveAttribute('aria-disabled', 'true')
      expect(archivedResume).toHaveAccessibleDescription('Dieses Projekt ist archiviert. Stelle es zuerst wieder her.')
      expect(onResume).not.toHaveBeenCalled()
      expect(section.getByRole('button', { name: 'Fortsetzen: Shop' })).toHaveAttribute('aria-disabled', 'true')
      expect(screen.getAllByText('Berger').length).toBeGreaterThan(0)
    })

    test('tells to add a project when all of them are archived', async () => {
      api.getDashboard.mockResolvedValue({ ...data, projects: data.projects.map((p) => ({ ...p, archived_at: archivedAt })) })
      renderDashboard()

      expect(await screen.findByText('Lege zuerst auf der Seite Zeiterfassung einen Kunden und ein Projekt an.')).toBeInTheDocument()
    })
  })

  describe('Resume on a recent entry', () => {
    const recentSection = async () => within(await screen.findByRole('region', { name: 'Letzte Einträge' }))

    test('has a button beside the link of each recent entry, named with its project and description', async () => {
      renderDashboard()
      const section = await recentSection()

      expect(section.getByRole('button', { name: 'Fortsetzen: Pflege, Updates' })).toBeInTheDocument()
      expect(section.getByRole('button', { name: 'Fortsetzen: Shop' })).toBeInTheDocument()
      expect(section.getByRole('link', { name: /Updates.*Berger · Pflege/ })).toBeInTheDocument()
    })

    test('calls onResume with the entry', async () => {
      const { onResume } = renderDashboard()
      const section = await recentSection()

      await userEvent.click(section.getByRole('button', { name: 'Fortsetzen: Pflege, Updates' }))

      expect(onResume).toHaveBeenCalledWith(expect.objectContaining({ project_name: 'Pflege', customer_name: 'Berger' }))
    })

    test('with a running timer, does nothing and says why', async () => {
      const timer = { ...stoppedTimer(), activeEntry: { id: 99, project_name: 'Shop' } }
      const { onResume } = renderDashboard(timer)
      const section = await recentSection()

      const button = section.getByRole('button', { name: 'Fortsetzen: Pflege, Updates' })
      await userEvent.click(button)

      expect(button).toHaveAttribute('aria-disabled', 'true')
      expect(button).toHaveAccessibleDescription('Stoppe zuerst den laufenden Timer.')
      expect(onResume).not.toHaveBeenCalled()
    })
  })

  test('Monthly reports opens the Reports page', async () => {
    renderDashboard()
    await loaded()

    expect(screen.getByRole('link', { name: 'Monatsabrechnungen' })).toHaveAttribute('href', '/reports')
  })

  test('starts the timer for the chosen project, preselecting the project of the newest entry', async () => {
    const timer = stoppedTimer()
    timer.start.mockResolvedValue({ id: 50 })
    renderDashboard(timer)
    await loaded()
    const select = screen.getByLabelText('Kunde und Projekt')
    expect(select).toHaveValue('9')
    expect(select).toHaveClass('appearance-none', 'pr-11')
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Berger · Pflege', 'Muster GmbH · Shop', 'Muster GmbH · Website',
    ])

    await userEvent.selectOptions(select, 'Muster GmbH · Website')
    await userEvent.type(within(screen.getByRole('tabpanel', { name: 'Timer' })).getByLabelText('Beschreibung (optional)'), 'Konzept')
    await userEvent.click(screen.getByRole('button', { name: 'Start' }))

    expect(timer.start).toHaveBeenCalledWith(
      expect.objectContaining({ id: 7, name: 'Website' }), 'Konzept', { id: 1, name: 'Muster GmbH' }, '', true
    )
  })

  test('offers the tasks of the chosen project and starts the timer with the typed task', async () => {
    api.getTasks.mockImplementation((projectId) => Promise.resolve(projectId === 7 ? ['Fix login', 'Review'] : []))
    const timer = stoppedTimer()
    timer.start.mockResolvedValue({ id: 50 })
    renderDashboard(timer)
    await loaded()

    await userEvent.selectOptions(screen.getByLabelText('Kunde und Projekt'), 'Muster GmbH · Website')
    const panel = within(screen.getByRole('tabpanel', { name: 'Timer' }))
    await waitFor(() => expect(panel.getByLabelText('Aufgabe (optional)').list.options).toHaveLength(2))
    expect(api.getTasks).toHaveBeenLastCalledWith(7)
    await userEvent.type(panel.getByLabelText('Aufgabe (optional)'), 'Fix login')
    await userEvent.click(screen.getByRole('button', { name: 'Start' }))

    expect(timer.start).toHaveBeenCalledWith(expect.objectContaining({ id: 7 }), '', { id: 1, name: 'Muster GmbH' }, 'Fix login', true)
  })

  test('stopping the running timer confirms the saved hours and reloads', async () => {
    const running = { id: 50, ...muster, project_id: 7, project_name: 'Website', start_time: new Date(2026, 8, 24, 13, 30).toISOString(), description: null }
    const timer = { ...stoppedTimer(), activeEntry: running }
    timer.stop.mockResolvedValue({ ...running, end_time: new Date(2026, 8, 24, 15, 0).toISOString() })
    const { rerender } = renderDashboard(timer)
    await loaded()
    expect(screen.queryByLabelText('Kunde und Projekt')).not.toBeInTheDocument()
    expect(screen.getByText('Läuft seit 13:30')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Stop' }))
    rerender(<Dashboard timer={{ ...timer, activeEntry: null }} />)

    expect(await screen.findByText('1:30 h für Website gespeichert.')).toBeInTheDocument()
    expect(api.getDashboard).toHaveBeenCalledTimes(2)
  })

  test('adds a manual entry in the second tab and reloads', async () => {
    api.createTimeEntry.mockResolvedValue({ id: 60 })
    renderDashboard()
    await loaded()

    await userEvent.click(screen.getByRole('tab', { name: 'Nachtragen' }))
    const panel = within(screen.getByRole('tabpanel', { name: 'Nachtragen' }))
    await userEvent.selectOptions(panel.getByLabelText('Projekt'), 'Muster GmbH · Shop')
    await userEvent.clear(panel.getByLabelText('Datum'))
    await userEvent.type(panel.getByLabelText('Datum'), '2026-09-23')
    await userEvent.type(panel.getByLabelText('Start'), '08:00')
    await userEvent.type(panel.getByLabelText('Ende'), '09:15')
    await userEvent.click(panel.getByRole('button', { name: 'Hinzufügen' }))

    expect(api.createTimeEntry).toHaveBeenCalledWith(8, fromInputs('2026-09-23', '08:00'), '', fromInputs('2026-09-23', '09:15'), '', true)
    expect(api.getDashboard).toHaveBeenCalledTimes(2)
  })

  test('a manual entry sends its task, and the suggestions are loaded again so the new task shows up', async () => {
    api.getTasks.mockResolvedValueOnce([]).mockResolvedValue(['Fix login'])
    api.createTimeEntry.mockResolvedValue({ id: 60 })
    renderDashboard()
    await loaded()
    await userEvent.click(screen.getByRole('tab', { name: 'Nachtragen' }))
    const panel = within(screen.getByRole('tabpanel', { name: 'Nachtragen' }))
    await userEvent.clear(panel.getByLabelText('Datum'))
    await userEvent.type(panel.getByLabelText('Datum'), '2026-09-23')
    await userEvent.type(panel.getByLabelText('Start'), '08:00')
    await userEvent.type(panel.getByLabelText('Ende'), '09:15')
    await userEvent.type(panel.getByLabelText('Aufgabe (optional)'), 'Fix login')
    const callsBefore = api.getTasks.mock.calls.length

    await userEvent.click(panel.getByRole('button', { name: 'Hinzufügen' }))

    expect(api.createTimeEntry).toHaveBeenCalledWith(expect.any(Number), fromInputs('2026-09-23', '08:00'), '', fromInputs('2026-09-23', '09:15'), 'Fix login', true)
    await waitFor(() => expect(api.getTasks.mock.calls.length).toBeGreaterThan(callsBefore))
  })

  test('starts the timer as not billable when the checkbox is ticked', async () => {
    const timer = stoppedTimer()
    timer.start.mockResolvedValue({ id: 50 })
    renderDashboard(timer)
    await loaded()

    await userEvent.click(within(screen.getByRole('tabpanel', { name: 'Timer' })).getByRole('checkbox', { name: 'Nicht abrechenbar' }))
    await userEvent.click(screen.getByRole('button', { name: 'Start' }))

    expect(timer.start).toHaveBeenCalledWith(expect.objectContaining({ id: 9 }), '', expect.any(Object), '', false)
  })

  test('a manual entry sends billable false when Nicht abrechenbar is ticked', async () => {
    api.createTimeEntry.mockResolvedValue({ id: 60 })
    renderDashboard()
    await loaded()
    await userEvent.click(screen.getByRole('tab', { name: 'Nachtragen' }))
    const panel = within(screen.getByRole('tabpanel', { name: 'Nachtragen' }))
    await userEvent.clear(panel.getByLabelText('Datum'))
    await userEvent.type(panel.getByLabelText('Datum'), '2026-09-23')
    await userEvent.type(panel.getByLabelText('Start'), '08:00')
    await userEvent.type(panel.getByLabelText('Ende'), '09:15')
    await userEvent.click(panel.getByRole('checkbox', { name: 'Nicht abrechenbar' }))

    await userEvent.click(panel.getByRole('button', { name: 'Hinzufügen' }))

    expect(api.createTimeEntry).toHaveBeenCalledWith(expect.any(Number), fromInputs('2026-09-23', '08:00'), '', fromInputs('2026-09-23', '09:15'), '', false)
  })

  test('a failing task request shows no error and leaves the Task field working', async () => {
    api.getTasks.mockRejectedValue(new ApiError(500, 'boom'))
    renderDashboard()
    await loaded()

    const field = within(screen.getByRole('tabpanel', { name: 'Timer' })).getByLabelText('Aufgabe (optional)')
    await userEvent.type(field, 'Neu')

    expect(field).toHaveValue('Neu')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('asks for a project first when there is none', async () => {
    api.getDashboard.mockResolvedValue({ ...data, entries: [], recent: [], projects: [], lastMonthReports: { month: 8, year: 2026, reports: [] } })
    renderDashboard()

    expect(await screen.findByText('Lege zuerst auf der Seite Zeiterfassung einen Kunden und ein Projekt an.')).toBeInTheDocument()
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument()
    expect(screen.getByText('Keine Einträge im August')).toBeInTheDocument()
    expect(screen.getByText('Noch keine Einträge.')).toBeInTheDocument()
  })

  test('shows an error with a retry button when loading fails', async () => {
    api.getDashboard.mockRejectedValueOnce(new ApiError(0, 'unreachable'))
    renderDashboard()

    expect(await screen.findByRole('alert')).toHaveTextContent('Dashboard konnte nicht geladen werden. Der Server ist nicht erreichbar.')
    await userEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }))
    expect(await loaded()).toBeInTheDocument()
  })

  test('has no detectable accessibility violations', async () => {
    const { container } = renderDashboard()
    await loaded()

    expect(await axe(container)).toHaveNoViolations()
  })
})

// The answer of the server with a rounding rule: billed_hours and billed_amount per entry (the report's rule),
// and the rule that produced them (billed_rule). 65 min at 95.00 is 1.25 h = 118.75; 20 min at 80.00 is 0.50 h = 40.00; 7 min at 85.00 is 0.25 h = 21.25.
const billed = (billedHours, billedAmount, rule = { minutes: 15, direction: 'up' }) =>
  ({ billed_hours: billedHours, billed_amount: billedAmount, billed_rule: rule })
const roundedData = {
  ...data,
  entries: [
    { ...entry(1, muster, 7, 'Website', '95.00', '2026-09-01T09:00:00', '2026-09-01T10:05:00'), ...billed('1.25', '118.75') },
    { ...entry(2, muster, 8, 'Shop', '80.00', '2026-09-21T09:00:00', '2026-09-21T09:20:00'), ...billed('0.50', '40.00') },
    { ...entry(3, berger, 9, 'Pflege', '85.00', '2026-09-22T13:00:00', '2026-09-22T13:07:00', 'Updates'), ...billed('0.25', '21.25') },
  ],
  recent: [
    entry(3, berger, 9, 'Pflege', '85.00', '2026-09-22T13:00:00', '2026-09-22T13:07:00', 'Updates'),
    entry(2, muster, 8, 'Shop', '80.00', '2026-09-21T09:00:00', '2026-09-21T09:20:00'),
  ],
}

describe('Dashboard with a rounding rule', () => {
  beforeEach(() => {
    api.getDashboard.mockResolvedValue(roundedData)
  })

  test('the billing figures use the rounded hours: the billable amount and the Billing table', async () => {
    renderDashboard()
    const figures = within(await screen.findByRole('region', { name: 'Kennzahlen' }))

    expect(figures.getByText('Abrechenbar im September').nextSibling).toHaveTextContent(/180,00\s€/)
    expect(figures.getByText('Abrechenbar im September').parentElement).toHaveTextContent('Gerundete Stunden × Stundensatz des Projekts')
    const table = await screen.findByRole('table', { name: 'Abrechnung · September 2026' })
    const [, first, second, total] = within(table).getAllByRole('row')
    expect(first).toHaveTextContent(/Muster GmbH21:45 h80,00\s€\/h, 95,00\s€\/h158,75\s€/)
    expect(second).toHaveTextContent(/Berger10:15 h85,00\s€\/h21,25\s€/)
    expect(total).toHaveTextContent(/Gesamt2:00 h180,00\s€/)
  })

  test('the hours by customer are the billed ones', async () => {
    renderDashboard()
    const section = within(await screen.findByRole('region', { name: 'Nach Kunde · September' }))

    const links = section.getAllByRole('link')
    expect(links[0]).toHaveTextContent(/Muster GmbH1:45 h.*158,75\s€/)
    expect(links[1]).toHaveTextContent(/Berger0:15 h.*21,25\s€/)
  })

  test('the tracked time stays exact: this week, this month and the recent entries', async () => {
    renderDashboard()
    const figures = within(await screen.findByRole('region', { name: 'Kennzahlen' }))

    // 65 + 20 + 7 minutes in the month, 20 + 7 minutes in the week
    expect(figures.getByText('Diese Woche').nextSibling).toHaveTextContent('0:27 h')
    expect(figures.getByText('Dieser Monat').nextSibling).toHaveTextContent('1:32 h')
    const recent = within(screen.getByRole('region', { name: 'Letzte Einträge' }))
    expect(recent.getByText('0:07 h')).toBeInTheDocument()
    expect(recent.getByText('0:20 h')).toBeInTheDocument()
  })

  test('the chart has a Tracked / Billed switch, and its billed month total is the hours of the Billing table', async () => {
    renderDashboard()
    await loaded()
    const chart = within(screen.getByRole('region', { name: 'Stunden pro Tag' }))

    expect(chart.getByText('1:32 h in diesem Monat')).toBeInTheDocument()
    await userEvent.click(chart.getByRole('button', { name: 'Abrechenbar' }))

    expect(chart.getByText('2:00 h in diesem Monat, abrechenbar')).toBeInTheDocument()
  })

  test('names the rule under By customer and Billing', async () => {
    renderDashboard()
    await loaded()

    expect(screen.getAllByText('Stunden auf Viertelstunden aufgerundet.')).toHaveLength(2)
  })

  test('the figures equal the report: hours and amounts per customer add up to the totals', async () => {
    renderDashboard()
    const table = await screen.findByRole('table', { name: 'Abrechnung · September 2026' })

    const rows = within(table).getAllByRole('row')
    // 1:45 h + 0:15 h = 2:00 h and 158,75 + 21,25 = 180,00, the totals of the two reports of the month
    expect(rows[1]).toHaveTextContent('1:45 h')
    expect(rows[2]).toHaveTextContent('0:15 h')
    expect(rows[3]).toHaveTextContent(/2:00 h180,00\s€/)
  })

  test('shows no note and no rounding without a rule', async () => {
    api.getDashboard.mockResolvedValue(data)
    renderDashboard()
    await loaded()

    expect(screen.queryByRole('group', { name: 'Grundlage der Stunden' })).not.toBeInTheDocument()
    expect(screen.queryByText(/gerundet/)).not.toBeInTheDocument()
  })

  test('names the rule in English', async () => {
    i18n.activate('en')
    const nearest = { minutes: 30, direction: 'nearest' }
    api.getDashboard.mockResolvedValue({
      ...roundedData,
      entries: roundedData.entries.map((e) => ({ ...e, billed_rule: nearest })),
    })
    renderDashboard()
    await screen.findByRole('heading', { name: 'Track time' })

    expect(screen.getAllByText('Hours rounded to the nearest half hour.')).toHaveLength(2)
    expect(screen.getByText('Rounded hours × hourly rate of each project')).toBeInTheDocument()
  })

  test('leaves out rounded entries outside the month: the week reaching into the next month', async () => {
    const outside = { ...roundedData.entries[0], id: 9, start_time: '2026-10-01T09:00:00', end_time: '2026-10-01T10:05:00', billed_hours: '1.25', billed_amount: '118.75' }
    const before = { ...roundedData.entries[0], id: 8, start_time: '2026-08-31T09:00:00', end_time: '2026-08-31T10:05:00', billed_hours: '1.25', billed_amount: '118.75' }
    api.getDashboard.mockResolvedValue({ ...roundedData, entries: [before, ...roundedData.entries, outside] })
    renderDashboard()

    const table = await screen.findByRole('table', { name: 'Abrechnung · September 2026' })

    expect(within(table).getAllByRole('row')[3]).toHaveTextContent(/Gesamt2:00 h180,00\s€/)
  })

  test('does not break when the entries carry billed values but no billed_rule: the figures show, no note', async () => {
    api.getDashboard.mockResolvedValue({
      ...roundedData,
      entries: roundedData.entries.map(({ billed_rule, ...rest }) => rest),
    })
    renderDashboard()

    const table = await screen.findByRole('table', { name: 'Abrechnung · September 2026' })

    expect(within(table).getAllByRole('row')[3]).toHaveTextContent(/Gesamt2:00 h180,00\s€/)
    expect(screen.queryByText(/gerundet/)).not.toBeInTheDocument()
  })

  test('has no detectable accessibility violations with the notes', async () => {
    const { container } = renderDashboard()
    await loaded()

    expect(await axe(container)).toHaveNoViolations()
  })
})

// Two customers with different rules (billed_rule is per entry: the rule of the entry's customer, or null for none).
// Muster: 65 min up to a quarter hour = 1.25 h = 118.75; Berger: 65 min up to 1 hour = 2.00 h = 170.00 (rate 85.00)
describe('Dashboard with customers on different rounding rules', () => {
  const up15 = { minutes: 15, direction: 'up' }
  const up60 = { minutes: 60, direction: 'up' }
  const mixedData = {
    ...data,
    entries: [
      { ...entry(1, muster, 7, 'Website', '95.00', '2026-09-01T09:00:00', '2026-09-01T10:05:00'), ...billed('1.25', '118.75', up15) },
      { ...entry(3, berger, 9, 'Pflege', '85.00', '2026-09-22T13:00:00', '2026-09-22T14:05:00', 'Updates'), ...billed('2.00', '170.00', up60) },
    ],
  }

  beforeEach(() => {
    api.getDashboard.mockResolvedValue(mixedData)
  })

  test('adds up each customer with its own rule and says the rounding differs', async () => {
    renderDashboard()
    const table = await screen.findByRole('table', { name: 'Abrechnung · September 2026' })

    const [, first, second, total] = within(table).getAllByRole('row')
    expect(first).toHaveTextContent(/Berger12:00 h85,00\s€\/h170,00\s€/)
    expect(second).toHaveTextContent(/Muster GmbH11:15 h95,00\s€\/h118,75\s€/)
    expect(total).toHaveTextContent(/Gesamt3:15 h288,75\s€/)
    expect(screen.getAllByText('Die Rundung unterscheidet sich je Kunde.')).toHaveLength(2)
    expect(screen.queryByText(/aufgerundet/)).not.toBeInTheDocument()
  })

  test('names the one rule when all customers share it', async () => {
    api.getDashboard.mockResolvedValue({ ...mixedData, entries: mixedData.entries.map((e) => ({ ...e, billed_rule: up15 })) })
    renderDashboard()
    await loaded()

    expect(screen.getAllByText('Stunden auf Viertelstunden aufgerundet.')).toHaveLength(2)
    expect(screen.queryByText('Die Rundung unterscheidet sich je Kunde.')).not.toBeInTheDocument()
  })

  test('says the rounding differs when one customer has no rounding and the other has', async () => {
    api.getDashboard.mockResolvedValue({
      ...mixedData,
      entries: [mixedData.entries[0], { ...mixedData.entries[1], billed_hours: null, billed_amount: null, billed_rule: null }],
    })
    renderDashboard()
    await loaded()

    expect(screen.getAllByText('Die Rundung unterscheidet sich je Kunde.')).toHaveLength(2)
  })

  test('the tracked time stays exact for both customers', async () => {
    renderDashboard()
    const figures = within(await screen.findByRole('region', { name: 'Kennzahlen' }))

    // 65 + 65 minutes in the month
    expect(figures.getByText('Dieser Monat').nextSibling).toHaveTextContent('2:10 h')
  })

  test('has no detectable accessibility violations with the mixed note', async () => {
    const { container } = renderDashboard()
    await loaded()

    expect(await axe(container)).toHaveNoViolations()
  })
})

describe('Dashboard: the rows add up to the total in whole minutes', () => {
  // each entry is billed at its own rounded hours, which the server sends as two decimals
  const many = (customer, projectId, count, hours) => Array.from({ length: count }, (_, i) => ({
    ...entry(customer.customer_id * 100 + i, customer, projectId, `P${projectId}`, '60.00', '2026-09-21T09:00:00', '2026-09-21T09:03:00'),
    ...billed(hours, '1.00', { minutes: 5, direction: 'nearest' }),
  }))

  test.each([
    ['six entries rounded to 10 minutes (0.17 h)', 6, '0.17'],
    ['twelve entries of 5 minutes (0.08 h)', 12, '0.08'],
  ])('%s show 1:00 h in the billing table and by customer', async (_, count, hours) => {
    api.getDashboard.mockResolvedValue({ ...data, entries: many(muster, 7, count, hours), recent: [] })
    renderDashboard()

    const table = await screen.findByRole('table', { name: 'Abrechnung · September 2026' })
    const [, row, total] = within(table).getAllByRole('row')
    expect(row).toHaveTextContent(/Muster GmbH11:00 h/)
    expect(total).toHaveTextContent(/Gesamt1:00 h/)
    const section = within(screen.getByRole('region', { name: 'Nach Kunde · September' }))
    expect(section.getByRole('link')).toHaveTextContent(/Muster GmbH1:00 h/)
  })

  test('the tracked time of the chart and the key figures counts whole minutes per entry', async () => {
    // three entries of 40 seconds on 21 September: 1 minute each, 3 minutes, not 2
    const short = [1, 2, 3].map((id) => entry(id, muster, 7, 'Website', '95.00', '2026-09-21T09:00:00', '2026-09-21T09:00:40'))
    api.getDashboard.mockResolvedValue({ ...data, entries: short, recent: [] })
    renderDashboard()
    const figures = within(await screen.findByRole('region', { name: 'Kennzahlen' }))

    expect(figures.getByText('Dieser Monat').nextSibling).toHaveTextContent('0:03 h')
    expect(screen.getByText('0:03 h in diesem Monat')).toBeInTheDocument()
    const day = within(screen.getByRole('table', { name: 'Stunden pro Tag, September 2026' })).getAllByRole('row')[21]
    expect(day).toHaveTextContent('Mo., 21. Sept.0:03 h')
  })
})

// The answer of the server with a billable unit of 60 minutes: billed_unit per entry and the adjustments of the month.
// Muster: Website 65 min at 95.00 -> 2:00 h (+55 min, 87.08), Shop 20 min at 80.00 -> 1:00 h (+40 min, 53.33): 3:00 h, 270,00
// Berger: Pflege 7 min at 85.00 -> 1:00 h (+53 min, 75.08): 1:00 h, 85,00. Together 4:00 h and 355,00.
describe('Dashboard with a billable unit', () => {
  const unitEntries = (units = [60, 60, 60]) => [
    { ...entry(1, muster, 7, 'Website', '95.00', '2026-09-01T09:00:00', '2026-09-01T10:05:00'), billed_unit: units[0] },
    { ...entry(2, muster, 8, 'Shop', '80.00', '2026-09-21T09:00:00', '2026-09-21T09:20:00'), billed_unit: units[1] },
    { ...entry(3, berger, 9, 'Pflege', '85.00', '2026-09-22T13:00:00', '2026-09-22T13:07:00', 'Updates'), billed_unit: units[2] },
  ]
  const adjustments = [
    { projectId: 7, minutes: 55, amount: '87.08' },
    { projectId: 8, minutes: 40, amount: '53.33' },
    { projectId: 9, minutes: 53, amount: '75.08' },
  ]
  const unitData = { ...data, entries: unitEntries(), adjustments }
  const full = 'Monatsstunden je Projekt auf volle Stunden aufgerundet.'

  beforeEach(() => {
    api.getDashboard.mockResolvedValue(unitData)
  })

  test('the billable amount and the Billing table include what the unit adds, and say so', async () => {
    renderDashboard()
    const figures = within(await screen.findByRole('region', { name: 'Kennzahlen' }))

    expect(figures.getByText('Abrechenbar im September').nextSibling).toHaveTextContent(/355,00\s€/)
    expect(figures.getByText('Abrechenbar im September').parentElement).toHaveTextContent('Gerundete Stunden × Stundensatz des Projekts')
    const [, first, second, total] = within(await screen.findByRole('table', { name: 'Abrechnung · September 2026' })).getAllByRole('row')
    expect(first).toHaveTextContent(/Muster GmbH23:00 h80,00\s€\/h, 95,00\s€\/h270,00\s€/)
    expect(second).toHaveTextContent(/Berger11:00 h85,00\s€\/h85,00\s€/)
    expect(total).toHaveTextContent(/Gesamt4:00 h355,00\s€/)
  })

  test('the hours by customer are the billed ones', async () => {
    renderDashboard()
    const links = within(await screen.findByRole('region', { name: 'Nach Kunde · September' })).getAllByRole('link')

    expect(links[0]).toHaveTextContent(/Muster GmbH3:00 h.*270,00\s€/)
    expect(links[1]).toHaveTextContent(/Berger1:00 h.*85,00\s€/)
  })

  test('names the unit under By customer and Billing', async () => {
    renderDashboard()
    await loaded()

    expect(screen.getAllByText(full)).toHaveLength(2)
    expect(within(screen.getByRole('region', { name: 'Nach Kunde · September' })).getByText(full)).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Abrechnung · September 2026' })).getByText(full)).toBeInTheDocument()
  })

  test('the tracked time stays exact: this week, this month and the recent entries', async () => {
    renderDashboard()
    const figures = within(await screen.findByRole('region', { name: 'Kennzahlen' }))

    expect(figures.getByText('Diese Woche').nextSibling).toHaveTextContent('0:27 h')
    expect(figures.getByText('Dieser Monat').nextSibling).toHaveTextContent('1:32 h')
    expect(within(screen.getByRole('region', { name: 'Letzte Einträge' })).getByText('1:30 h')).toBeInTheDocument()
  })

  test('the chart shows the tracked time, and has no billed view without a rounding rule', async () => {
    renderDashboard()
    await loaded()
    const chart = within(screen.getByRole('region', { name: 'Stunden pro Tag' }))

    expect(chart.getByText('1:32 h in diesem Monat')).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Grundlage der Stunden' })).not.toBeInTheDocument()
    expect(screen.queryByText('Die monatliche Rundung auf die abrechenbare Einheit ist nicht enthalten.')).not.toBeInTheDocument()
  })

  test('with a rounding rule too, only the billed view of the chart says the monthly rounding is not included', async () => {
    const rule = { minutes: 15, direction: 'up' }
    api.getDashboard.mockResolvedValue({
      ...unitData,
      entries: unitData.entries.map((e) => ({ ...e, billed_hours: '1.00', billed_amount: '10.00', billed_rule: rule })),
    })
    renderDashboard()
    await loaded()
    const chart = within(screen.getByRole('region', { name: 'Stunden pro Tag' }))
    const sentence = 'Die monatliche Rundung auf die abrechenbare Einheit ist nicht enthalten.'

    expect(screen.queryByText(sentence)).not.toBeInTheDocument()
    await userEvent.click(chart.getByRole('button', { name: 'Abrechenbar' }))
    expect(chart.getByText(sentence)).toBeInTheDocument()
    await userEvent.click(chart.getByRole('button', { name: 'Erfasst' }))
    expect(screen.queryByText(sentence)).not.toBeInTheDocument()
  })

  test('a unit of 30 minutes is named in English', async () => {
    i18n.activate('en')
    api.getDashboard.mockResolvedValue({ ...unitData, entries: unitEntries([30, 30, 30]) })
    renderDashboard()
    await screen.findByRole('heading', { name: 'Track time' })

    expect(screen.getAllByText('Monthly hours of each project rounded up to half hours.')).toHaveLength(2)
  })

  test('says the unit differs when the customers have different units', async () => {
    api.getDashboard.mockResolvedValue({ ...unitData, entries: unitEntries([30, 30, 60]) })
    renderDashboard()
    await loaded()

    expect(screen.getAllByText('Die abrechenbare Einheit unterscheidet sich je Kunde.')).toHaveLength(2)
    expect(screen.queryByText(full)).not.toBeInTheDocument()
  })

  test('says the unit differs when one customer has none and the other has one', async () => {
    api.getDashboard.mockResolvedValue({ ...unitData, entries: unitEntries([0, 0, 60]) })
    renderDashboard()
    await loaded()

    expect(screen.getAllByText('Die abrechenbare Einheit unterscheidet sich je Kunde.')).toHaveLength(2)
  })

  test('leaves out the entries of the week outside the month, also their adjustments', async () => {
    const outside = { ...entry(9, muster, 7, 'Website', '95.00', '2026-10-01T09:00:00', '2026-10-01T09:10:00'), billed_unit: 60 }
    api.getDashboard.mockResolvedValue({ ...unitData, entries: [...unitData.entries, outside] })
    renderDashboard()

    const table = await screen.findByRole('table', { name: 'Abrechnung · September 2026' })

    expect(within(table).getAllByRole('row')[3]).toHaveTextContent(/Gesamt4:00 h355,00\s€/)
  })

  test('shows no note and plain figures without a unit', async () => {
    api.getDashboard.mockResolvedValue({ ...data, adjustments: [] })
    renderDashboard()
    const table = await screen.findByRole('table', { name: 'Abrechnung · September 2026' })

    expect(screen.queryByText(/Monatsstunden/)).not.toBeInTheDocument()
    expect(screen.queryByText(/unterscheidet sich/)).not.toBeInTheDocument()
    expect(within(table).getAllByRole('row')[3]).toHaveTextContent(/Gesamt9:00 h/)
    expect(screen.queryByText(/Gerundete Stunden/)).not.toBeInTheDocument()
  })

  test('works with an answer that has no adjustments (an older server)', async () => {
    api.getDashboard.mockResolvedValue(data)
    renderDashboard()

    expect(await screen.findByRole('table', { name: 'Abrechnung · September 2026' })).toBeInTheDocument()
  })

  test('has no detectable accessibility violations with the notes', async () => {
    const { container } = renderDashboard()
    await loaded()

    expect(await axe(container)).toHaveNoViolations()
  })
})
