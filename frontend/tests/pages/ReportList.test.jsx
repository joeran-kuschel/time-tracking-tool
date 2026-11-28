import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { act, renderWithRouter, screen, waitFor, within } from '../support/render'
import { Route, Routes, useLocation, useNavigate } from 'react-router'
import userEvent from '@testing-library/user-event'
import { axe } from '../support/axe'
import ReportList from '@/pages/ReportList'
import { api, ApiError } from '@/api'
import { switchLocale } from '@/i18n'

vi.mock('@/api', async (importOriginal) => ({
  ...(await importOriginal()),
  api: { getReportOverview: vi.fn(), downloadAllCSV: vi.fn() },
}))

const customers = [{ id: 1, name: 'Muster GmbH' }, { id: 2, name: 'Neu AG' }]
const row = (customerId, customerName, year, month, minutes, status = 'draft') => ({ customerId, customerName, year, month, minutes, status })
const page = {
  reports: [row(1, 'Muster GmbH', 2026, 10, 90, 'ready'), row(2, 'Neu AG', 2026, 9, 30), row(1, 'Muster GmbH', 2026, 9, 160, 'sent')],
  total: 3,
  months: ['2026-10', '2026-09'],
}

function LocationDisplay() {
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  return (
    <>
      <p data-testid="path">{pathname + search}</p>
      <button type="button" onClick={() => navigate(-1)}>Zurück</button>
      <button type="button" onClick={() => navigate(1)}>Vor</button>
    </>
  )
}
const renderList = (route = '/reports') => renderWithRouter(
  <>
    <Routes>
      <Route path="/start" element={<p>Start</p>} />
      <Route path="/reports" element={<ReportList customers={customers} />} />
      <Route path="/reports/:customerId/:yearMonth" element={<p>Ein Bericht</p>} />
    </Routes>
    <LocationDisplay />
  </>,
  { route }
)
const path = () => screen.getByTestId('path').textContent
const filters = { customerId: null, month: null }
const paging = { limit: 50, offset: 0 }

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  api.getReportOverview.mockResolvedValue(page)
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('ReportList', () => {
  test('loads the first page of all reports and shows them with hours and status, newest first', async () => {
    renderList()

    const table = await screen.findByRole('table', { name: 'Alle Berichte' })
    expect(api.getReportOverview).toHaveBeenCalledWith(filters, paging)
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows.map((r) => within(r).getAllByRole('cell').slice(0, 4).map((c) => c.textContent))).toEqual([
      ['Muster GmbH', 'Oktober 2026', '1:30 h', 'Bereit zum Versand'],
      ['Neu AG', 'September 2026', '0:30 h', 'Entwurf'],
      ['Muster GmbH', 'September 2026', '2:40 h', 'Verschickt'],
    ])
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Kunde', 'Monat', 'Stunden', 'Status', 'Aktionen'])
  })

  test('has a heading and says how many reports there are in a polite live region', async () => {
    renderList()

    expect(screen.getByRole('heading', { level: 1, name: 'Berichte' })).toBeInTheDocument()
    expect(screen.getByText('Laden...')).toBeInTheDocument()
    const status = await screen.findByText('3 Berichte')
    expect(status).toHaveAttribute('aria-live', 'polite')
  })

  test('opens a report with a link that names it', async () => {
    renderList()

    const link = await screen.findByRole('link', { name: 'Bericht öffnen: Neu AG, September 2026' })
    expect(link).toHaveAttribute('href', '/reports/2/2026-09')
    await userEvent.click(link)

    expect(path()).toBe('/reports/2/2026-09')
    expect(screen.getByText('Ein Bericht')).toBeInTheDocument()
  })

  test('says so when no report matches', async () => {
    api.getReportOverview.mockResolvedValue({ reports: [], total: 0, months: [] })
    renderList()

    expect(await screen.findByText('Keine Berichte gefunden.')).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })

  describe('filters', () => {
    test('fills the Month filter from the months that have reports', async () => {
      renderList()
      await screen.findByRole('table')

      const options = within(screen.getByLabelText('Monat')).getAllByRole('option').map((o) => o.textContent)

      expect(options).toEqual(['Alle Monate', 'Oktober 2026', 'September 2026'])
      expect(within(screen.getByLabelText('Kunde')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Alle Kunden', 'Muster GmbH', 'Neu AG'])
    })

    test('lists archived customers in a group of their own, and they can be chosen', async () => {
      const archived = { id: 3, name: 'Alt AG', archived_at: '2026-09-01T10:00:00Z' }
      renderWithRouter(
        <Routes><Route path="/reports" element={<ReportList customers={[...customers, archived]} />} /></Routes>,
        { route: '/reports?customer=3' }
      )
      await screen.findByRole('table')

      const select = screen.getByLabelText('Kunde')
      expect(within(select).getByRole('group', { name: 'Archiviert' })).toHaveTextContent('Alt AG')
      expect(select).toHaveValue('3')
      expect(api.getReportOverview).toHaveBeenCalledWith({ customerId: 3, month: null }, paging)
    })

    test('puts a chosen customer into the address, replaces the history entry and loads the list again', async () => {
      renderList(['/start', '/reports'])
      await screen.findByRole('table')

      await userEvent.selectOptions(screen.getByLabelText('Kunde'), 'Neu AG')

      expect(path()).toBe('/reports?customer=2')
      // Going back leaves the list: the filter did not add an entry of its own
      await userEvent.click(screen.getByRole('button', { name: 'Zurück' }))
      expect(path()).toBe('/start')
      await userEvent.click(screen.getByRole('button', { name: 'Vor' }))
      expect(path()).toBe('/reports?customer=2')
      await waitFor(() => expect(api.getReportOverview).toHaveBeenLastCalledWith({ customerId: 2, month: null }, paging))
    })

    test('puts a chosen month into the address next to the customer', async () => {
      renderList('/reports?customer=1')
      await screen.findByRole('table')

      await userEvent.selectOptions(screen.getByLabelText('Monat'), 'September 2026')

      expect(path()).toBe('/reports?customer=1&month=2026-09')
      await waitFor(() => expect(api.getReportOverview).toHaveBeenLastCalledWith({ customerId: 1, month: '2026-09' }, paging))
    })

    test('opens with the filters of the address', async () => {
      renderList('/reports?customer=1&month=2026-09')

      await screen.findByRole('table')
      expect(api.getReportOverview).toHaveBeenCalledWith({ customerId: 1, month: '2026-09' }, paging)
      expect(screen.getByLabelText('Kunde')).toHaveValue('1')
      expect(screen.getByLabelText('Monat')).toHaveValue('2026-09')
    })

    test('keeps a month of the address in the choices even when it has no report', async () => {
      renderList('/reports?month=2025-01')

      await screen.findByText('3 Berichte')
      expect(screen.getByLabelText('Monat')).toHaveValue('2025-01')
      expect(screen.getByRole('option', { name: 'Januar 2025' })).toBeInTheDocument()
    })

    test('has Reset filters only while a filter is set, and it clears the address', async () => {
      renderList()
      await screen.findByRole('table')
      expect(screen.queryByRole('button', { name: 'Filter zurücksetzen' })).not.toBeInTheDocument()

      await userEvent.selectOptions(screen.getByLabelText('Monat'), 'Oktober 2026')
      await userEvent.click(screen.getByRole('button', { name: 'Filter zurücksetzen' }))

      expect(path()).toBe('/reports')
      expect(screen.getByLabelText('Monat')).toHaveValue('')
      await waitFor(() => expect(api.getReportOverview).toHaveBeenLastCalledWith(filters, paging))
    })

    test('choosing All customers removes the customer from the address', async () => {
      renderList('/reports?customer=2&month=2026-09')
      await screen.findByRole('table')

      await userEvent.selectOptions(screen.getByLabelText('Kunde'), 'Alle Kunden')

      expect(path()).toBe('/reports?month=2026-09')
    })

    test.each(['/reports?customer=99', '/reports?customer=abc', '/reports?customer=0'])('shows a message for a customer that does not exist in %s', async (route) => {
      renderList(route)

      expect(await screen.findByRole('alert')).toHaveTextContent('Dieser Kunde existiert nicht (mehr).')
      expect(screen.getByRole('link', { name: 'Zurück zu Berichte' })).toHaveAttribute('href', '/reports')
      expect(api.getReportOverview).not.toHaveBeenCalled()
      expect(screen.queryByRole('table')).not.toBeInTheDocument()
    })

    test.each(['foo', '2026-13', '2026-9', '26-09'])('shows the not-found page for the month %s', (month) => {
      renderList(`/reports?month=${month}`)

      expect(screen.getByRole('heading', { level: 1, name: 'Seite nicht gefunden' })).toBeInTheDocument()
      expect(api.getReportOverview).not.toHaveBeenCalled()
    })
  })

  describe('paging', () => {
    const first = { reports: [row(1, 'Muster GmbH', 2026, 10, 60), row(2, 'Neu AG', 2026, 9, 30)], total: 3, months: ['2026-10', '2026-09'] }
    const second = { reports: [row(1, 'Muster GmbH', 2026, 9, 120)], total: 3, months: ['2026-10', '2026-09'] }

    test('shows how many of the reports are shown and loads the next page with Show more', async () => {
      api.getReportOverview.mockResolvedValueOnce(first).mockResolvedValueOnce(second)
      renderList()
      expect(await screen.findByText('2 von 3 Berichten angezeigt')).toBeInTheDocument()

      await userEvent.click(screen.getByRole('button', { name: 'Mehr anzeigen' }))

      expect(await screen.findByText('3 Berichte')).toBeInTheDocument()
      expect(api.getReportOverview).toHaveBeenLastCalledWith(filters, { limit: 50, offset: 2 })
      expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(4)
      expect(screen.queryByRole('button', { name: 'Mehr anzeigen' })).not.toBeInTheDocument()
    })

    test('moves focus to the list when the last page is loaded and the button is gone', async () => {
      api.getReportOverview.mockResolvedValueOnce(first).mockResolvedValueOnce(second)
      renderList()
      await userEvent.click(await screen.findByRole('button', { name: 'Mehr anzeigen' }))

      await screen.findByText('3 Berichte')

      await waitFor(() => expect(screen.getByRole('table').parentElement).toHaveFocus())
    })

    test('adds only reports that are not shown yet', async () => {
      api.getReportOverview.mockResolvedValueOnce(first).mockResolvedValueOnce({ ...second, reports: [first.reports[1], ...second.reports] })
      renderList()
      await userEvent.click(await screen.findByRole('button', { name: 'Mehr anzeigen' }))

      await screen.findByText('3 Berichte')

      expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(4)
    })

    test('keeps the list and shows an error when the next page fails', async () => {
      api.getReportOverview.mockResolvedValueOnce(first).mockRejectedValueOnce(new ApiError(500, 'boom'))
      renderList()
      await userEvent.click(await screen.findByRole('button', { name: 'Mehr anzeigen' }))

      expect(await screen.findByRole('alert')).toHaveTextContent('Berichte konnten nicht geladen werden.')
      expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(3)
      expect(screen.getByRole('button', { name: 'Mehr anzeigen' })).toBeInTheDocument()
    })

    test('ignores a second click while a page is loading', async () => {
      let finish
      api.getReportOverview.mockResolvedValueOnce(first).mockReturnValueOnce(new Promise((resolve) => { finish = resolve }))
      renderList()
      const button = await screen.findByRole('button', { name: 'Mehr anzeigen' })

      await userEvent.click(button)
      await userEvent.click(button)
      await act(async () => finish(second))

      expect(api.getReportOverview).toHaveBeenCalledTimes(2)
    })
  })

  describe('filters while paging and history', () => {
    const first = { reports: [row(1, 'Muster GmbH', 2026, 10, 60), row(2, 'Neu AG', 2026, 9, 30)], total: 3, months: ['2026-10', '2026-09'] }

    test('ignores a page that arrives after the filter changed, and starts the new list from the first page', async () => {
      let finishMore
      api.getReportOverview
        .mockResolvedValueOnce(first)
        .mockReturnValueOnce(new Promise((resolve) => { finishMore = resolve }))
        .mockResolvedValueOnce({ reports: [row(2, 'Neu AG', 2026, 9, 30)], total: 1, months: ['2026-09'] })
      renderList()
      await userEvent.click(await screen.findByRole('button', { name: 'Mehr anzeigen' }))

      await userEvent.selectOptions(screen.getByLabelText('Kunde'), 'Neu AG')
      await screen.findByText('1 Bericht')
      await act(async () => finishMore({ reports: [row(1, 'Muster GmbH', 2026, 9, 120)], total: 3, months: [] }))

      expect(api.getReportOverview).toHaveBeenLastCalledWith({ customerId: 2, month: null }, paging)
      expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(2)
      expect(screen.queryByRole('button', { name: 'Mehr anzeigen' })).not.toBeInTheDocument()
    })

    test('loads the first page again, not the next one, when a filter is chosen after Show more', async () => {
      api.getReportOverview
        .mockResolvedValueOnce(first)
        .mockResolvedValueOnce({ reports: [row(1, 'Muster GmbH', 2026, 9, 120)], total: 3, months: ['2026-10', '2026-09'] })
        .mockResolvedValueOnce({ reports: [row(1, 'Muster GmbH', 2026, 10, 60)], total: 1, months: ['2026-10'] })
      renderList()
      await userEvent.click(await screen.findByRole('button', { name: 'Mehr anzeigen' }))
      await screen.findByText('3 Berichte')

      await userEvent.selectOptions(screen.getByLabelText('Monat'), 'Oktober 2026')

      expect(await screen.findByText('1 Bericht')).toBeInTheDocument()
      expect(api.getReportOverview).toHaveBeenLastCalledWith({ customerId: null, month: '2026-10' }, paging)
    })

    test('keeps the filters when a report is opened and the Back button returns to the list', async () => {
      renderList('/reports?customer=1&month=2026-09')
      await userEvent.click(await screen.findByRole('link', { name: 'Bericht öffnen: Neu AG, September 2026' }))
      expect(screen.getByText('Ein Bericht')).toBeInTheDocument()

      await userEvent.click(screen.getByRole('button', { name: 'Zurück' }))

      expect(path()).toBe('/reports?customer=1&month=2026-09')
      expect(await screen.findByRole('table')).toBeInTheDocument()
      expect(screen.getByLabelText('Kunde')).toHaveValue('1')
      expect(api.getReportOverview).toHaveBeenLastCalledWith({ customerId: 1, month: '2026-09' }, paging)
    })

    test('shows a month of the address that is not among the months of the answer as the chosen one, with its own empty result', async () => {
      api.getReportOverview.mockResolvedValue({ reports: [], total: 0, months: ['2026-10'] })
      renderList('/reports?month=2025-01')

      expect(await screen.findByText('Keine Berichte gefunden.')).toBeInTheDocument()
      expect(screen.getByLabelText('Monat')).toHaveValue('2025-01')
      expect(within(screen.getByLabelText('Monat')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Alle Monate', 'Oktober 2026', 'Januar 2025'])
    })

    test('lets a filter be reset from the message about a missing customer by choosing the link back', async () => {
      renderList('/reports?customer=99&month=2026-09')

      await userEvent.click(await screen.findByRole('link', { name: 'Zurück zu Berichte' }))

      expect(path()).toBe('/reports')
      expect(await screen.findByRole('table')).toBeInTheDocument()
    })

    test('has the labels of the filters while the list is empty and keeps the Reset button for a filter without result', async () => {
      api.getReportOverview.mockResolvedValue({ reports: [], total: 0, months: [] })
      renderList('/reports?customer=2')

      await screen.findByText('Keine Berichte gefunden.')

      expect(screen.getByRole('button', { name: 'Filter zurücksetzen' })).toBeInTheDocument()
    })
  })

  describe('errors', () => {
    test('shows an error and a way to try again when the list cannot be loaded', async () => {
      api.getReportOverview.mockRejectedValueOnce(new ApiError(500, 'boom')).mockResolvedValueOnce(page)
      renderList()

      expect(await screen.findByRole('alert')).toHaveTextContent('Berichte konnten nicht geladen werden.')
      await userEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }))

      expect(await screen.findByRole('table')).toBeInTheDocument()
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })

    test('says the server cannot be reached', async () => {
      api.getReportOverview.mockRejectedValue(new ApiError(0, 'offline'))
      renderList()

      expect(await screen.findByRole('alert')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Erneut versuchen' })).toBeInTheDocument()
    })

    test('does not keep the old list under a new filter when loading it fails', async () => {
      api.getReportOverview.mockResolvedValueOnce(page).mockRejectedValueOnce(new ApiError(500, 'boom')).mockResolvedValueOnce(page)
      renderList()
      await screen.findByRole('table')

      await userEvent.selectOptions(screen.getByLabelText('Kunde'), 'Neu AG')

      expect(await screen.findByRole('alert')).toHaveTextContent('Berichte konnten nicht geladen werden.')
      expect(screen.queryByRole('table')).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Mehr anzeigen' })).not.toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }))
      expect(await screen.findByRole('table')).toBeInTheDocument()
      expect(api.getReportOverview).toHaveBeenLastCalledWith({ customerId: 2, month: null }, paging)
    })

    test('uses only the answer to the latest request when the filter changes while one is on its way', async () => {
      let finishFirst
      api.getReportOverview
        .mockReturnValueOnce(new Promise((resolve) => { finishFirst = resolve }))
        .mockResolvedValueOnce({ reports: [row(2, 'Neu AG', 2026, 9, 30)], total: 1, months: ['2026-09'] })
      renderList()

      await userEvent.selectOptions(screen.getByLabelText('Kunde'), 'Neu AG')
      await screen.findByText('1 Bericht')
      await act(async () => finishFirst(page))

      expect(screen.getByText('1 Bericht')).toBeInTheDocument()
      expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(2)
    })
  })

  test('has no accessibility violations, in German and English, with and without a result', async () => {
    const { container, unmount } = renderList()
    await screen.findByRole('table')
    expect(await axe(container)).toHaveNoViolations()
    unmount()

    api.getReportOverview.mockResolvedValue({ reports: [], total: 0, months: [] })
    const empty = renderList('/reports?customer=1')
    await screen.findByText('Keine Berichte gefunden.')
    expect(await axe(empty.container)).toHaveNoViolations()
    empty.unmount()

    api.getReportOverview.mockResolvedValue(page)
    switchLocale('en')
    const english = renderList()
    await screen.findByRole('table')
    expect(await axe(english.container)).toHaveNoViolations()
  })

  test('shows English texts', async () => {
    switchLocale('en')
    renderList()

    expect(await screen.findByRole('table', { name: 'All reports' })).toBeInTheDocument()
    expect(screen.getByText('3 reports')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open report: Neu AG, September 2026' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'All customers' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'All months' })).toBeInTheDocument()
  })
})

describe('ReportList: the CSV of all customers', () => {
  const download = () => screen.queryByRole('button', { name: 'CSV aller Kunden herunterladen' })

  beforeEach(() => {
    api.downloadAllCSV.mockResolvedValue(undefined)
  })

  test('is offered only for a month, and not for one customer', async () => {
    renderList('/reports')
    await screen.findByText('Alle Berichte')
    expect(download()).not.toBeInTheDocument()

    await userEvent.selectOptions(screen.getByLabelText('Monat'), '2026-09')
    expect(download()).toBeInTheDocument()

    await userEvent.selectOptions(screen.getByLabelText('Kunde'), '1')
    expect(download()).not.toBeInTheDocument()
  })

  test('downloads the chosen month in the language of the app', async () => {
    renderList('/reports?month=2026-09')

    await userEvent.click(await screen.findByRole('button', { name: 'CSV aller Kunden herunterladen' }))

    expect(api.downloadAllCSV).toHaveBeenCalledWith(9, 2026, 'de')
  })

  test('shows a failed download as an alert, and says when the month has no entries', async () => {
    api.downloadAllCSV.mockRejectedValueOnce(new ApiError(500, 'boom')).mockRejectedValueOnce(new ApiError(404, 'none'))
    renderList('/reports?month=2026-09')
    const button = await screen.findByRole('button', { name: 'CSV aller Kunden herunterladen' })

    await userEvent.click(button)
    expect(await screen.findByRole('alert')).toHaveTextContent('CSV konnte nicht heruntergeladen werden.')

    await userEvent.click(button)
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('In diesem Monat gibt es keine Einträge.'))
  })

  test('forgets the error of a download when another month is chosen', async () => {
    api.downloadAllCSV.mockRejectedValue(new ApiError(404, 'none'))
    renderList('/reports?month=2026-09')
    await userEvent.click(await screen.findByRole('button', { name: 'CSV aller Kunden herunterladen' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()

    await userEvent.selectOptions(screen.getByLabelText('Monat'), '2026-10')

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('ignores a second click while the download runs', async () => {
    let finish
    api.downloadAllCSV.mockReturnValue(new Promise((resolve) => { finish = resolve }))
    renderList('/reports?month=2026-09')
    const button = await screen.findByRole('button', { name: 'CSV aller Kunden herunterladen' })

    await userEvent.click(button)
    await userEvent.click(button)

    expect(api.downloadAllCSV).toHaveBeenCalledTimes(1)
    expect(button).toHaveAttribute('aria-disabled', 'true')
    await act(async () => finish())
    expect(button).toHaveAttribute('aria-disabled', 'false')
  })

  test('is reachable by keyboard and has no accessibility violations', async () => {
    const { container } = renderList('/reports?month=2026-09')
    const button = await screen.findByRole('button', { name: 'CSV aller Kunden herunterladen' })

    button.focus()
    await userEvent.keyboard('{Enter}')

    expect(api.downloadAllCSV).toHaveBeenCalled()
    expect(await axe(container)).toHaveNoViolations()
  })
})
