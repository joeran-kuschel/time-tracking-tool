import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { act, renderWithRouter, screen, waitFor, within } from '../support/render'
import { Route, Routes, useLocation } from 'react-router'
import userEvent from '@testing-library/user-event'
import { axe } from '../support/axe'
import Reports from '@/pages/Reports'
import { api, ApiError } from '@/api'
import { activateLocale, switchLocale } from '@/i18n'
import { useSettings } from '@/hooks/useSettings'

vi.mock('@/api', async (importOriginal) => ({
  ...(await importOriginal()),
  api: { getReportOverview: vi.fn(), getMonthlyReport: vi.fn(), downloadPDF: vi.fn(), downloadCSV: vi.fn(), setReportStatus: vi.fn(), getSettings: vi.fn() },
}))

const customers = [{ id: 1, name: 'Muster GmbH' }, { id: 2, name: 'Neu AG' }]
const report = {
  entries: [
    { id: 2, project_id: 7, project_name: 'Website', hourly_rate: '95.00', start_time: '2026-09-21T08:00:00Z', end_time: '2026-09-21T09:30:00Z', description: 'Konzept' },
    { id: 1, project_id: 8, project_name: 'Wartung', hourly_rate: '80.00', start_time: '2026-09-17T08:00:00Z', end_time: '2026-09-17T09:00:00Z', description: null },
  ],
  totalHours: '2.50',
}
// The same report as the backend answers it with amounts=1
const reportWithAmounts = {
  ...report,
  entries: [{ ...report.entries[0], amount: '142.50' }, { ...report.entries[1], amount: '80.00' }],
  currency: 'EUR',
  totalAmount: '222.50',
  projects: [
    { projectId: 7, name: 'Website', hours: '1.50', hourlyRate: '95.00', amount: '142.50' },
    { projectId: 8, name: 'Wartung', hours: '1.00', hourlyRate: '80.00', amount: '80.00' },
  ],
}
// Answers like the backend: with amounts only when asked for
const answer = (customerId, month, year, amounts) => Promise.resolve(amounts ? reportWithAmounts : report)

// The page at an address like the app's, with the address shown so the tests can read it
function LocationDisplay() {
  return <p data-testid="path">{useLocation().pathname}</p>
}
// The settings of App (useSettings); a test changes settings.values.showAmounts to set where the checkbox starts
let settings
const reportsPage = (customerList = customers) => (
  <>
    <Routes><Route path="/reports/:customerId?/:yearMonth?" element={<Reports customers={customerList} settings={settings} />} /></Routes>
    <LocationDisplay />
  </>
)
const renderReports = (route = '/reports', customerList = customers) => renderWithRouter(reportsPage(customerList), { route })
const path = () => screen.getByTestId('path').textContent
// A project line such as "Website · 1:30 h": the duration is its own element, so match the text of the whole list item
const line = (text) => screen.getByText((_, element) => {
  if (element.tagName !== 'LI') return false
  const content = element.textContent.replace(/\s/g, ' ')
  return text instanceof RegExp ? text.test(content) : content === text
})
const findLine = (text) => waitFor(() => line(text))

async function selectCustomer(name) {
  await userEvent.selectOptions(screen.getByLabelText(/Kunde|Customer/), name)
}

beforeEach(() => {
  window.localStorage.clear()
  settings = { values: { showAmounts: false }, error: null, load: vi.fn(), save: vi.fn() }
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  // Only the date is fake, so the report opens in September 2026; userEvent still needs real timers
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 8, 22, 12, 0))
})

afterEach(() => {
  vi.useRealTimers()
})

describe('Reports', () => {
  test('shows the list of reports, not a report, at /reports', async () => {
    api.getReportOverview.mockResolvedValue({ reports: [], total: 0, months: [] })
    renderReports()

    expect(await screen.findByText('Keine Berichte gefunden.')).toBeInTheDocument()
    expect(api.getMonthlyReport).not.toHaveBeenCalled()
  })

  test('lists archived customers in a group named Archiviert, and their report can be opened', async () => {
    api.getMonthlyReport.mockResolvedValue(report)
    renderReports('/reports/99', [...customers, { id: 3, name: 'Alt AG', archived_at: '2026-09-01T10:00:00Z' }])

    expect(within(await screen.findByRole('group', { name: 'Archiviert' })).getAllByRole('option').map((o) => o.textContent)).toEqual(['Alt AG'])
    await selectCustomer('Alt AG')

    expect(api.getMonthlyReport).toHaveBeenCalledWith(3, 9, 2026, false, false)
  })

  test('shows the report of an archived customer opened by its address, with the customer selected', async () => {
    api.getMonthlyReport.mockResolvedValue(report)
    renderReports('/reports/3/2026-09', [...customers, { id: 3, name: 'Alt AG', archived_at: '2026-09-01T10:00:00Z' }])

    await findLine(/Website/)

    expect(screen.getByLabelText('Kunde')).toHaveValue('3')
  })

  test('links back to the list of all reports', async () => {
    api.getMonthlyReport.mockResolvedValue(report)
    renderReports('/reports/1')

    expect(await screen.findByRole('link', { name: 'Zurück zu allen Berichten' })).toHaveAttribute('href', '/reports')
  })

  test('loads the report of the current month as soon as a customer is selected', async () => {
    api.getMonthlyReport.mockResolvedValue(report)
    renderReports('/reports/99')

    await selectCustomer('Muster GmbH')

    expect(api.getMonthlyReport).toHaveBeenCalledWith(1, 9, 2026, false, false)
    expect(await screen.findByRole('heading', { name: 'Abrechnung Muster GmbH – September 2026' })).toBeInTheDocument()
  })

  test('opens with the customer it is given', async () => {
    api.getMonthlyReport.mockResolvedValue(report)
    renderReports('/reports/2')

    expect(screen.getByLabelText('Kunde')).toHaveValue('2')
    expect(await screen.findByRole('heading', { name: 'Abrechnung Neu AG – September 2026' })).toBeInTheDocument()
    expect(api.getMonthlyReport).toHaveBeenCalledWith(2, 9, 2026, false, false)
  })

  test('opens with the month it is given', async () => {
    api.getMonthlyReport.mockResolvedValue(report)
    renderReports('/reports/1/2026-08')

    expect(screen.getByRole('group', { name: 'Monat' })).toHaveTextContent('August 2026')
    expect(api.getMonthlyReport).toHaveBeenCalledWith(1, 8, 2026, false, false)
  })

  describe('address', () => {
    test('puts the chosen customer into the address and keeps the month', async () => {
      api.getMonthlyReport.mockResolvedValue(report)
      renderReports('/reports/99')

      await selectCustomer('Neu AG')

      expect(path()).toBe('/reports/2')
    })

    test('keeps the month of the address when another customer is chosen', async () => {
      api.getMonthlyReport.mockResolvedValue(report)
      renderReports('/reports/1/2026-08')

      await selectCustomer('Neu AG')

      expect(path()).toBe('/reports/2/2026-08')
      expect(api.getMonthlyReport).toHaveBeenLastCalledWith(2, 8, 2026, false, false)
    })

    test('writes the month into the address when stepping, across the turn of the year', async () => {
      api.getMonthlyReport.mockResolvedValue(report)
      renderReports('/reports/1/2026-01')

      await userEvent.click(screen.getByRole('button', { name: 'Vorheriger Monat' }))
      expect(path()).toBe('/reports/1/2025-12')
      await userEvent.click(screen.getByRole('button', { name: 'Nächster Monat' }))
      expect(path()).toBe('/reports/1/2026-01')
    })

    test('has no month to step through before a customer is chosen', () => {
      renderReports('/reports/99')

      expect(screen.getByRole('button', { name: 'Vorheriger Monat' })).toHaveAttribute('aria-disabled', 'true')
      expect(screen.getByRole('button', { name: 'Nächster Monat' })).toHaveAttribute('aria-disabled', 'true')
    })

    test('the month arrows do nothing before a customer is chosen', async () => {
      renderReports('/reports/99')

      await userEvent.click(screen.getByRole('button', { name: 'Nächster Monat' }))

      expect(path()).toBe('/reports/99')
    })

    test('the month arrows stop at the years an address can name', async () => {
      api.getMonthlyReport.mockResolvedValue(report)
      renderReports('/reports/1/9999-12')

      await userEvent.click(screen.getByRole('button', { name: 'Nächster Monat' }))
      expect(path()).toBe('/reports/1/9999-12')
    })

    test('shows no hint to select a customer next to the message about a missing one', () => {
      renderReports('/reports/99')

      expect(screen.queryByText('Wähle einen Kunden, um den Bericht zu sehen.')).not.toBeInTheDocument()
    })

    test('opens the current month for an address with only a customer', async () => {
      api.getMonthlyReport.mockResolvedValue(report)
      renderReports('/reports/1')

      expect(screen.getByRole('group', { name: 'Monat' })).toHaveTextContent('September 2026')
      await waitFor(() => expect(api.getMonthlyReport).toHaveBeenCalledWith(1, 9, 2026, false, false))
    })

    test('says so for a customer that does not exist, without asking the server', () => {
      renderReports('/reports/99/2026-08')

      expect(screen.getByRole('alert')).toHaveTextContent('Dieser Kunde existiert nicht (mehr).')
      expect(screen.getByRole('link', { name: 'Zurück zu Berichte' })).toHaveAttribute('href', '/reports')
      expect(screen.getByLabelText('Kunde')).toHaveValue('')
      expect(api.getMonthlyReport).not.toHaveBeenCalled()
    })

    test.each(['/reports/abc', '/reports/0'])('treats %s as a customer that does not exist', (route) => {
      renderReports(route)

      expect(screen.getByRole('alert')).toHaveTextContent('Dieser Kunde existiert nicht (mehr).')
    })

    test.each(['1e3', '99999999999999999999', '-1'])('treats the customer %s as one that does not exist', (id) => {
      renderReports(`/reports/${id}/2026-08`)

      expect(screen.getByRole('alert')).toHaveTextContent('Dieser Kunde existiert nicht (mehr).')
      expect(api.getMonthlyReport).not.toHaveBeenCalled()
    })

    test('loads the report once the customer shows up in the list, without a message before that matters', async () => {
      api.getMonthlyReport.mockResolvedValue(report)
      const ui = (list) => (
        <Routes><Route path="/reports/:customerId?/:yearMonth?" element={<Reports customers={list} settings={settings} />} /></Routes>
      )
      const { rerender } = renderWithRouter(ui([]), { route: '/reports/1/2026-08' })
      expect(api.getMonthlyReport).not.toHaveBeenCalled()

      rerender(ui(customers))

      await waitFor(() => expect(api.getMonthlyReport).toHaveBeenCalledWith(1, 8, 2026, false, false))
      expect(screen.queryByText('Dieser Kunde existiert nicht (mehr).')).not.toBeInTheDocument()
      expect(screen.getByLabelText('Kunde')).toHaveValue('1')
    })

    test('does not load the report again when the list of customers is reloaded', async () => {
      api.getMonthlyReport.mockResolvedValue(report)
      const ui = (list) => (
        <Routes><Route path="/reports/:customerId?/:yearMonth?" element={<Reports customers={list} settings={settings} />} /></Routes>
      )
      const { rerender } = renderWithRouter(ui(customers), { route: '/reports/1/2026-08' })
      await screen.findByText('Konzept')

      rerender(ui(customers.map((c) => ({ ...c }))))
      await waitFor(() => expect(screen.getByText('Konzept')).toBeInTheDocument())

      expect(api.getMonthlyReport).toHaveBeenCalledTimes(1)
    })

    test('says so when the customer of the address is deleted while the report is open', async () => {
      api.getMonthlyReport.mockResolvedValue(report)
      const ui = (list) => (
        <Routes><Route path="/reports/:customerId?/:yearMonth?" element={<Reports customers={list} settings={settings} />} /></Routes>
      )
      const { rerender } = renderWithRouter(ui(customers), { route: '/reports/1/2026-08' })
      await screen.findByText('Konzept')

      rerender(ui([customers[1]]))

      expect(await screen.findByRole('alert')).toHaveTextContent('Dieser Kunde existiert nicht (mehr).')
      expect(screen.queryByText('Konzept')).not.toBeInTheDocument()
    })

    test('has no accessibility violations for a customer that does not exist', async () => {
      const { container } = renderReports('/reports/99')
      expect(await axe(container)).toHaveNoViolations()
    })

    test.each(['foo', '2026-13', '2026-00', '2026-9', '26-09'])('shows the not-found page for the month %s', (month) => {
      renderReports(`/reports/1/${month}`)

      expect(screen.getByRole('heading', { level: 1, name: 'Seite nicht gefunden' })).toBeInTheDocument()
      expect(api.getMonthlyReport).not.toHaveBeenCalled()
    })
  })

  test('shows the status of the report as radio buttons in the report and saves a new one', async () => {
    api.getMonthlyReport.mockResolvedValue({ ...report, status: 'ready' })
    api.setReportStatus.mockResolvedValue({ customer_id: 1, month: 9, year: 2026, status: 'sent' })
    renderReports('/reports/1')
    const group = await screen.findByRole('group', { name: 'Status dieses Berichts' })
    expect(within(group).getAllByRole('radio').map((r) => r.parentElement.textContent)).toEqual(['Entwurf', 'Bereit zum Versand', 'Verschickt'])
    expect(within(group).getByRole('radio', { name: 'Bereit zum Versand' })).toBeChecked()
    // It is part of the report, not of the filters
    expect(screen.getByRole('region', { name: /Abrechnung|Report|Bericht/ })).toContainElement(group)

    await userEvent.click(within(group).getByRole('radio', { name: 'Verschickt' }))

    expect(api.setReportStatus).toHaveBeenCalledWith(1, 9, 2026, 'sent')
    expect(within(group).getByRole('radio', { name: 'Verschickt' })).toBeChecked()
    expect(await screen.findByText('Status gespeichert: Verschickt.')).toBeInTheDocument()
    expect(within(group).getByRole('radio', { name: 'Verschickt' })).toHaveFocus()
  })

  test('keeps the status and shows an error when saving it fails', async () => {
    api.getMonthlyReport.mockResolvedValue({ ...report, status: 'draft' })
    api.setReportStatus.mockRejectedValue(new ApiError(500, 'boom'))
    renderReports('/reports/1')
    const group = await screen.findByRole('group', { name: 'Status dieses Berichts' })

    await userEvent.click(within(group).getByRole('radio', { name: 'Verschickt' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Status der Abrechnung konnte nicht gespeichert werden.')
    expect(within(group).getByRole('radio', { name: 'Entwurf' })).toBeChecked()
    expect(screen.queryByText(/Status gespeichert/)).not.toBeInTheDocument()
  })

  test('does not change the status when the PDF or CSV is downloaded', async () => {
    api.getMonthlyReport.mockResolvedValue({ ...report, status: 'draft' })
    api.downloadPDF.mockResolvedValue()
    api.downloadCSV.mockResolvedValue()
    renderReports('/reports/1')
    await screen.findByRole('group', { name: 'Status dieses Berichts' })

    await userEvent.click(screen.getByRole('button', { name: /PDF/ }))
    await waitFor(() => expect(api.downloadPDF).toHaveBeenCalled())
    await userEvent.click(screen.getByRole('button', { name: /CSV/ }))
    await waitFor(() => expect(api.downloadCSV).toHaveBeenCalled())

    expect(api.setReportStatus).not.toHaveBeenCalled()
    expect(screen.getByRole('radio', { name: 'Entwurf' })).toBeChecked()
  })

  test('shows no status for a month without entries', async () => {
    api.getMonthlyReport.mockResolvedValue({ entries: [], totalHours: '0.00', status: 'draft' })
    renderReports('/reports/1')

    expect(await screen.findByText('Keine Einträge für diesen Zeitraum')).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Status dieses Berichts' })).not.toBeInTheDocument()
  })

  test('steps through the months, across the turn of the year', async () => {
    api.getMonthlyReport.mockResolvedValue({ entries: [], totalHours: '0.00' })
    renderReports('/reports/1')
    const month = screen.getByRole('group', { name: 'Monat' })

    await userEvent.click(within(month).getByRole('button', { name: 'Nächster Monat' }))
    expect(month).toHaveTextContent('Oktober 2026')
    expect(api.getMonthlyReport).toHaveBeenLastCalledWith(1, 10, 2026, false, false)

    for (let i = 0; i < 10; i++) await userEvent.click(within(month).getByRole('button', { name: 'Vorheriger Monat' }))
    expect(month).toHaveTextContent('Dezember 2025')
    expect(api.getMonthlyReport).toHaveBeenLastCalledWith(1, 12, 2025, false, false)
    expect(await screen.findByText('Keine Einträge für diesen Zeitraum')).toBeInTheDocument()
  })

  test('hides the old report while the next one loads', async () => {
    api.getMonthlyReport.mockResolvedValueOnce(report).mockReturnValueOnce(new Promise(() => {}))
    renderReports('/reports/1')
    await screen.findByText('Konzept')

    await selectCustomer('Neu AG')

    expect(screen.queryByText('Konzept')).not.toBeInTheDocument()
    expect(screen.getByText('Laden...')).toBeInTheDocument()
  })

  test('shows an error when the report fails to load', async () => {
    api.getMonthlyReport.mockRejectedValue(new ApiError(500, 'boom'))
    renderReports('/reports/99')

    await selectCustomer('Muster GmbH')

    expect(await screen.findByRole('alert')).toHaveTextContent('Bericht konnte nicht geladen werden.')
  })

  test('shows hours per entry, per project and in total without amounts by default, in German', async () => {
    api.getMonthlyReport.mockImplementation(answer)
    renderReports('/reports/1')

    const table = await screen.findByRole('table', { name: 'Abrechnung Muster GmbH – September 2026' })
    const rows = within(table).getAllByRole('row')
    expect(rows[1]).toHaveTextContent('21.9.2026WebsiteKonzept1:30 h')
    expect(rows[1]).not.toHaveTextContent('€')
    expect(rows[2]).toHaveTextContent('17.9.2026Wartung—1:00 h')
    expect(rows[3]).toHaveTextContent('Gesamt2:30 h')
    expect(rows[3]).not.toHaveTextContent('€')
    expect(within(table).queryByRole('columnheader', { name: 'Betrag' })).not.toBeInTheDocument()
    expect(screen.getByText('Gesamtstunden').nextElementSibling).toHaveTextContent('2:30 h')
    expect(screen.queryByText('Betrag (netto)')).not.toBeInTheDocument()
    expect(line('Website · 1:30 h')).toBeInTheDocument()
    expect(line('Wartung · 1:00 h')).toBeInTheDocument()
  })

  test('shows hourly rates and amounts per entry, per project and in total after ticking the box, in German', async () => {
    api.getMonthlyReport.mockImplementation(answer)
    renderReports('/reports/1')
    await screen.findByText('Konzept')

    await userEvent.click(screen.getByLabelText('Stundensatz und Beträge anzeigen'))

    const table = await screen.findByRole('table', { name: 'Abrechnung Muster GmbH – September 2026' })
    const rows = within(table).getAllByRole('row')
    expect(within(table).getByRole('columnheader', { name: 'Betrag' })).toBeInTheDocument()
    expect(rows[1]).toHaveTextContent('21.9.2026WebsiteKonzept1:30 h142,50 €')
    expect(rows[2]).toHaveTextContent('17.9.2026Wartung—1:00 h80,00 €')
    expect(rows[3]).toHaveTextContent('Gesamt2:30 h222,50 €')
    expect(screen.getByText('Gesamtstunden').nextElementSibling).toHaveTextContent('2:30 h')
    expect(screen.getByText('Betrag (netto)').nextElementSibling).toHaveTextContent('222,50 €')
    expect(line('Website · 1:30 h · 95,00 €/h · 142,50 €')).toBeInTheDocument()
    expect(line('Wartung · 1:00 h · 80,00 €/h · 80,00 €')).toBeInTheDocument()
  })

  test('shows the report in English with English month names and formats', async () => {
    switchLocale('en')
    settings.values.showAmounts = true
    api.getMonthlyReport.mockImplementation(answer)
    renderReports('/reports/1')

    expect(await screen.findByRole('heading', { name: 'Report Muster GmbH – September 2026' })).toBeInTheDocument()
    expect(screen.getByText('9/21/2026')).toBeInTheDocument()
    expect(screen.getByRole('row', { name: /Total/ })).toHaveTextContent('Total2:30 h€222.50')
    expect(line('Website · 1:30 h · €95.00/h · €142.50')).toBeInTheDocument()
    expect(screen.getByLabelText('Show hourly rate and amounts')).toBeChecked()
  })

  test('shows the server\'s amounts as they are, without float errors, and durations in whole minutes', async () => {
    const entry = (id, minutes, rate, amount) => ({
      id, project_id: 9, project_name: 'Support', hourly_rate: rate, description: `E${id}`,
      start_time: '2026-09-21T08:00:00Z', end_time: new Date(Date.UTC(2026, 8, 21, 8, minutes)).toISOString(), amount,
    })
    // 7 min at 99.99 is 11.67 and 13 min is 21.66; each is rounded to cents, together 33.33 (the sum 20 min is 33.33 too)
    const rounded = {
      entries: [entry(1, 7, '99.99', '11.67'), entry(2, 13, '99.99', '21.66')],
      currency: 'EUR',
      totalAmount: '33.33',
      projects: [{ projectId: 9, name: 'Support', hours: '0.33', hourlyRate: '99.99', amount: '33.33' }],
    }
    api.getMonthlyReport.mockResolvedValue(rounded)
    settings.values.showAmounts = true
    renderReports('/reports/1')

    expect(await findLine('Support · 0:20 h · 99,99 €/h · 33,33 €')).toBeInTheDocument()
    expect(screen.getByRole('row', { name: /Gesamt/ })).toHaveTextContent('Gesamt0:20 h33,33 €')
    expect(screen.getByText('E1').closest('tr')).toHaveTextContent('0:07 h11,67 €')
  })

  test.each([false, true])('rounds seconds like the PDF (half a minute counts as one): an entry of exactly +30 s and one of -30 s, option on: %s', async (on) => {
    const at = (seconds) => new Date(Date.UTC(2026, 8, 21, 8, 0, 0) + seconds * 1000).toISOString()
    const entry = (id, project, seconds, amount) => ({
      id, project_id: project, project_name: `P${project}`, hourly_rate: '80.00', description: `E${id}`,
      start_time: at(0), end_time: at(seconds), amount,
    })
    const data = { entries: [entry(1, 1, 30, '1.33'), entry(2, 2, -30, '0.00')], totalHours: '0.00' }
    if (on) {
      Object.assign(data, {
        totalAmount: '1.33',
        projects: [
          { projectId: 1, name: 'P1', hours: '0.02', hourlyRate: '80.00', amount: '1.33' },
          { projectId: 2, name: 'P2', hours: '0.00', hourlyRate: '80.00', amount: '0.00' },
        ],
      })
    }
    api.getMonthlyReport.mockResolvedValue(data)
    settings.values.showAmounts = on
    renderReports('/reports/1')

    expect((await screen.findByText('E1')).closest('tr')).toHaveTextContent('0:01 h')
    expect(screen.getByText('E2').closest('tr')).toHaveTextContent('-0:01 h')
    expect(screen.getByRole('row', { name: /Gesamt/ })).toHaveTextContent('Gesamt0:00 h')
    expect(line(/^P1 · 0:01 h/)).toBeInTheDocument()
    expect(line(/^P2 · 0:00 h/)).toBeInTheDocument()
  })

  test('counts 29 seconds as no minute', async () => {
    const at = (seconds) => new Date(Date.UTC(2026, 8, 21, 8, 0, 0) + seconds * 1000).toISOString()
    api.getMonthlyReport.mockResolvedValue({
      entries: [{ id: 1, project_id: 1, project_name: 'P1', hourly_rate: '80.00', description: 'E1', start_time: at(0), end_time: at(29) }],
      totalHours: '0.00',
    })
    renderReports('/reports/1')

    expect((await screen.findByText('E1')).closest('tr')).toHaveTextContent('0:00 h')
    expect(line(/^P1 · 0:00 h/)).toBeInTheDocument()
  })

  test.each([false, true])('counts an entry that ends before it starts as 0 hours in the project line, option on: %s', async (on) => {
    const entry = (id, start, end, amount) => ({
      id, project_id: 5, project_name: 'Mix', hourly_rate: '80.00', description: `E${id}`,
      start_time: `2026-09-21T${start}:00Z`, end_time: `2026-09-21T${end}:00Z`, amount,
    })
    const data = { entries: [entry(1, '08:00', '09:00', '80.00'), entry(2, '12:00', '10:30', '0.00')], totalHours: '-0.50' }
    if (on) {
      Object.assign(data, {
        totalAmount: '80.00',
        projects: [{ projectId: 5, name: 'Mix', hours: '1.00', hourlyRate: '80.00', amount: '80.00' }],
      })
    }
    api.getMonthlyReport.mockResolvedValue(data)
    settings.values.showAmounts = on
    renderReports('/reports/1')

    expect(await findLine(/^Mix · 1:00 h/)).toBeInTheDocument()
    expect(screen.getByText('E2').closest('tr')).toHaveTextContent('-1:30 h')
    expect(screen.getByRole('row', { name: /Gesamt/ })).toHaveTextContent('Gesamt-0:30 h')
    expect(screen.getByText('Gesamtstunden').nextElementSibling).toHaveTextContent('-0:30 h')
  })

  test('counts a running entry as 0 hours', async () => {
    const running = { id: 3, project_id: 7, project_name: 'Website', hourly_rate: '80.00', start_time: '2026-09-22T08:00:00Z', end_time: null, description: 'läuft', amount: '0.00' }
    api.getMonthlyReport.mockResolvedValue({ entries: [running], totalHours: '0.00' })
    renderReports('/reports/1')

    expect(await findLine('Website · 0:00 h')).toBeInTheDocument()
    expect(screen.getByText('Gesamtstunden').nextElementSibling).toHaveTextContent('0:00 h')
  })

  test('has the same total hours with and without amounts', async () => {
    api.getMonthlyReport.mockImplementation(answer)
    renderReports('/reports/1')
    await screen.findByText('Konzept')
    const total = () => screen.getByText('Gesamtstunden').nextElementSibling.textContent
    const without = total()

    await userEvent.click(screen.getByLabelText('Stundensatz und Beträge anzeigen'))
    await screen.findByText('Betrag (netto)')

    expect(total()).toBe(without)
  })

  describe('the amounts option', () => {
    const optionLabel = 'Stundensatz und Beträge anzeigen'

    test('is a native checkbox that is off by default and only shown once a customer is chosen', async () => {
      api.getMonthlyReport.mockImplementation(answer)
      renderReports('/reports/99')
      expect(screen.queryByLabelText(optionLabel)).not.toBeInTheDocument()

      await selectCustomer('Muster GmbH')

      const box = await screen.findByLabelText(optionLabel)
      expect(box).toHaveAttribute('type', 'checkbox')
      expect(box).not.toBeChecked()
      expect(box.closest('label')).toHaveClass('min-h-[2.75rem]')
    })

    test('is also shown for a month without entries', async () => {
      api.getMonthlyReport.mockResolvedValue({ entries: [], totalHours: '0.00' })
      renderReports('/reports/1')

      expect(await screen.findByText('Keine Einträge für diesen Zeitraum')).toBeInTheDocument()
      expect(screen.getByLabelText(optionLabel)).toBeInTheDocument()
    })

    test('asks for amounts when ticked and for none when unticked again', async () => {
      api.getMonthlyReport.mockImplementation(answer)
      renderReports('/reports/1')
      const box = await screen.findByLabelText(optionLabel)
      expect(api.getMonthlyReport).toHaveBeenLastCalledWith(1, 9, 2026, false, false)

      await userEvent.click(box)
      await screen.findByText('Betrag (netto)')
      expect(api.getMonthlyReport).toHaveBeenLastCalledWith(1, 9, 2026, true, false)

      await userEvent.click(box)
      await waitFor(() => expect(screen.queryByText('Betrag (netto)')).not.toBeInTheDocument())
      expect(api.getMonthlyReport).toHaveBeenLastCalledWith(1, 9, 2026, false, false)
    })

    test('keeps the focus on the checkbox after toggling', async () => {
      api.getMonthlyReport.mockImplementation(answer)
      renderReports('/reports/1')
      const box = await screen.findByLabelText(optionLabel)
      box.focus()

      await userEvent.keyboard(' ')
      await screen.findByText('Betrag (netto)')

      expect(box).toBeChecked()
      expect(screen.getByLabelText(optionLabel)).toBe(box)
      expect(box).toHaveFocus()
    })

    test('a change counts for this visit only: it is neither stored nor saved as the setting', async () => {
      api.getMonthlyReport.mockImplementation(answer)
      const { unmount } = renderReports('/reports/1')
      await userEvent.click(await screen.findByLabelText(optionLabel))
      await screen.findByText('Betrag (netto)')
      expect(window.localStorage.getItem('reportAmounts')).toBeNull()
      expect(settings.save).not.toHaveBeenCalled()
      unmount()

      renderReports('/reports/1')

      expect(await screen.findByLabelText(optionLabel)).not.toBeChecked()
      expect(api.getMonthlyReport).toHaveBeenLastCalledWith(1, 9, 2026, false, false)
    })

    test('keeps working when the browser blocks its storage', async () => {
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
      api.getMonthlyReport.mockImplementation(answer)
      renderReports('/reports/1')
      const box = await screen.findByLabelText(optionLabel)
      expect(box).not.toBeChecked()

      await userEvent.click(box)

      expect(box).toBeChecked()
      expect(await screen.findByText('Betrag (netto)')).toBeInTheDocument()
    })

    test('leaves the report status as it is', async () => {
      api.getMonthlyReport.mockImplementation((...args) => answer(...args).then((data) => ({ ...data, status: 'ready' })))
      renderReports('/reports/1')
      await screen.findByRole('group', { name: 'Status dieses Berichts' })

      await userEvent.click(screen.getByLabelText(optionLabel))

      await screen.findByText('Betrag (netto)')
      expect(screen.getByRole('radio', { name: 'Bereit zum Versand' })).toBeChecked()
      expect(api.setReportStatus).not.toHaveBeenCalled()
    })

    test('passes the choice to the PDF and the CSV download', async () => {
      api.getMonthlyReport.mockImplementation(answer)
      renderReports('/reports/1')
      await userEvent.click(await screen.findByRole('button', { name: 'PDF herunterladen' }))
      await waitFor(() => expect(screen.getByRole('button', { name: 'PDF herunterladen' })).toHaveAttribute('aria-disabled', 'false'))
      await userEvent.click(screen.getByRole('button', { name: 'CSV herunterladen' }))
      await waitFor(() => expect(screen.getByRole('button', { name: 'CSV herunterladen' })).toHaveAttribute('aria-disabled', 'false'))
      expect(api.downloadPDF).toHaveBeenLastCalledWith(1, 9, 2026, 'de', false, false)
      expect(api.downloadCSV).toHaveBeenLastCalledWith(1, 9, 2026, 'de', false, false)

      await userEvent.click(screen.getByLabelText(optionLabel))
      await userEvent.click(await screen.findByRole('button', { name: 'PDF herunterladen' }))
      await waitFor(() => expect(screen.getByRole('button', { name: 'PDF herunterladen' })).toHaveAttribute('aria-disabled', 'false'))
      await userEvent.click(screen.getByRole('button', { name: 'CSV herunterladen' }))

      expect(api.downloadPDF).toHaveBeenLastCalledWith(1, 9, 2026, 'de', true, false)
      expect(api.downloadCSV).toHaveBeenLastCalledWith(1, 9, 2026, 'de', true, false)
    })

    test('still shows the option after a failed load', async () => {
      api.getMonthlyReport.mockRejectedValueOnce(new ApiError(500, 'boom')).mockImplementation(answer)
      renderReports('/reports/1')
      expect(await screen.findByRole('alert')).toHaveTextContent('Bericht konnte nicht geladen werden.')

      await userEvent.click(screen.getByLabelText(optionLabel))

      expect(await screen.findByText('Betrag (netto)')).toBeInTheDocument()
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })

    test('has no detectable accessibility violations with the option on', async () => {
      settings.values.showAmounts = true
      api.getMonthlyReport.mockImplementation(answer)
      const { container } = renderReports('/reports/1')
      await screen.findByText('Betrag (netto)')

      expect(await axe(container)).toHaveNoViolations()
    })
  })

  describe('summing the hours per day and task', () => {
    const grouped = {
      ...report,
      entries: [
        { ...report.entries[0], task: 'Fix login', details: ['Konzept', 'Anruf'], count: 2, entryIds: [2, 3] },
        { ...report.entries[1], task: null },
      ],
    }

    test('is off at first and loads the report without it', async () => {
      switchLocale('en')
      api.getMonthlyReport.mockImplementation(answer)
      renderReports('/reports/1')
      await screen.findByText('Konzept')

      expect(screen.getByRole('checkbox', { name: 'Sum hours per day and task' })).not.toBeChecked()
      expect(api.getMonthlyReport).toHaveBeenLastCalledWith(1, 9, 2026, false, false)
    })

    test('loads the report again with the sum, and shows the task with the details of its entries', async () => {
      switchLocale('en')
      api.getMonthlyReport.mockImplementation((customerId, month, year, amounts, group) => Promise.resolve(group ? grouped : report))
      renderReports('/reports/1')
      await screen.findByText('Konzept')

      await userEvent.click(screen.getByRole('checkbox', { name: 'Sum hours per day and task' }))

      await waitFor(() => expect(api.getMonthlyReport).toHaveBeenLastCalledWith(1, 9, 2026, false, true))
      const row = (await screen.findByText('Fix login')).closest('tr')
      expect(row).toHaveTextContent('Fix login · Konzept; Anruf')
    })

    test('shows the task of a running entry, which is no group, in the summed report', async () => {
      switchLocale('en')
      const running = { ...report.entries[1], id: 9, end_time: null, task: 'Fix login', description: null }
      api.getMonthlyReport.mockImplementation((customerId, month, year, amounts, group) => Promise.resolve(group ? { ...report, entries: [running] } : report))
      renderReports('/reports/1')
      await screen.findByText('Konzept')

      await userEvent.click(screen.getByRole('checkbox', { name: 'Sum hours per day and task' }))

      expect(await screen.findByText('Fix login')).toBeInTheDocument()
    })

    test('shows no task in the detailed list, like the PDF and the CSV', async () => {
      switchLocale('en')
      api.getMonthlyReport.mockResolvedValue({ ...report, entries: [{ ...report.entries[0], task: 'Fix login' }, report.entries[1]] })
      renderReports('/reports/1')

      expect(await screen.findByText('Konzept')).toBeInTheDocument()
      expect(screen.queryByText('Fix login')).not.toBeInTheDocument()
    })

    test('the downloads follow the choice', async () => {
      switchLocale('en')
      api.getMonthlyReport.mockImplementation((customerId, month, year, amounts, group) => Promise.resolve(group ? grouped : report))
      renderReports('/reports/1')
      await userEvent.click(await screen.findByRole('checkbox', { name: 'Sum hours per day and task' }))
      await screen.findByText('Fix login')

      await userEvent.click(screen.getByRole('button', { name: 'Download PDF' }))
      await waitFor(() => expect(api.downloadPDF).toHaveBeenCalledWith(1, 9, 2026, 'en', false, true))
      await userEvent.click(screen.getByRole('button', { name: 'Download CSV' }))
      await waitFor(() => expect(api.downloadCSV).toHaveBeenCalledWith(1, 9, 2026, 'en', false, true))
    })

    test('together with the amounts it asks for both, and the downloads send both', async () => {
      switchLocale('en')
      api.getMonthlyReport.mockImplementation((customerId, month, year, amounts, group) => {
        const base = group ? grouped : report
        return Promise.resolve(amounts ? { ...base, entries: base.entries.map((entry) => ({ ...entry, amount: '10.00' })), currency: 'EUR', totalAmount: '20.00', projects: reportWithAmounts.projects } : base)
      })
      renderReports('/reports/1')
      await userEvent.click(await screen.findByRole('checkbox', { name: 'Show hourly rate and amounts' }))
      await userEvent.click(screen.getByRole('checkbox', { name: 'Sum hours per day and task' }))

      await waitFor(() => expect(api.getMonthlyReport).toHaveBeenLastCalledWith(1, 9, 2026, true, true))
      expect(await screen.findByText('Fix login')).toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'Download CSV' }))
      await waitFor(() => expect(api.downloadCSV).toHaveBeenCalledWith(1, 9, 2026, 'en', true, true))
    })

    test('switching it off again loads the detailed report', async () => {
      switchLocale('en')
      api.getMonthlyReport.mockImplementation((customerId, month, year, amounts, group) => Promise.resolve(group ? grouped : report))
      renderReports('/reports/1')
      const box = await screen.findByRole('checkbox', { name: 'Sum hours per day and task' })
      await userEvent.click(box)
      await screen.findByText('Fix login')

      await userEvent.click(box)

      await waitFor(() => expect(api.getMonthlyReport).toHaveBeenLastCalledWith(1, 9, 2026, false, false))
      await waitFor(() => expect(screen.queryByText('Fix login')).not.toBeInTheDocument())
    })

    test('a summed row of a task without descriptions shows the task alone', async () => {
      switchLocale('en')
      api.getMonthlyReport.mockImplementation((customerId, month, year, amounts, group) => Promise.resolve(
        group ? { ...report, entries: [{ ...report.entries[0], task: 'Fix login', description: null, details: [], count: 2, entryIds: [2, 3] }, report.entries[1]] } : report
      ))
      renderReports('/reports/1')
      await userEvent.click(await screen.findByRole('checkbox', { name: 'Sum hours per day and task' }))

      const row = (await screen.findByText('Fix login')).closest('tr')
      expect(row).not.toHaveTextContent('·')
    })

    test('an error loading the summed report is shown', async () => {
      switchLocale('en')
      api.getMonthlyReport.mockImplementation((customerId, month, year, amounts, group) => (group ? Promise.reject(new ApiError(500, 'boom')) : Promise.resolve(report)))
      renderReports('/reports/1')
      await userEvent.click(await screen.findByRole('checkbox', { name: 'Sum hours per day and task' }))

      expect(await screen.findByRole('alert')).toHaveTextContent('Report could not be loaded.')
    })

    test('is not offered before a customer is chosen', () => {
      switchLocale('en')
      renderReports('/reports')

      expect(screen.queryByRole('checkbox', { name: 'Sum hours per day and task' })).not.toBeInTheDocument()
    })

    test('has no accessibility violations', async () => {
      switchLocale('en')
      api.getMonthlyReport.mockImplementation(answer)
      const { container } = renderReports('/reports/1')
      await screen.findByText('Konzept')

      expect(await axe(container)).toHaveNoViolations()
    })
  })

  test('downloads the PDF in the current language, only when there are entries', async () => {
    switchLocale('en')
    api.getMonthlyReport.mockResolvedValueOnce({ entries: [], totalHours: '0.00' }).mockResolvedValueOnce(report)
    renderReports('/reports/1')
    await screen.findByText('No entries for this period')
    expect(screen.queryByRole('button', { name: 'Download PDF' })).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Next month' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Download PDF' }))

    expect(api.downloadPDF).toHaveBeenCalledWith(1, 10, 2026, 'en', false, false)
  })

  test('shows an error on the page when the download fails', async () => {
    api.getMonthlyReport.mockResolvedValue(report)
    api.downloadPDF.mockRejectedValue(new ApiError(500, 'Failed to generate PDF report'))
    renderReports('/reports/1')

    await userEvent.click(await screen.findByRole('button', { name: 'PDF herunterladen' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('PDF konnte nicht heruntergeladen werden. Bitte versuche es erneut.')
  })

  test('downloads the CSV in the current language, only when there are entries', async () => {
    switchLocale('en')
    api.getMonthlyReport.mockResolvedValueOnce({ entries: [], totalHours: '0.00' }).mockResolvedValueOnce(report)
    renderReports('/reports/1')
    await screen.findByText('No entries for this period')
    expect(screen.queryByRole('button', { name: 'Download CSV' })).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Next month' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Download CSV' }))

    expect(api.downloadCSV).toHaveBeenCalledWith(1, 10, 2026, 'en', false, false)
    expect(api.downloadPDF).not.toHaveBeenCalled()
  })

  test('names the CSV button in German', async () => {
    api.getMonthlyReport.mockResolvedValue(report)
    renderReports('/reports/1')

    expect(await screen.findByRole('button', { name: 'CSV herunterladen' })).toBeInTheDocument()
  })

  test('shows an error on the page when the CSV download fails', async () => {
    api.getMonthlyReport.mockResolvedValue(report)
    api.downloadCSV.mockRejectedValue(new ApiError(500, 'Failed to export CSV report'))
    renderReports('/reports/1')

    await userEvent.click(await screen.findByRole('button', { name: 'CSV herunterladen' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('CSV konnte nicht heruntergeladen werden. Bitte versuche es erneut.')
  })

  test('marks both download buttons disabled and ignores clicks while a download runs', async () => {
    api.getMonthlyReport.mockResolvedValue(report)
    let finish
    api.downloadCSV.mockReturnValue(new Promise((resolve) => { finish = resolve }))
    renderReports('/reports/1')
    const csv = await screen.findByRole('button', { name: 'CSV herunterladen' })
    const pdf = screen.getByRole('button', { name: 'PDF herunterladen' })
    expect(csv).toHaveAttribute('aria-disabled', 'false')

    await userEvent.click(csv)
    expect(csv).toHaveAttribute('aria-disabled', 'true')
    expect(pdf).toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(pdf)
    await userEvent.click(csv)
    expect(api.downloadPDF).not.toHaveBeenCalled()
    expect(api.downloadCSV).toHaveBeenCalledTimes(1)

    finish()
    await waitFor(() => expect(csv).toHaveAttribute('aria-disabled', 'false'))
    expect(pdf).toHaveAttribute('aria-disabled', 'false')
  })

  test('enables the buttons again after a failed download', async () => {
    api.getMonthlyReport.mockResolvedValue(report)
    api.downloadPDF.mockRejectedValue(new ApiError(500, 'Failed to generate PDF report'))
    renderReports('/reports/1')

    await userEvent.click(await screen.findByRole('button', { name: 'PDF herunterladen' }))
    await screen.findByRole('alert')

    expect(screen.getByRole('button', { name: 'CSV herunterladen' })).toHaveAttribute('aria-disabled', 'false')
  })

  test('ignores a click on CSV while the PDF downloads', async () => {
    api.getMonthlyReport.mockResolvedValue(report)
    let finish
    api.downloadPDF.mockReturnValue(new Promise((resolve) => { finish = resolve }))
    renderReports('/reports/1')
    const pdf = await screen.findByRole('button', { name: 'PDF herunterladen' })

    await userEvent.click(pdf)
    await userEvent.click(screen.getByRole('button', { name: 'CSV herunterladen' }))
    await userEvent.click(pdf)

    expect(api.downloadCSV).not.toHaveBeenCalled()
    expect(api.downloadPDF).toHaveBeenCalledTimes(1)
    finish()
    await waitFor(() => expect(pdf).toHaveAttribute('aria-disabled', 'false'))
  })

  test('ignores the keyboard on a busy download button and keeps focus on it', async () => {
    api.getMonthlyReport.mockResolvedValue(report)
    let finish
    api.downloadCSV.mockReturnValue(new Promise((resolve) => { finish = resolve }))
    renderReports('/reports/1')
    const csv = await screen.findByRole('button', { name: 'CSV herunterladen' })
    csv.focus()

    await userEvent.keyboard('{Enter}')
    await userEvent.keyboard('{Enter}')
    await userEvent.keyboard(' ')

    expect(api.downloadCSV).toHaveBeenCalledTimes(1)
    expect(csv).toHaveFocus()
    finish()
    await waitFor(() => expect(csv).toHaveAttribute('aria-disabled', 'false'))
  })

  test('allows a second CSV download after the first one finished', async () => {
    api.getMonthlyReport.mockResolvedValue(report)
    api.downloadCSV.mockResolvedValue(undefined)
    renderReports('/reports/1')
    const csv = await screen.findByRole('button', { name: 'CSV herunterladen' })

    await userEvent.click(csv)
    await waitFor(() => expect(csv).toHaveAttribute('aria-disabled', 'false'))
    await userEvent.click(csv)

    expect(api.downloadCSV).toHaveBeenCalledTimes(2)
  })

  test('tells that the server is not reachable when the CSV download cannot connect', async () => {
    api.getMonthlyReport.mockResolvedValue(report)
    api.downloadCSV.mockRejectedValue(new ApiError(0, 'Network error'))
    renderReports('/reports/1')

    await userEvent.click(await screen.findByRole('button', { name: 'CSV herunterladen' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('CSV konnte nicht heruntergeladen werden. Der Server ist nicht erreichbar.')
  })

  test('removes the CSV error when the next download succeeds', async () => {
    api.getMonthlyReport.mockResolvedValue(report)
    api.downloadCSV.mockRejectedValueOnce(new ApiError(500, 'x')).mockResolvedValueOnce(undefined)
    renderReports('/reports/1')
    const csv = await screen.findByRole('button', { name: 'CSV herunterladen' })

    await userEvent.click(csv)
    await screen.findByRole('alert')
    await userEvent.click(csv)

    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
  })

  test('has no detectable accessibility violations with the option off', async () => {
    api.getMonthlyReport.mockResolvedValue(report)
    const { container } = renderReports('/reports/1')
    await screen.findByText('Konzept')

    expect(await axe(container)).toHaveNoViolations()
  })
})

describe('Reports, the amounts setting', () => {
  const optionLabel = 'Stundensatz und Beträge anzeigen'

  test('starts with amounts when the setting is on, in the screen, the PDF and the CSV', async () => {
    settings.values.showAmounts = true
    api.getMonthlyReport.mockImplementation(answer)
    api.downloadPDF.mockResolvedValue()
    api.downloadCSV.mockResolvedValue()
    renderReports('/reports/1')

    expect(await screen.findByLabelText(optionLabel)).toBeChecked()
    expect(await screen.findByText('Betrag (netto)')).toBeInTheDocument()
    expect(api.getMonthlyReport).toHaveBeenCalledTimes(1)
    expect(api.getMonthlyReport).toHaveBeenCalledWith(1, 9, 2026, true, false)

    await userEvent.click(screen.getByRole('button', { name: 'PDF herunterladen' }))
    await waitFor(() => expect(api.downloadPDF).toHaveBeenCalledWith(1, 9, 2026, 'de', true, false))
    await userEvent.click(screen.getByRole('button', { name: 'CSV herunterladen' }))
    await waitFor(() => expect(api.downloadCSV).toHaveBeenCalledWith(1, 9, 2026, 'de', true, false))
  })

  test('starts without amounts when the setting is off', async () => {
    api.getMonthlyReport.mockImplementation(answer)
    renderReports('/reports/1')

    expect(await screen.findByLabelText(optionLabel)).not.toBeChecked()
    await screen.findByText('Konzept')
    expect(api.getMonthlyReport).toHaveBeenCalledTimes(1)
    expect(api.getMonthlyReport).toHaveBeenCalledWith(1, 9, 2026, false, false)
  })

  test('unticking for one report leaves the setting alone and the next month keeps the choice', async () => {
    settings.values.showAmounts = true
    api.getMonthlyReport.mockImplementation(answer)
    renderReports('/reports/1')
    await userEvent.click(await screen.findByLabelText(optionLabel))
    await waitFor(() => expect(api.getMonthlyReport).toHaveBeenLastCalledWith(1, 9, 2026, false, false))

    await userEvent.click(screen.getByRole('button', { name: 'Nächster Monat' }))

    await waitFor(() => expect(api.getMonthlyReport).toHaveBeenLastCalledWith(1, 10, 2026, false, false))
    expect(settings.save).not.toHaveBeenCalled()
    expect(settings.values.showAmounts).toBe(true)
  })

  test('waits for the settings before loading the report, and loads it once with the right choice', async () => {
    settings = { ...settings, values: null }
    api.getMonthlyReport.mockImplementation(answer)
    const { rerender } = renderReports('/reports/1')

    expect(await screen.findByText('Laden...')).toBeInTheDocument()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(api.getMonthlyReport).not.toHaveBeenCalled()

    settings = { ...settings, values: { showAmounts: true } }
    rerender(reportsPage())

    expect(await screen.findByText('Betrag (netto)')).toBeInTheDocument()
    expect(api.getMonthlyReport).toHaveBeenCalledTimes(1)
    expect(api.getMonthlyReport).toHaveBeenCalledWith(1, 9, 2026, true, false)
    expect(screen.getByLabelText(optionLabel)).toBeChecked()
  })

  test('falls back to no amounts and shows the error with a retry when the settings can not be loaded', async () => {
    settings = { ...settings, values: null, error: 'Einstellungen konnten nicht geladen werden. Bitte versuche es erneut.' }
    api.getMonthlyReport.mockImplementation(answer)
    renderReports('/reports/1')

    expect(await screen.findByRole('alert')).toHaveTextContent('Einstellungen konnten nicht geladen werden.')
    await screen.findByText('Konzept')
    expect(api.getMonthlyReport).toHaveBeenCalledWith(1, 9, 2026, false, false)
    expect(screen.getByLabelText(optionLabel)).not.toBeChecked()

    await userEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }))

    expect(settings.load).toHaveBeenCalledTimes(1)
  })

  test('follows the setting when a retry succeeds, as long as the checkbox was not touched', async () => {
    settings = { ...settings, values: null, error: 'Einstellungen konnten nicht geladen werden. Bitte versuche es erneut.' }
    api.getMonthlyReport.mockImplementation(answer)
    const { rerender } = renderReports('/reports/1')
    await screen.findByText('Konzept')

    settings = { ...settings, values: { showAmounts: true }, error: null }
    rerender(reportsPage())

    expect(await screen.findByText('Betrag (netto)')).toBeInTheDocument()
    expect(screen.getByLabelText(optionLabel)).toBeChecked()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('keeps the choice of the checkbox when the setting changes afterwards', async () => {
    settings.values.showAmounts = true
    api.getMonthlyReport.mockImplementation(answer)
    const { rerender } = renderReports('/reports/1')
    await userEvent.click(await screen.findByLabelText(optionLabel))
    await waitFor(() => expect(screen.getByLabelText(optionLabel)).not.toBeChecked())

    settings = { ...settings, values: { showAmounts: true } }
    rerender(reportsPage())

    expect(screen.getByLabelText(optionLabel)).not.toBeChecked()
    expect(api.getMonthlyReport).toHaveBeenLastCalledWith(1, 9, 2026, false, false)
  })

  test('follows a changed setting while the checkbox is untouched', async () => {
    api.getMonthlyReport.mockImplementation(answer)
    const { rerender } = renderReports('/reports/1')
    await screen.findByText('Konzept')

    settings = { ...settings, values: { showAmounts: true } }
    rerender(reportsPage())

    expect(await screen.findByText('Betrag (netto)')).toBeInTheDocument()
    expect(screen.getByLabelText(optionLabel)).toBeChecked()
  })

  test('treats loaded settings without showAmounts as off', async () => {
    settings = { ...settings, values: {} }
    api.getMonthlyReport.mockImplementation(answer)
    renderReports('/reports/1')

    await screen.findByText('Konzept')
    expect(screen.getByLabelText(optionLabel)).not.toBeChecked()
    expect(api.getMonthlyReport).toHaveBeenCalledWith(1, 9, 2026, false, false)
  })

  test('shows the retry in English after a language switch', async () => {
    settings = { ...settings, values: null, error: 'Settings could not be loaded.' }
    api.getMonthlyReport.mockImplementation(answer)
    renderReports('/reports/1')
    await screen.findByText('Konzept')

    switchLocale('en')

    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument()
    expect(screen.getByLabelText('Show hourly rate and amounts')).not.toBeChecked()
  })

  test('shows Loading and no report while the settings are still loading, without an error', async () => {
    settings = { ...settings, values: null, error: null }
    renderReports('/reports/1')

    expect(await screen.findByText('Laden...')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Erneut versuchen' })).not.toBeInTheDocument()
  })

  test('keeps focus on the checkbox after toggling', async () => {
    api.getMonthlyReport.mockImplementation(answer)
    renderReports('/reports/1')
    const box = await screen.findByLabelText(optionLabel)
    await screen.findByText('Konzept')

    await userEvent.click(box)
    await screen.findByText('Betrag (netto)')

    expect(box).toHaveFocus()
  })

  test('shows no settings error once the settings are loaded (an old failed save is not its business)', async () => {
    settings = { ...settings, error: 'Einstellungen konnten nicht gespeichert werden. Bitte versuche es erneut.' }
    api.getMonthlyReport.mockImplementation(answer)
    renderReports('/reports/1')
    await screen.findByText('Konzept')

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

// A report whose hours the server rounded to quarter hours, up (billed_hours): 65 min is 1.25 h, 20 min is 0.50 h
const roundedEntries = [
  { id: 2, project_id: 7, project_name: 'Website', hourly_rate: '95.00', start_time: '2026-09-21T08:00:00Z', end_time: '2026-09-21T09:05:00Z', description: 'Konzept', billed_hours: '1.25' },
  { id: 1, project_id: 8, project_name: 'Wartung', hourly_rate: '80.00', start_time: '2026-09-17T08:00:00Z', end_time: '2026-09-17T08:20:00Z', description: null, billed_hours: '0.50' },
]
const roundedReport = { entries: roundedEntries, totalHours: '1.75', rounding: { minutes: 15, direction: 'up' } }
const roundedReportWithAmounts = {
  ...roundedReport,
  entries: [{ ...roundedEntries[0], amount: '118.75' }, { ...roundedEntries[1], amount: '40.00' }],
  currency: 'EUR',
  totalAmount: '158.75',
  projects: [
    { projectId: 7, name: 'Website', hours: '1.25', hourlyRate: '95.00', amount: '118.75' },
    { projectId: 8, name: 'Wartung', hours: '0.50', hourlyRate: '80.00', amount: '40.00' },
  ],
}

describe('Reports with rounded hours', () => {
  beforeEach(() => {
    settings.values.showRoundingNote = true
  })

  test('shows the rounded hours of each entry, the project lines and the total, and names the rule', async () => {
    api.getMonthlyReport.mockResolvedValue(roundedReport)
    renderReports('/reports/1')

    expect(await screen.findByText('Konzept')).toBeInTheDocument()
    expect(screen.getByText('Konzept').closest('tr')).toHaveTextContent('1:15 h')
    expect(screen.getByText('—').closest('tr')).toHaveTextContent('0:30 h')
    expect(screen.getByRole('row', { name: /Gesamt/ })).toHaveTextContent('Gesamt1:45 h')
    expect(screen.getByText('Gesamtstunden').nextElementSibling).toHaveTextContent('1:45 h')
    expect(line('Website · 1:15 h')).toBeInTheDocument()
    expect(line('Wartung · 0:30 h')).toBeInTheDocument()
    expect(screen.getByText('Stunden auf Viertelstunden aufgerundet.')).toBeInTheDocument()
  })

  test('shows the rounded hours with amounts, where hours x rate is the amount on every row', async () => {
    api.getMonthlyReport.mockResolvedValue(roundedReportWithAmounts)
    renderReports('/reports/1')

    expect(await screen.findByText('Konzept')).toBeInTheDocument()
    expect(screen.getByText('Konzept').closest('tr')).toHaveTextContent('1:15 h118,75 €')
    expect(screen.getByRole('row', { name: /Gesamt/ })).toHaveTextContent('Gesamt1:45 h158,75 €')
    expect(line('Website · 1:15 h · 95,00 €/h · 118,75 €')).toBeInTheDocument()
  })

  test.each([
    [{ minutes: 15, direction: 'up' }, 'en', 'Hours rounded up to quarter hours.'],
    [{ minutes: 30, direction: 'up' }, 'en', 'Hours rounded up to half hours.'],
    [{ minutes: 15, direction: 'nearest' }, 'en', 'Hours rounded to the nearest quarter hour.'],
    [{ minutes: 30, direction: 'nearest' }, 'en', 'Hours rounded to the nearest half hour.'],
    [{ minutes: 30, direction: 'nearest' }, 'de', 'Stunden auf die nächstgelegene halbe Stunde gerundet.'],
    [{ minutes: 30, direction: 'up' }, 'de', 'Stunden auf halbe Stunden aufgerundet.'],
    [{ minutes: 15, direction: 'nearest' }, 'de', 'Stunden auf die nächstgelegene Viertelstunde gerundet.'],
    [{ minutes: 60, direction: 'up' }, 'de', 'Stunden auf volle Stunden aufgerundet.'],
    [{ minutes: 5, direction: 'nearest' }, 'de', 'Stunden auf die nächstgelegenen 5 Minuten gerundet.'],
    [{ minutes: 10, direction: 'up' }, 'en', 'Hours rounded up to steps of 10 minutes.'],
    [{ minutes: 60, direction: 'nearest' }, 'en', 'Hours rounded to the nearest full hour.'],
  ])('names the rule %j in %s', async (rounding, locale, sentence) => {
    switchLocale(locale)
    api.getMonthlyReport.mockResolvedValue({ ...roundedReport, rounding })
    renderReports('/reports/1')

    expect(await screen.findByText(sentence)).toBeInTheDocument()
  })

  test('names no rule while the setting for the sentence is off, but still shows the rounded hours', async () => {
    settings.values.showRoundingNote = false
    api.getMonthlyReport.mockResolvedValue(roundedReport)
    renderReports('/reports/1')

    await screen.findByText('Konzept')

    expect(screen.queryByText(/gerundet/)).not.toBeInTheDocument()
    expect(screen.queryByText(/aufgerundet/)).not.toBeInTheDocument()
    expect(screen.getByText('Konzept').closest('tr')).toHaveTextContent('1:15 h')
    expect(screen.getByRole('row', { name: /Gesamt/ })).toHaveTextContent('Gesamt1:45 h')
  })

  test('names no rule while the settings could not be loaded', async () => {
    settings.values = null
    settings.error = 'Einstellungen konnten nicht geladen werden. Bitte versuche es erneut.'
    api.getMonthlyReport.mockResolvedValue(roundedReport)
    renderReports('/reports/1')

    await screen.findByText('Konzept')

    expect(screen.queryByText(/aufgerundet/)).not.toBeInTheDocument()
  })

  test('names no rule and shows the exact hours when the report is not rounded', async () => {
    api.getMonthlyReport.mockResolvedValue(report)
    renderReports('/reports/1')

    await screen.findByText('Konzept')

    expect(screen.queryByText(/gerundet/)).not.toBeInTheDocument()
    expect(screen.getByText('Konzept').closest('tr')).toHaveTextContent('1:30 h')
  })

  test('an entry without billed hours (running, or ending before it starts) counts as before', async () => {
    const running = { id: 3, project_id: 7, project_name: 'Website', hourly_rate: '95.00', start_time: '2026-09-22T08:00:00Z', end_time: null, description: 'läuft', billed_hours: null }
    const backwards = { id: 4, project_id: 7, project_name: 'Website', hourly_rate: '95.00', start_time: '2026-09-22T12:00:00Z', end_time: '2026-09-22T11:00:00Z', description: 'rückwärts', billed_hours: null }
    api.getMonthlyReport.mockResolvedValue({ ...roundedReport, entries: [roundedEntries[0], running, backwards], totalHours: '0.25' })
    renderReports('/reports/1')

    expect(await screen.findByText('läuft')).toBeInTheDocument()
    expect(screen.getByText('läuft').closest('tr')).toHaveTextContent('0:00 h')
    expect(screen.getByText('rückwärts').closest('tr')).toHaveTextContent('-1:00 h')
    expect(screen.getByRole('row', { name: /Gesamt/ })).toHaveTextContent('Gesamt0:15 h')
  })

  test('has no detectable accessibility violations with the rounding sentence, in German and English', async () => {
    api.getMonthlyReport.mockResolvedValue(roundedReportWithAmounts)
    settings.values.showAmounts = true
    const { container } = renderReports('/reports/1')
    await screen.findByText('Konzept')
    expect(await axe(container)).toHaveNoViolations()

    switchLocale('en')

    expect(await screen.findByText('Hours rounded up to quarter hours.')).toBeInTheDocument()
    expect(await axe(container)).toHaveNoViolations()
  })
})

// With the real useSettings (as App uses it): a retry clears the error for a moment, like in the app
describe('Reports, retrying the settings', () => {
  const optionLabel = 'Stundensatz und Beträge anzeigen'
  const retryName = 'Erneut versuchen'
  function LiveReports() {
    return <Reports customers={customers} settings={useSettings()} />
  }
  const renderLive = () => renderWithRouter(
    <Routes><Route path="/reports/:customerId?/:yearMonth?" element={<LiveReports />} /></Routes>,
    { route: '/reports/1' }
  )
  const deferred = () => {
    let resolve, reject
    const promise = new Promise((res, rej) => { resolve = res; reject = rej })
    return { promise, resolve, reject }
  }

  test('keeps the button and its focus while loading again, and does not load the report again when the retry fails', async () => {
    const retry = deferred()
    api.getSettings.mockRejectedValueOnce(new ApiError(500, 'boom')).mockReturnValueOnce(retry.promise)
    api.getMonthlyReport.mockImplementation(answer)
    renderLive()
    await screen.findByRole('alert')
    await screen.findByText('Konzept')
    expect(api.getMonthlyReport).toHaveBeenCalledTimes(1)
    screen.getByRole('button', { name: retryName }).focus()

    await userEvent.keyboard('{Enter}')

    const button = screen.getByRole('button', { name: retryName })
    expect(button).toHaveFocus()
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByText('Konzept')).toBeInTheDocument()
    expect(screen.queryByText('Laden...')).not.toBeInTheDocument()

    retry.reject(new ApiError(500, 'boom'))
    expect(await screen.findByRole('alert')).toBeInTheDocument()

    expect(screen.getByRole('button', { name: retryName })).toBe(button)
    expect(button).toHaveFocus()
    expect(button).not.toHaveAttribute('aria-disabled', 'true')
    expect(api.getMonthlyReport).toHaveBeenCalledTimes(1)
  })

  test('ignores a second click while the retry runs', async () => {
    const retry = deferred()
    api.getSettings.mockRejectedValueOnce(new ApiError(500, 'boom')).mockReturnValueOnce(retry.promise)
    api.getMonthlyReport.mockImplementation(answer)
    renderLive()
    await screen.findByRole('alert')

    await userEvent.click(screen.getByRole('button', { name: retryName }))
    await userEvent.click(screen.getByRole('button', { name: retryName }))

    expect(api.getSettings).toHaveBeenCalledTimes(2)
    retry.resolve({ showAmounts: false })
    await waitFor(() => expect(screen.queryByRole('button', { name: retryName })).not.toBeInTheDocument())
  })

  test('follows the setting when the retry succeeds: one more report, with amounts, and the error is gone', async () => {
    api.getSettings.mockRejectedValueOnce(new ApiError(500, 'boom')).mockResolvedValueOnce({ showAmounts: true })
    api.getMonthlyReport.mockImplementation(answer)
    renderLive()
    await screen.findByRole('alert')
    await screen.findByText('Konzept')

    await userEvent.click(screen.getByRole('button', { name: retryName }))

    expect(await screen.findByText('Betrag (netto)')).toBeInTheDocument()
    expect(screen.getByLabelText(optionLabel)).toBeChecked()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(api.getMonthlyReport).toHaveBeenCalledTimes(2)
    expect(api.getMonthlyReport).toHaveBeenLastCalledWith(1, 9, 2026, true, false)
  })
})

describe('Reports, the amounts option in edge cases', () => {
  const optionLabel = 'Stundensatz und Beträge anzeigen'
  const deferred = () => {
    let resolve, reject
    const promise = new Promise((res, rej) => { resolve = res; reject = rej })
    return { promise, resolve, reject }
  }
  const money = (entries, projects, totalAmount) => ({ entries, projects, totalAmount, currency: 'EUR' })
  const entryOf = (id, extra = {}) => ({
    id, project_id: 7, project_name: 'Website', hourly_rate: '95.00', description: `E${id}`,
    start_time: '2026-09-21T08:00:00Z', end_time: '2026-09-21T09:00:00Z', amount: '95.00', ...extra,
  })

  test('toggles when the label text is clicked and names the box in English', async () => {
    switchLocale('en')
    api.getMonthlyReport.mockImplementation(answer)
    renderReports('/reports/1')
    await screen.findByText('Konzept')

    await userEvent.click(screen.getByText('Show hourly rate and amounts'))

    expect(screen.getByRole('checkbox', { name: 'Show hourly rate and amounts' })).toBeChecked()
    expect(await screen.findByText('Amount (net)')).toBeInTheDocument()
  })

  test.each([['de', 'Betrag (netto)'], ['en', 'Amount (net)']])('has no accessibility violations with the option on and off in %s', async (locale, amountCard) => {
    switchLocale(locale)
    api.getMonthlyReport.mockImplementation(answer)
    const { container } = renderReports('/reports/1')
    // The first checkbox is the amounts option, the second sums the hours per day and task
    await userEvent.click((await screen.findAllByRole('checkbox'))[0])
    await screen.findByText(amountCard)
    expect(await axe(container)).toHaveNoViolations()

    await userEvent.click(screen.getAllByRole('checkbox')[0])
    await waitFor(() => expect(screen.queryByText(amountCard)).not.toBeInTheDocument())
    expect(await axe(container)).toHaveNoViolations()
  })

  test.each(['true', 'yes', '1'])('ignores and removes the choice the browser used to remember (%j)', async (stored) => {
    window.localStorage.setItem('reportAmounts', stored)
    api.getMonthlyReport.mockImplementation(answer)
    renderReports('/reports/1')

    expect(await screen.findByLabelText(optionLabel)).not.toBeChecked()
    expect(api.getMonthlyReport).toHaveBeenLastCalledWith(1, 9, 2026, false, false)
    expect(window.localStorage.getItem('reportAmounts')).toBeNull()
  })

  test('works when the browser blocks its storage', async () => {
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new Error('blocked') })
    api.getMonthlyReport.mockImplementation(answer)
    renderReports('/reports/1')

    expect(await screen.findByLabelText(optionLabel)).not.toBeChecked()
  })

  test('shows the answer of the last choice when the answers arrive out of order', async () => {
    const off = deferred()
    const on = deferred()
    api.getMonthlyReport.mockImplementation((c, m, y, amounts) => (amounts ? on.promise : off.promise))
    renderReports('/reports/1')
    await userEvent.click(await screen.findByLabelText(optionLabel))
    expect(api.getMonthlyReport).toHaveBeenCalledTimes(2)

    on.resolve(reportWithAmounts)
    expect(await screen.findByText('Betrag (netto)')).toBeInTheDocument()
    off.resolve(report)
    await new Promise((resolve) => setTimeout(resolve, 20))

    expect(screen.getByText('Betrag (netto)')).toBeInTheDocument()
    expect(screen.getByLabelText(optionLabel)).toBeChecked()
  })

  test('ignores a late answer for a toggle that was undone', async () => {
    const first = deferred()
    api.getMonthlyReport.mockImplementation((c, m, y, amounts) => (amounts ? first.promise : Promise.resolve(report)))
    renderReports('/reports/1')
    await screen.findByText('Konzept')
    await userEvent.click(screen.getByLabelText(optionLabel))
    await userEvent.click(screen.getByLabelText(optionLabel))
    await waitFor(() => expect(screen.getByText('Gesamtstunden')).toBeInTheDocument())

    first.resolve(reportWithAmounts)
    await new Promise((resolve) => setTimeout(resolve, 20))

    expect(screen.queryByText('Betrag (netto)')).not.toBeInTheDocument()
    expect(screen.getByLabelText(optionLabel)).not.toBeChecked()
  })

  test('ignores a late answer of the old month after toggling and changing the month', async () => {
    const old = deferred()
    api.getMonthlyReport.mockImplementation((c, month, y, amounts) => {
      if (month === 9 && amounts) return old.promise
      return Promise.resolve({ entries: [entryOf(5, { description: 'Oktober' })], totalHours: '1.00' })
    })
    renderReports('/reports/1')
    await userEvent.click(await screen.findByLabelText(optionLabel))
    await userEvent.click(screen.getByRole('button', { name: 'Nächster Monat' }))
    await screen.findByText('Oktober')

    old.resolve(reportWithAmounts)
    await new Promise((resolve) => setTimeout(resolve, 20))

    expect(screen.getByText('Oktober')).toBeInTheDocument()
    expect(screen.queryByText('Konzept')).not.toBeInTheDocument()
  })

  test('shows the error and no stale report when the reload after ticking fails, and the box stays ticked', async () => {
    api.getMonthlyReport.mockImplementation((c, m, y, amounts) =>
      amounts ? Promise.reject(new ApiError(500, 'boom')) : Promise.resolve(report))
    renderReports('/reports/1')
    await screen.findByText('Konzept')

    await userEvent.click(screen.getByLabelText(optionLabel))

    expect(await screen.findByRole('alert')).toHaveTextContent('Bericht konnte nicht geladen werden.')
    expect(screen.queryByText('Konzept')).not.toBeInTheDocument()
    expect(screen.queryByText('Betrag (netto)')).not.toBeInTheDocument()
    expect(screen.getByLabelText(optionLabel)).toBeChecked()
  })

  test('shows no amounts for a stale report when the server leaves them out although they were asked for', async () => {
    settings.values.showAmounts = true
    api.getMonthlyReport.mockResolvedValue(report)
    renderReports('/reports/1')

    expect(await findLine('Website · 1:30 h')).toBeInTheDocument()
    expect(screen.queryByText('Betrag (netto)')).not.toBeInTheDocument()
  })

  test('formats rates and amounts of 1000 and more with thousands separators in both languages', async () => {
    const big = money(
      [entryOf(1, { amount: '1403.10', hourly_rate: '1403.10' })],
      [{ projectId: 7, name: 'Website', hours: '1.00', hourlyRate: '1403.10', amount: '1403.10' }],
      '1403.10',
    )
    settings.values.showAmounts = true
    api.getMonthlyReport.mockResolvedValue(big)
    renderReports('/reports/1')

    expect(await findLine('Website · 1:00 h · 1.403,10 €/h · 1.403,10 €')).toBeInTheDocument()
    expect(screen.getByRole('row', { name: /Gesamt/ })).toHaveTextContent('Gesamt1:00 h1.403,10 €')

    switchLocale('en')
    expect(await findLine('Website · 1:00 h · €1,403.10/h · €1,403.10')).toBeInTheDocument()
  })

  test('formats zero and very large amounts from the server', async () => {
    const odd = money(
      [entryOf(1, { amount: '0.00', hourly_rate: '0.00' }), entryOf(2, { project_id: 8, project_name: 'Groß', amount: '99999999.99' })],
      [
        { projectId: 7, name: 'Website', hours: '1.00', hourlyRate: '0.00', amount: '0.00' },
        { projectId: 8, name: 'Groß', hours: '1.00', hourlyRate: '99999999.99', amount: '99999999.99' },
      ],
      '99999999.99',
    )
    settings.values.showAmounts = true
    api.getMonthlyReport.mockResolvedValue(odd)
    renderReports('/reports/1')

    expect(await findLine('Website · 1:00 h · 0,00 €/h · 0,00 €')).toBeInTheDocument()
    expect(line('Groß · 1:00 h · 99.999.999,99 €/h · 99.999.999,99 €')).toBeInTheDocument()
    expect(screen.getByText('Betrag (netto)').nextElementSibling).toHaveTextContent('99.999.999,99 €')
  })

  test('keeps a long project name in its line with the rate and the amount', async () => {
    const name = 'Langzeitprojekt '.repeat(12).trim()
    const long = money([entryOf(1, { project_name: name })], [{ projectId: 7, name, hours: '1.00', hourlyRate: '95.00', amount: '95.00' }], '95.00')
    settings.values.showAmounts = true
    api.getMonthlyReport.mockResolvedValue(long)
    renderReports('/reports/1')

    expect(await findLine(`${name} · 1:00 h · 95,00 €/h · 95,00 €`)).toBeInTheDocument()
  })

  test('sums a negative entry and a running entry the same with and without amounts', async () => {
    const entries = [
      entryOf(1),
      entryOf(2, { start_time: '2026-09-21T12:00:00Z', end_time: '2026-09-21T11:00:00Z', amount: '0.00' }),
      entryOf(3, { start_time: '2026-09-22T08:00:00Z', end_time: null, amount: '0.00' }),
      entryOf(4, { project_id: 8, project_name: 'Wartung', start_time: '2026-09-23T08:00:00Z', end_time: '2026-09-23T08:07:00Z', amount: '11.08' }),
    ]
    const bothWays = {
      off: { entries, totalHours: '0.12' },
      on: money(entries, [
        { projectId: 7, name: 'Website', hours: '1.00', hourlyRate: '95.00', amount: '95.00' },
        { projectId: 8, name: 'Wartung', hours: '0.12', hourlyRate: '95.00', amount: '11.08' },
      ], '106.08'),
    }
    api.getMonthlyReport.mockImplementation((c, m, y, amounts) => Promise.resolve(amounts ? bothWays.on : bothWays.off))
    renderReports('/reports/1')
    const total = () => screen.getByText('Gesamtstunden').nextElementSibling.textContent
    await findLine('Website · 1:00 h')
    expect(screen.getByText('E2').closest('tr')).toHaveTextContent('-1:00 h')
    expect(line('Wartung · 0:07 h')).toBeInTheDocument()
    const off = total()

    await userEvent.click(screen.getByLabelText(optionLabel))
    await screen.findByText('Betrag (netto)')

    expect(off).toBe('0:07 h')
    expect(total()).toBe(off)
    expect(screen.getByRole('row', { name: /Gesamt/ })).toHaveTextContent('Gesamt0:07 h106,08 €')
  })

  test('does not reset the choice when the page is opened for another customer', async () => {
    settings.values.showAmounts = true
    api.getMonthlyReport.mockImplementation(answer)
    renderReports('/reports/1')
    await screen.findByText('Betrag (netto)')

    await selectCustomer('Neu AG')

    await waitFor(() => expect(api.getMonthlyReport).toHaveBeenLastCalledWith(2, 9, 2026, true, false))
    expect(screen.getByLabelText(optionLabel)).toBeChecked()
  })

  test('hands a download the state at the click, also when the box is ticked during it', async () => {
    const running = deferred()
    api.getMonthlyReport.mockImplementation(answer)
    api.downloadPDF.mockReturnValue(running.promise)
    renderReports('/reports/1')
    await userEvent.click(await screen.findByRole('button', { name: 'PDF herunterladen' }))

    await userEvent.click(screen.getByLabelText(optionLabel))
    running.resolve()
    await screen.findByText('Betrag (netto)')

    expect(api.downloadPDF).toHaveBeenCalledTimes(1)
    expect(api.downloadPDF).toHaveBeenCalledWith(1, 9, 2026, 'de', false, false)
    expect(screen.getByLabelText(optionLabel)).toBeChecked()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('still changes the status with the box on', async () => {
    settings.values.showAmounts = true
    api.getMonthlyReport.mockImplementation(answer)
    api.setReportStatus.mockResolvedValue({ status: 'sent' })
    renderReports('/reports/1')
    await screen.findByText('Betrag (netto)')

    await userEvent.click(screen.getByRole('radio', { name: 'Verschickt' }))

    expect(api.setReportStatus).toHaveBeenCalledWith(1, 9, 2026, 'sent')
    expect(screen.getByLabelText(optionLabel)).toBeChecked()
  })
})

describe('Reports in whole minutes', () => {
  const entryOf = (id, minutes, extra = {}) => ({
    id, project_id: 7, project_name: 'Website', hourly_rate: '95.00', description: `E${id}`,
    start_time: '2026-09-21T08:00:00Z', end_time: new Date(Date.UTC(2026, 8, 21, 8, minutes)).toISOString(), ...extra,
  })

  test.each([
    ['six entries rounded to 10 minutes', 6, '0.17'],
    ['twelve entries rounded to 5 minutes', 12, '0.08'],
  ])('%s add up to 1:00 h in the rows, the project line and the total, in both languages', async (_, count, billed) => {
    const entries = Array.from({ length: count }, (__, i) => entryOf(i + 1, 7, { billed_hours: billed }))
    api.getMonthlyReport.mockResolvedValue({ entries, totalHours: '1.00', rounding: { minutes: count === 6 ? 10 : 5, direction: 'up' } })
    renderReports('/reports/1')

    await findLine('Website · 1:00 h')
    expect(screen.getByRole('row', { name: /Gesamt/ })).toHaveTextContent('Gesamt1:00 h')
    expect(screen.getByText('Gesamtstunden').nextElementSibling).toHaveTextContent('1:00 h')
    expect(screen.getByText('E1').closest('tr')).toHaveTextContent(count === 6 ? '0:10 h' : '0:05 h')

    switchLocale('en')

    await findLine('Website · 1:00 h')
    expect(screen.getByRole('row', { name: /Total/ })).toHaveTextContent('Total1:00 h')
  })

  test('shows 1:05 h at 95.00 per hour with the amount 102,92 €', async () => {
    api.getMonthlyReport.mockResolvedValue({
      entries: [{ ...entryOf(1, 65), amount: '102.92' }],
      currency: 'EUR',
      totalAmount: '102.92',
      projects: [{ projectId: 7, name: 'Website', hours: '1.08', hourlyRate: '95.00', amount: '102.92' }],
    })
    settings.values.showAmounts = true
    renderReports('/reports/1')

    expect((await screen.findByText('E1')).closest('tr')).toHaveTextContent('1:05 h102,92 €')
    expect(line('Website · 1:05 h · 95,00 €/h · 102,92 €')).toBeInTheDocument()
    expect(screen.getByRole('row', { name: /Gesamt/ })).toHaveTextContent('Gesamt1:05 h102,92 €')
  })

  test('shows more than 99 hours in full', async () => {
    api.getMonthlyReport.mockResolvedValue({ entries: [entryOf(1, 6045)], totalHours: '100.75' })
    renderReports('/reports/1')

    expect(await findLine('Website · 100:45 h')).toBeInTheDocument()
  })

  test('has no detectable accessibility violations with the durations', async () => {
    api.getMonthlyReport.mockResolvedValue({ entries: [entryOf(1, 65), entryOf(2, -30)], totalHours: '0.58' })
    const { container } = renderReports('/reports/1')
    await screen.findByText('E1')

    expect(await axe(container)).toHaveNoViolations()
  })
})

describe('Reports: the language of the downloads', () => {
  const withLanguage = (language) => [{ id: 1, name: 'Muster GmbH', report_language: language }]
  const note = (text) => screen.findByText(text)

  afterEach(() => activateLocale('de'))

  test('says which own report language the PDF and CSV of the customer have', async () => {
    api.getMonthlyReport.mockResolvedValue(report)
    renderReports('/reports/1', withLanguage('en'))

    expect(await note('PDF und CSV sind auf Englisch (Berichtssprache dieses Kunden).')).toBeInTheDocument()
  })

  test('names German for a German customer', async () => {
    api.getMonthlyReport.mockResolvedValue(report)
    renderReports('/reports/1', withLanguage('de'))

    expect(await note('PDF und CSV sind auf Deutsch (Berichtssprache dieses Kunden).')).toBeInTheDocument()
  })

  test('says that a customer without a language uses the language of the app, in the active language', async () => {
    api.getMonthlyReport.mockResolvedValue(report)
    renderReports('/reports/1', withLanguage(null))

    expect(await note('PDF und CSV sind in der Sprache der App (Deutsch).')).toBeInTheDocument()

    switchLocale('en')
    expect(await note('The PDF and CSV are in the language of the app (English).')).toBeInTheDocument()
  })

  test('the note follows a language switch for a customer with an own language', async () => {
    api.getMonthlyReport.mockResolvedValue(report)
    renderReports('/reports/1', withLanguage('de'))
    await note('PDF und CSV sind auf Deutsch (Berichtssprache dieses Kunden).')

    switchLocale('en')

    expect(await note('The PDF and CSV are in German (the report language of this customer).')).toBeInTheDocument()
  })

  test('a customer record without the field (undefined) uses the language of the app', async () => {
    api.getMonthlyReport.mockResolvedValue(report)
    renderReports('/reports/1', [{ id: 1, name: 'Muster GmbH' }])

    expect(await note('PDF und CSV sind in der Sprache der App (Deutsch).')).toBeInTheDocument()
  })

  test('the note follows the customer chosen in the page', async () => {
    api.getMonthlyReport.mockResolvedValue(report)
    renderReports('/reports/1/2026-09', [{ id: 1, name: 'Muster GmbH', report_language: 'en' }, { id: 2, name: 'Neu AG', report_language: null }])
    await note('PDF und CSV sind auf Englisch (Berichtssprache dieses Kunden).')

    await userEvent.selectOptions(screen.getByLabelText('Kunde'), '2')

    expect(await note('PDF und CSV sind in der Sprache der App (Deutsch).')).toBeInTheDocument()
    expect(screen.queryByText(/Berichtssprache dieses Kunden/)).not.toBeInTheDocument()
  })

  test('describes both download buttons', async () => {
    api.getMonthlyReport.mockResolvedValue(report)
    renderReports('/reports/1', withLanguage('en'))
    await note('PDF und CSV sind auf Englisch (Berichtssprache dieses Kunden).')

    for (const name of ['PDF herunterladen', 'CSV herunterladen']) {
      expect(screen.getByRole('button', { name })).toHaveAccessibleDescription('PDF und CSV sind auf Englisch (Berichtssprache dieses Kunden).')
    }
  })

  test('the screen and its download request still follow the app language, the server applies the report language', async () => {
    api.getMonthlyReport.mockResolvedValue(report)
    api.downloadPDF.mockResolvedValue()
    renderReports('/reports/1', withLanguage('en'))

    await userEvent.click(await screen.findByRole('button', { name: 'PDF herunterladen' }))

    expect(api.downloadPDF).toHaveBeenCalledWith(1, 9, 2026, 'de', false, false)
    expect(await screen.findByRole('heading', { name: 'Abrechnung Muster GmbH – September 2026' })).toBeInTheDocument()
  })

  test('shows no note while there is nothing to download', async () => {
    api.getMonthlyReport.mockResolvedValue({ entries: [], totalHours: '0.00' })
    renderReports('/reports/1', withLanguage('en'))

    await screen.findByRole('heading', { name: 'Abrechnung Muster GmbH – September 2026' })

    expect(screen.queryByText(/PDF und CSV sind/)).not.toBeInTheDocument()
  })

  test('has no detectable accessibility violations', async () => {
    api.getMonthlyReport.mockResolvedValue(report)
    const { container } = renderReports('/reports/1', withLanguage('en'))
    await note('PDF und CSV sind auf Englisch (Berichtssprache dieses Kunden).')

    expect(await axe(container)).toHaveNoViolations()
  })
})

describe('Reports: the status choice in the report', () => {
  const groupName = 'Status dieses Berichts'
  const saved = (status) => ({ customer_id: 1, month: 9, year: 2026, status })
  const radio = (name) => screen.getByRole('radio', { name })

  afterEach(() => activateLocale('de'))

  test('starts on draft when the report has no status yet', async () => {
    api.getMonthlyReport.mockResolvedValue(report)
    renderReports('/reports/1')
    await screen.findByRole('group', { name: groupName })

    expect(radio('Entwurf')).toBeChecked()
    expect(screen.queryByText(/Status gespeichert/)).not.toBeInTheDocument()
  })

  test('announces the saved status politely, in a live region that exists before the first save', async () => {
    api.getMonthlyReport.mockResolvedValue({ ...report, status: 'draft' })
    api.setReportStatus.mockResolvedValue(saved('ready'))
    renderReports('/reports/1')
    const group = await screen.findByRole('group', { name: groupName })
    const live = group.parentElement.querySelector('[aria-live="polite"]')
    expect(live).toBeEmptyDOMElement()

    await userEvent.click(radio('Bereit zum Versand'))

    expect(await screen.findByText('Status gespeichert: Bereit zum Versand.')).toBe(live)
  })

  test('saves with the keyboard, using the arrow keys', async () => {
    api.getMonthlyReport.mockResolvedValue({ ...report, status: 'draft' })
    api.setReportStatus.mockResolvedValue(saved('ready'))
    renderReports('/reports/1')
    await screen.findByRole('group', { name: groupName })

    radio('Entwurf').focus()
    await userEvent.keyboard('{ArrowRight}')

    expect(api.setReportStatus).toHaveBeenCalledWith(1, 9, 2026, 'ready')
    expect(await screen.findByText('Status gespeichert: Bereit zum Versand.')).toBeInTheDocument()
    expect(radio('Bereit zum Versand')).toHaveFocus()
  })

  test('clears the saved message when another month is shown', async () => {
    api.getMonthlyReport.mockResolvedValue({ ...report, status: 'draft' })
    api.setReportStatus.mockResolvedValue(saved('sent'))
    renderReports('/reports/1')
    await screen.findByRole('group', { name: groupName })
    await userEvent.click(radio('Verschickt'))
    await screen.findByText('Status gespeichert: Verschickt.')

    await userEvent.click(within(screen.getByRole('group', { name: 'Monat' })).getByRole('button', { name: 'Vorheriger Monat' }))

    await screen.findByRole('group', { name: groupName })
    expect(screen.queryByText(/Status gespeichert/)).not.toBeInTheDocument()
  })

  test('clears the saved message when another customer is shown', async () => {
    api.getMonthlyReport.mockResolvedValue({ ...report, status: 'draft' })
    api.setReportStatus.mockResolvedValue(saved('sent'))
    renderReports('/reports/1')
    await screen.findByRole('group', { name: groupName })
    await userEvent.click(radio('Verschickt'))
    await screen.findByText('Status gespeichert: Verschickt.')

    await selectCustomer('Neu AG')

    await screen.findByRole('group', { name: groupName })
    expect(screen.queryByText(/Status gespeichert/)).not.toBeInTheDocument()
  })

  test('keeps the status when the amounts option is toggled after saving', async () => {
    // The first answer says draft; once the status is saved, the server answers with it
    api.getMonthlyReport
      .mockImplementationOnce((...args) => answer(...args).then((data) => ({ ...data, status: 'draft' })))
      .mockImplementation((...args) => answer(...args).then((data) => ({ ...data, status: 'sent' })))
    api.setReportStatus.mockResolvedValue(saved('sent'))
    renderReports('/reports/1')
    await screen.findByRole('group', { name: groupName })
    await userEvent.click(radio('Verschickt'))
    await screen.findByText('Status gespeichert: Verschickt.')

    await userEvent.click(screen.getByRole('checkbox', { name: /Beträge/ }))

    await screen.findByText('Betrag (netto)')
    expect(radio('Verschickt')).toBeChecked()
  })

  test('keeps the earlier status and shows the error when a later save fails because the server is unreachable', async () => {
    api.getMonthlyReport.mockResolvedValue({ ...report, status: 'draft' })
    api.setReportStatus.mockResolvedValueOnce(saved('ready')).mockRejectedValueOnce(new ApiError(0, 'offline'))
    renderReports('/reports/1')
    await screen.findByRole('group', { name: groupName })
    await userEvent.click(radio('Bereit zum Versand'))
    await screen.findByText('Status gespeichert: Bereit zum Versand.')

    await userEvent.click(radio('Verschickt'))

    expect(await screen.findByRole('alert')).toHaveTextContent('Status der Abrechnung konnte nicht gespeichert werden.')
    expect(radio('Bereit zum Versand')).toBeChecked()
    // The message of the earlier save is gone, so it does not stand beside the error
    expect(screen.queryByText(/Status gespeichert/)).not.toBeInTheDocument()
  })

  test('ignores a slow answer for an older change that arrives after a newer one', async () => {
    api.getMonthlyReport.mockResolvedValue({ ...report, status: 'draft' })
    let answerFirst
    api.setReportStatus
      .mockReturnValueOnce(new Promise((resolve) => { answerFirst = resolve }))
      .mockResolvedValueOnce(saved('sent'))
    renderReports('/reports/1')
    await screen.findByRole('group', { name: groupName })

    await userEvent.click(radio('Bereit zum Versand'))
    await userEvent.click(radio('Verschickt'))
    await screen.findByText('Status gespeichert: Verschickt.')
    await act(async () => answerFirst(saved('ready')))

    expect(radio('Verschickt')).toBeChecked()
    expect(screen.getByText('Status gespeichert: Verschickt.')).toBeInTheDocument()
  })

  test('shows the last saved status after two quick changes', async () => {
    api.getMonthlyReport.mockResolvedValue({ ...report, status: 'draft' })
    api.setReportStatus.mockImplementation((c, m, y, status) => Promise.resolve(saved(status)))
    renderReports('/reports/1')
    await screen.findByRole('group', { name: groupName })

    await userEvent.click(radio('Bereit zum Versand'))
    await userEvent.click(radio('Verschickt'))

    expect(api.setReportStatus).toHaveBeenCalledTimes(2)
    expect(await screen.findByText('Status gespeichert: Verschickt.')).toBeInTheDocument()
    expect(radio('Verschickt')).toBeChecked()
  })

  test('follows a language switch in the radio labels and in the saved message', async () => {
    api.getMonthlyReport.mockResolvedValue({ ...report, status: 'draft' })
    api.setReportStatus.mockResolvedValue(saved('ready'))
    renderReports('/reports/1')
    await screen.findByRole('group', { name: groupName })
    await userEvent.click(radio('Bereit zum Versand'))
    await screen.findByText('Status gespeichert: Bereit zum Versand.')

    act(() => switchLocale('en'))

    expect(await screen.findByText('Status saved: Ready to send.')).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Status of this report' })).toBeInTheDocument()
    expect(radio('Ready to send')).toBeChecked()
  })

  test('uses the English wording for a first save', async () => {
    activateLocale('en')
    api.getMonthlyReport.mockResolvedValue({ ...report, status: 'draft' })
    api.setReportStatus.mockResolvedValue(saved('sent'))
    renderReports('/reports/1')
    await screen.findByRole('group', { name: 'Status of this report' })

    await userEvent.click(radio('Sent'))

    expect(await screen.findByText('Status saved: Sent.')).toBeInTheDocument()
  })

  test('has no detectable accessibility violations with the status choice and the saved message', async () => {
    api.getMonthlyReport.mockResolvedValue({ ...report, status: 'draft' })
    api.setReportStatus.mockResolvedValue(saved('sent'))
    const { container } = renderReports('/reports/1')
    await screen.findByRole('group', { name: groupName })
    await userEvent.click(radio('Verschickt'))
    await screen.findByText('Status gespeichert: Verschickt.')

    expect(await axe(container)).toHaveNoViolations()
  })
})

// A report as the backend answers it with a billable unit of one hour (#91): Website 20 + 20 minutes and Wartung 10 minutes
// are billed as 1:00 h each, so the table gets an adjustment line per project and the total is 2:00 h
const unitEntries = [
  { id: 3, project_id: 7, project_name: 'Website', hourly_rate: '95.00', start_time: '2026-09-22T08:00:00Z', end_time: '2026-09-22T08:20:00Z', description: 'Konzept' },
  { id: 2, project_id: 8, project_name: 'Wartung', hourly_rate: '80.00', start_time: '2026-09-21T08:00:00Z', end_time: '2026-09-21T08:10:00Z', description: 'Update' },
  { id: 1, project_id: 7, project_name: 'Website', hourly_rate: '95.00', start_time: '2026-09-17T08:00:00Z', end_time: '2026-09-17T08:20:00Z', description: 'Design' },
]
const unitReport = {
  entries: unitEntries,
  billableUnit: 60,
  projects: [
    { projectId: 7, name: 'Website', hours: '1.00', adjustmentHours: '0.33' },
    { projectId: 8, name: 'Wartung', hours: '1.00', adjustmentHours: '0.83' },
  ],
  totalHours: '2.00',
}
const unitReportWithAmounts = {
  ...unitReport,
  entries: [{ ...unitEntries[0], amount: '31.67' }, { ...unitEntries[1], amount: '13.33' }, { ...unitEntries[2], amount: '31.67' }],
  currency: 'EUR',
  totalAmount: '175.00',
  projects: [
    { projectId: 7, name: 'Website', hours: '1.00', adjustmentHours: '0.33', hourlyRate: '95.00', amount: '95.00', adjustmentAmount: '31.66' },
    { projectId: 8, name: 'Wartung', hours: '1.00', adjustmentHours: '0.83', hourlyRate: '80.00', amount: '80.00', adjustmentAmount: '66.67' },
  ],
}

describe('Reports with a billable unit', () => {
  const total = () => screen.getByRole('row', { name: /Gesamt/ })

  test('adds a line per rounded project to the table, and the total is the billed hours', async () => {
    api.getMonthlyReport.mockResolvedValue(unitReport)
    renderReports('/reports/1')

    await screen.findByText('Konzept')

    const adjustments = screen.getAllByText('Aufrundung auf 1 Stunde').map((cell) => cell.closest('tr'))
    expect(adjustments).toHaveLength(2)
    expect(adjustments[0]).toHaveTextContent('Website')
    expect(adjustments[0]).toHaveTextContent('+0:20 h')
    expect(adjustments[1]).toHaveTextContent('Wartung')
    expect(adjustments[1]).toHaveTextContent('+0:50 h')
    // The rows 0:20 + 0:10 + 0:20 and the adjustments +0:20 + 0:50 make the 2:00 h
    expect(total()).toHaveTextContent('Gesamt2:00 h')
    expect(screen.getByText('Gesamtstunden').nextElementSibling).toHaveTextContent('2:00 h')
  })

  test('shows the hours of the projects as billed, without amounts', async () => {
    api.getMonthlyReport.mockResolvedValue(unitReport)
    renderReports('/reports/1')

    await screen.findByText('Konzept')

    expect(line('Website · 1:00 h')).toBeInTheDocument()
    expect(line('Wartung · 1:00 h')).toBeInTheDocument()
  })

  test('names the unit in a sentence', async () => {
    api.getMonthlyReport.mockResolvedValue(unitReport)
    renderReports('/reports/1')

    expect(await screen.findByText('Monatsstunden je Projekt auf volle Stunden aufgerundet.')).toBeInTheDocument()
  })

  test.each([
    [30, 'en', 'Monthly hours of each project rounded up to half hours.', 'Rounding up to 0.5 hours'],
    [60, 'en', 'Monthly hours of each project rounded up to full hours.', 'Rounding up to 1 hour'],
    [30, 'de', 'Monatsstunden je Projekt auf halbe Stunden aufgerundet.', 'Aufrundung auf 0,5 Stunden'],
  ])('names a unit of %i minutes in %s', async (unit, locale, sentence, label) => {
    switchLocale(locale)
    api.getMonthlyReport.mockResolvedValue({ ...unitReport, billableUnit: unit })
    renderReports('/reports/1')

    expect(await screen.findByText(sentence)).toBeInTheDocument()
    expect(screen.getAllByText(label)).toHaveLength(2)
  })

  test('names the unit even when the setting for the rounding sentence is off, next to the rule when it is on', async () => {
    settings.values.showRoundingNote = true
    api.getMonthlyReport.mockResolvedValue({ ...unitReport, rounding: { minutes: 15, direction: 'up' } })
    renderReports('/reports/1')

    expect(await screen.findByText('Stunden auf Viertelstunden aufgerundet.')).toBeInTheDocument()
    expect(screen.getByText('Monatsstunden je Projekt auf volle Stunden aufgerundet.')).toBeInTheDocument()
  })

  test('with amounts: the adjustment lines have their amount, the project lines show billed hours x rate, the total is the sum', async () => {
    settings.values.showAmounts = true
    api.getMonthlyReport.mockResolvedValue(unitReportWithAmounts)
    renderReports('/reports/1')

    await screen.findByText('Konzept')

    const adjustments = screen.getAllByText('Aufrundung auf 1 Stunde').map((cell) => cell.closest('tr'))
    expect(adjustments[0]).toHaveTextContent('+0:20 h+31,66 €')
    expect(adjustments[1]).toHaveTextContent('+0:50 h+66,67 €')
    expect(line('Website · 1:00 h · 95,00 €/h · 95,00 €')).toBeInTheDocument()
    expect(line('Wartung · 1:00 h · 80,00 €/h · 80,00 €')).toBeInTheDocument()
    expect(total()).toHaveTextContent('Gesamt2:00 h175,00 €')
  })

  test('a project exactly on the unit has no adjustment line', async () => {
    api.getMonthlyReport.mockResolvedValue({
      ...unitReport,
      projects: [{ projectId: 7, name: 'Website', hours: '1.00', adjustmentHours: '0.00' }, unitReport.projects[1]],
      totalHours: '2.00',
    })
    renderReports('/reports/1')

    await screen.findByText('Konzept')

    expect(screen.getAllByText('Aufrundung auf 1 Stunde')).toHaveLength(1)
    expect(screen.getByText('Aufrundung auf 1 Stunde').closest('tr')).toHaveTextContent('Wartung')
  })

  test('a project with only a running entry has 0:00 h and no adjustment line', async () => {
    const running = { id: 4, project_id: 7, project_name: 'Website', hourly_rate: '95.00', start_time: '2026-09-22T08:00:00Z', end_time: null, description: 'läuft' }
    api.getMonthlyReport.mockResolvedValue({ entries: [running], billableUnit: 60, projects: [{ projectId: 7, name: 'Website', hours: '0.00', adjustmentHours: '0.00' }], totalHours: '0.00' })
    renderReports('/reports/1')

    await screen.findByText('läuft')

    expect(screen.queryByText('Aufrundung auf 1 Stunde')).not.toBeInTheDocument()
    expect(total()).toHaveTextContent('Gesamt0:00 h')
    expect(line('Website · 0:00 h')).toBeInTheDocument()
  })

  test('a month without entries shows the unit sentence and the empty message, no adjustment', async () => {
    api.getMonthlyReport.mockResolvedValue({ entries: [], billableUnit: 60, projects: [], totalHours: '0.00' })
    renderReports('/reports/1')

    expect(await screen.findByText('Monatsstunden je Projekt auf volle Stunden aufgerundet.')).toBeInTheDocument()
    expect(screen.queryByText('Aufrundung auf 1 Stunde')).not.toBeInTheDocument()
  })

  test('a report without a unit has no adjustment line and no sentence about the unit', async () => {
    api.getMonthlyReport.mockResolvedValue(report)
    renderReports('/reports/1')

    await screen.findByText('Konzept')

    expect(screen.queryByText(/Aufrundung auf/)).not.toBeInTheDocument()
    expect(screen.queryByText(/je Projekt/)).not.toBeInTheDocument()
    expect(total()).toHaveTextContent('Gesamt2:30 h')
  })

  test('follows a language switch for the sentence and the adjustment lines', async () => {
    api.getMonthlyReport.mockResolvedValue(unitReport)
    renderReports('/reports/1')
    await screen.findByText('Konzept')

    switchLocale('en')

    expect(await screen.findByText('Monthly hours of each project rounded up to full hours.')).toBeInTheDocument()
    expect(screen.getAllByText('Rounding up to 1 hour')).toHaveLength(2)
  })

  test.each(['de', 'en'])('has no detectable accessibility violations in %s, without and with amounts', async (locale) => {
    switchLocale(locale)
    settings.values.showAmounts = true
    api.getMonthlyReport.mockImplementation((customerId, month, year, amounts) => Promise.resolve(amounts ? unitReportWithAmounts : unitReport))
    const { container } = renderReports('/reports/1')
    await screen.findByText('Konzept')
    expect(screen.getAllByText(locale === 'de' ? 'Aufrundung auf 1 Stunde' : 'Rounding up to 1 hour')).toHaveLength(2)
    expect(screen.getByRole('row', { name: /^(Gesamt|Total)/ })).toHaveTextContent(/175[.,]00/)
    expect(await axe(container)).toHaveNoViolations()
  })

  test.each(['de', 'en'])('has no detectable accessibility violations without amounts in %s', async (locale) => {
    switchLocale(locale)
    api.getMonthlyReport.mockResolvedValue(unitReport)
    const { container } = renderReports('/reports/1')
    await screen.findByText('Konzept')

    expect(await axe(container)).toHaveNoViolations()
  })
})
