import { afterEach, beforeEach, describe, expect, it, test, vi } from 'vitest'
import { act, fireEvent, renderWithRouter as render, screen, waitFor, within } from '../support/render'
import userEvent from '@testing-library/user-event'
import { axe } from '../support/axe'
import Entries from '@/pages/Entries'
import { api, ApiError } from '@/api'
import { switchLocale } from '@/i18n'

vi.mock('@/api', async (importOriginal) => ({
  ...(await importOriginal()),
  api: { searchTimeEntries: vi.fn(), getProjects: vi.fn(), setTask: vi.fn() },
}))

const customers = [{ id: 1, name: 'Muster GmbH' }, { id: 2, name: 'Neu AG' }]
const entry = (id, overrides = {}) => ({
  id, project_id: 7, project_name: 'Website', customer_id: 1, customer_name: 'Muster GmbH', hourly_rate: '95.00',
  start_time: '2026-09-21T08:00:00Z', end_time: '2026-09-21T09:30:00Z', description: `Eintrag ${id}`, ...overrides,
})
const answer = (entries, total = entries.length, hours = 3) => ({ entries, total, hours, limit: 50, offset: 0 })

const lastQuery = () => api.searchTimeEntries.mock.lastCall[0]
const lastPaging = () => api.searchTimeEntries.mock.lastCall[1]
const status = () => screen.getByRole('status')
const searchField = () => screen.getByLabelText('In Aufgabe und Beschreibung suchen')

// A promise that is settled by hand
function deferred() {
  let resolve, reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

const stoppedTimer = () => ({ activeEntry: null, busy: false })
const renderPage = (props = {}) => render(<Entries customers={customers} timer={stoppedTimer()} onResume={vi.fn()} {...props} />)

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  api.getProjects.mockResolvedValue([{ id: 7, name: 'Website' }, { id: 8, name: 'Wartung' }])
  api.searchTimeEntries.mockResolvedValue(answer([entry(1), entry(2)]))
  // Only the date is fake, so the page opens in September 2026; userEvent and the debounce need real timers
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 8, 22, 12, 0))
})

afterEach(() => {
  vi.useRealTimers()
})

describe('Entries', () => {
  test('offers archived customers and projects in the filters, in a group named Archiviert, and still finds their entries', async () => {
    const archivedAt = '2026-09-01T10:00:00Z'
    api.getProjects.mockResolvedValue([{ id: 7, name: 'Website' }, { id: 8, name: 'Alt', archived_at: archivedAt }])
    renderPage({ customers: [...customers, { id: 3, name: 'Alt AG', archived_at: archivedAt }] })
    await screen.findByRole('region', { name: 'Ergebnisse' })

    await userEvent.selectOptions(screen.getByLabelText('Kunde'), 'Alt AG')

    await waitFor(() => expect(lastQuery()).toMatchObject({ customerId: '3' }))
    expect(within(screen.getByLabelText('Kunde')).getByRole('group', { name: 'Archiviert' })).toHaveTextContent('Alt AG')
    await waitFor(() => expect(within(screen.getByLabelText('Projekt')).getByRole('group', { name: 'Archiviert' })).toHaveTextContent('Alt'))
  })

  test.each([
    [1, '2026-09-21', '2026-09-27'],
    [0, '2026-09-20', '2026-09-26'],
  ])('with firstDay %i the period choice This week searches %s to %s', async (firstDay, from, to) => {
    renderPage({ firstDay })
    await screen.findByRole('region', { name: 'Ergebnisse' })

    await userEvent.selectOptions(screen.getByLabelText('Zeitraum'), 'Diese Woche')

    await waitFor(() => expect(lastQuery()).toMatchObject({ from, to }))
  })

  test('has the page heading in the same style as the Dashboard heading, and a results section', async () => {
    renderPage()

    expect(screen.getByRole('heading', { level: 1, name: 'Einträge' })).toHaveClass('font-serif', 'text-4xl', 'font-semibold', 'leading-tight')
    expect(screen.getByRole('heading', { level: 1, name: 'Einträge' })).toBeInTheDocument()
    expect(await screen.findByRole('region', { name: 'Ergebnisse' })).toBeInTheDocument()
  })

  test('searches the current month, newest first, 50 at a time, on opening', async () => {
    renderPage()

    await screen.findByText('Eintrag 1')
    expect(api.searchTimeEntries).toHaveBeenCalledTimes(1)
    expect(lastQuery()).toEqual({ from: '2026-09-01', to: '2026-09-30', sort: 'newest' })
    expect(lastPaging()).toEqual({ limit: 50, offset: 0 })
  })

  test('shows the entries with their customer, project, time, hours and description', async () => {
    api.searchTimeEntries.mockResolvedValue(answer([
      entry(1),
      entry(2, { end_time: null, description: null, start_time: '2026-09-22T08:00:00Z' }),
    ]))
    renderPage()

    const table = await screen.findByRole('table')
    const columns = within(table).getAllByRole('columnheader').map((th) => th.textContent)
    expect(columns).toEqual(['Auswählen', 'Datum', 'Kunde', 'Projekt', 'Zeit', 'Stunden', 'Aufgabe und Beschreibung', 'Aktionen'])
    const rows = within(table).getAllByRole('row')
    expect(within(rows[1]).getByText('Muster GmbH')).toBeInTheDocument()
    expect(within(rows[1]).getByText('Website')).toBeInTheDocument()
    expect(within(rows[1]).getByText('1:30 h')).toBeInTheDocument()
    expect(within(rows[1]).getByText('Eintrag 1')).toBeInTheDocument()
    expect(within(rows[2]).getByText('läuft')).toBeInTheDocument()
    expect(within(rows[2]).getByText('Ohne Beschreibung')).toBeInTheDocument()
  })

  describe('status line', () => {
    test('says how many entries and hours were found', async () => {
      api.searchTimeEntries.mockResolvedValue(answer([entry(1), entry(2)], 2, 3))
      renderPage()

      await waitFor(() => expect(status()).toHaveTextContent('2 Einträge, 3:00 h'))
    })

    test('shows the hours of the server in whole minutes, also as a numeric string', async () => {
      api.searchTimeEntries.mockResolvedValue(answer([entry(1)], 3, '12.25'))
      renderPage()

      await waitFor(() => expect(status()).toHaveTextContent('3 Einträge, 12:15 h'))
    })

    test('shows a sum of a few seconds as 0:00 h', async () => {
      api.searchTimeEntries.mockResolvedValue(answer([entry(1)], 1, 0.004))
      renderPage()

      await waitFor(() => expect(status()).toHaveTextContent('1 Eintrag, 0:00 h'))
    })

    test('uses the singular for one entry', async () => {
      api.searchTimeEntries.mockResolvedValue(answer([entry(1)], 1, 1.5))
      renderPage()

      await waitFor(() => expect(status()).toHaveTextContent('1 Eintrag, 1:30 h'))
    })

    test('counts all matches, not only the loaded ones', async () => {
      api.searchTimeEntries.mockResolvedValue(answer([entry(1)], 120, 40))
      renderPage()

      await waitFor(() => expect(status()).toHaveTextContent('120 Einträge, 40:00 h'))
    })

    test('says when nothing was found', async () => {
      api.searchTimeEntries.mockResolvedValue(answer([], 0, 0))
      renderPage()

      await waitFor(() => expect(status()).toHaveTextContent('Keine Einträge gefunden'))
      expect(screen.queryByRole('table')).not.toBeInTheDocument()
    })

    test('is polite and atomic, and says nothing before the first answer', async () => {
      const first = deferred()
      api.searchTimeEntries.mockReturnValue(first.promise)
      renderPage()

      expect(status()).toHaveAttribute('aria-live', 'polite')
      expect(status()).toHaveAttribute('aria-atomic', 'true')
      expect(status()).toBeEmptyDOMElement()
      await act(async () => first.resolve(answer([entry(1)])))
      expect(status()).not.toBeEmptyDOMElement()
    })

    test('keeps its text while the next search is loading', async () => {
      renderPage()
      await waitFor(() => expect(status()).toHaveTextContent('2 Einträge'))
      const next = deferred()
      api.searchTimeEntries.mockReturnValue(next.promise)

      await userEvent.selectOptions(screen.getByLabelText('Sortierung'), 'Älteste zuerst')

      expect(status()).toHaveTextContent('2 Einträge, 3:00 h')
      await act(async () => next.resolve(answer([entry(5)], 1, 1)))
      expect(status()).toHaveTextContent('1 Eintrag, 1:00 h')
    })
  })

  describe('searching', () => {
    test('sends one request for a typed text, after a pause', async () => {
      renderPage()
      await screen.findByText('Eintrag 1')

      await userEvent.type(searchField(), 'Konzept')
      expect(api.searchTimeEntries).toHaveBeenCalledTimes(1)

      await waitFor(() => expect(api.searchTimeEntries).toHaveBeenCalledTimes(2))
      await new Promise((resolve) => setTimeout(resolve, 450))
      expect(api.searchTimeEntries).toHaveBeenCalledTimes(2)
      expect(lastQuery()).toMatchObject({ q: 'Konzept', from: '2026-09-01' })
    })

    test('applies the text at once on Enter', async () => {
      renderPage()
      await screen.findByText('Eintrag 1')

      await userEvent.type(searchField(), 'Konzept{Enter}')

      expect(api.searchTimeEntries).toHaveBeenCalledTimes(2)
      expect(lastQuery().q).toBe('Konzept')
    })

    test('applies the other filters at once', async () => {
      renderPage()
      await screen.findByText('Eintrag 1')

      await userEvent.selectOptions(screen.getByLabelText('Kunde'), 'Neu AG')
      expect(lastQuery()).toMatchObject({ customerId: '2' })
      expect(api.getProjects).toHaveBeenCalledWith('2')

      await userEvent.selectOptions(await screen.findByRole('option', { name: 'Wartung' }).then(() => screen.getByLabelText('Projekt')), 'Wartung')
      expect(lastQuery()).toMatchObject({ customerId: '2', projectId: '8' })

      await userEvent.selectOptions(screen.getByLabelText('Zeitraum'), 'Beliebig')
      expect(lastQuery()).not.toHaveProperty('from')
      expect(lastQuery()).not.toHaveProperty('to')

      await userEvent.selectOptions(screen.getByLabelText('Sortierung'), 'Älteste zuerst')
      expect(lastQuery().sort).toBe('oldest')
    })

    test('clears the search text at once when the field is emptied', async () => {
      renderPage()
      await screen.findByText('Eintrag 1')
      await userEvent.type(searchField(), 'a{Enter}')

      await userEvent.clear(searchField())

      expect(lastQuery()).not.toHaveProperty('q')
    })

    test('ignores the answer to an older search', async () => {
      const first = deferred()
      const second = deferred()
      api.searchTimeEntries.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
      renderPage()

      await userEvent.selectOptions(screen.getByLabelText('Sortierung'), 'Älteste zuerst')
      await act(async () => second.resolve(answer([entry(2, { description: 'neu' })], 1, 1)))
      await act(async () => first.resolve(answer([entry(1, { description: 'alt' })], 1, 1)))

      expect(screen.getByText('neu')).toBeInTheDocument()
      expect(screen.queryByText('alt')).not.toBeInTheDocument()
    })

    test('keeps the old results, marked busy, while loading', async () => {
      renderPage()
      await screen.findByText('Eintrag 1')
      const results = screen.getByRole('region', { name: 'Ergebnisse' })
      expect(results).toHaveAttribute('aria-busy', 'false')
      const next = deferred()
      api.searchTimeEntries.mockReturnValue(next.promise)

      await userEvent.selectOptions(screen.getByLabelText('Sortierung'), 'Älteste zuerst')

      expect(results).toHaveAttribute('aria-busy', 'true')
      expect(screen.getByText('Eintrag 1')).toBeInTheDocument()
      await act(async () => next.resolve(answer([entry(3)])))
      expect(results).toHaveAttribute('aria-busy', 'false')
    })

    test('shows an error and keeps the old results when a search fails', async () => {
      renderPage()
      await screen.findByText('Eintrag 1')
      api.searchTimeEntries.mockRejectedValue(new ApiError(500, 'boom'))

      await userEvent.selectOptions(screen.getByLabelText('Sortierung'), 'Älteste zuerst')

      expect(await screen.findByRole('alert')).toHaveTextContent('Einträge konnten nicht geladen werden. Bitte versuche es erneut.')
      expect(screen.getByText('Eintrag 1')).toBeInTheDocument()
      expect(screen.getByRole('region', { name: 'Ergebnisse' })).toHaveAttribute('aria-busy', 'false')
    })

    test('says so when the server is not reachable', async () => {
      api.searchTimeEntries.mockRejectedValue(new ApiError(0, 'Server not reachable'))
      renderPage()

      expect(await screen.findByRole('alert')).toHaveTextContent('Der Server ist nicht erreichbar.')
    })

    test('does not send a period that ends before it starts, and keeps the results', async () => {
      renderPage()
      await screen.findByText('Eintrag 1')

      fireEvent.change(screen.getByLabelText('Bis'), { target: { value: '2026-08-01' } })

      expect(screen.getByText('Das Enddatum darf nicht vor dem Startdatum liegen.')).toBeInTheDocument()
      expect(api.searchTimeEntries).toHaveBeenCalledTimes(1)
      expect(screen.getByText('Eintrag 1')).toBeInTheDocument()

      fireEvent.change(screen.getByLabelText('Bis'), { target: { value: '2026-09-15' } })
      await waitFor(() => expect(api.searchTimeEntries).toHaveBeenCalledTimes(2))
      expect(lastQuery()).toMatchObject({ from: '2026-09-01', to: '2026-09-15' })
    })

    test('shows an error when the projects cannot be loaded', async () => {
      api.getProjects.mockRejectedValue(new ApiError(500, 'boom'))
      renderPage()
      await screen.findByText('Eintrag 1')

      await userEvent.selectOptions(screen.getByLabelText('Kunde'), 'Muster GmbH')

      expect(await screen.findByRole('alert')).toHaveTextContent('Projekte konnten nicht geladen werden.')
    })
  })

  describe('Reset', () => {
    test('searches everything, newest first: no text, customer, project or dates', async () => {
      renderPage()
      await screen.findByText('Eintrag 1')
      await userEvent.type(searchField(), 'Konzept{Enter}')
      await userEvent.selectOptions(screen.getByLabelText('Kunde'), 'Muster GmbH')
      await userEvent.selectOptions(screen.getByLabelText('Sortierung'), 'Älteste zuerst')

      await userEvent.click(screen.getByRole('button', { name: 'Filter zurücksetzen' }))

      await waitFor(() => expect(lastQuery()).toEqual({ sort: 'newest' }))
      expect(lastPaging()).toEqual({ limit: 50, offset: 0 })
      expect(screen.getByLabelText('Zeitraum')).toHaveValue('any')
      expect(searchField()).toHaveValue('')
      expect(searchField()).toHaveFocus()
    })

    test('does not bring the current month back', async () => {
      renderPage()
      await screen.findByText('Eintrag 1')

      await userEvent.click(screen.getByRole('button', { name: 'Filter zurücksetzen' }))

      await waitFor(() => expect(lastQuery()).toEqual({ sort: 'newest' }))
      expect(screen.getByText('Keine Filter aktiv')).toBeInTheDocument()
    })
  })

  describe('Show more', () => {
    const firstPage = answer([entry(1), entry(2)], 3, 4.5)

    test('shows how many are shown and loads the next page, appending it', async () => {
      api.searchTimeEntries.mockResolvedValueOnce(firstPage).mockResolvedValueOnce({ ...answer([entry(3)], 3, 4.5), offset: 2 })
      renderPage()

      expect(await screen.findByText('2 von 3 angezeigt')).toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'Mehr anzeigen' }))

      await screen.findByText('Eintrag 3')
      expect(lastPaging()).toEqual({ limit: 50, offset: 2 })
      expect(lastQuery()).toEqual({ from: '2026-09-01', to: '2026-09-30', sort: 'newest' })
      expect(screen.getByText('Eintrag 1')).toBeInTheDocument()
      expect(screen.getAllByRole('row')).toHaveLength(4)
      expect(screen.queryByRole('button', { name: 'Mehr anzeigen' })).not.toBeInTheDocument()
      expect(status()).toHaveTextContent('3 Einträge, 4:30 h')
    })

    test('moves focus to the list when the button goes away', async () => {
      api.searchTimeEntries.mockResolvedValueOnce(firstPage).mockResolvedValueOnce(answer([entry(3)], 3, 4.5))
      renderPage()

      await userEvent.click(await screen.findByRole('button', { name: 'Mehr anzeigen' }))

      await screen.findByText('Eintrag 3')
      expect(screen.getByRole('table').parentElement).toHaveFocus()
    })

    test('does not take focus from the search field when a later search leaves few results', async () => {
      api.searchTimeEntries.mockResolvedValueOnce(firstPage).mockResolvedValueOnce(answer([entry(3)], 3, 4.5))
      renderPage()
      await userEvent.click(await screen.findByRole('button', { name: 'Mehr anzeigen' }))
      await screen.findByText('Eintrag 3')
      api.searchTimeEntries.mockResolvedValue(answer([entry(8)], 1, 1))

      await userEvent.type(searchField(), 'x{Enter}')

      await screen.findByText('Eintrag 8')
      expect(searchField()).toHaveFocus()
    })

    test('does not take focus after a failed Show more and a new search', async () => {
      api.searchTimeEntries.mockResolvedValueOnce(firstPage).mockRejectedValueOnce(new ApiError(500, 'boom'))
      renderPage()
      await userEvent.click(await screen.findByRole('button', { name: 'Mehr anzeigen' }))
      await screen.findByRole('alert')
      api.searchTimeEntries.mockResolvedValue(answer([entry(8)], 1, 1))

      await userEvent.type(searchField(), 'x{Enter}')

      await screen.findByText('Eintrag 8')
      expect(searchField()).toHaveFocus()
    })

    test('adds only entries that are not shown yet when a page overlaps', async () => {
      api.searchTimeEntries.mockResolvedValueOnce(firstPage).mockResolvedValueOnce(answer([entry(2), entry(3)], 3, 4.5))
      renderPage()

      await userEvent.click(await screen.findByRole('button', { name: 'Mehr anzeigen' }))

      await screen.findByText('Eintrag 3')
      expect(screen.getAllByText('Eintrag 2')).toHaveLength(1)
      expect(screen.getAllByRole('row')).toHaveLength(4)
    })

    test('keeps the button and the old entries when loading more fails', async () => {
      api.searchTimeEntries.mockResolvedValueOnce(firstPage).mockRejectedValueOnce(new ApiError(500, 'boom'))
      renderPage()

      await userEvent.click(await screen.findByRole('button', { name: 'Mehr anzeigen' }))

      expect(await screen.findByRole('alert')).toBeInTheDocument()
      expect(screen.getByText('Eintrag 2')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Mehr anzeigen' })).toBeInTheDocument()
    })

    test('ignores a second click while loading', async () => {
      const more = deferred()
      api.searchTimeEntries.mockResolvedValueOnce(firstPage).mockReturnValueOnce(more.promise)
      renderPage()

      const button = await screen.findByRole('button', { name: 'Mehr anzeigen' })
      await userEvent.click(button)
      await userEvent.click(button)

      expect(api.searchTimeEntries).toHaveBeenCalledTimes(2)
      await act(async () => more.resolve(answer([entry(3)], 3)))
    })

    test('drops a pending page when the filters change', async () => {
      const more = deferred()
      api.searchTimeEntries.mockResolvedValueOnce(firstPage).mockReturnValueOnce(more.promise).mockResolvedValueOnce(answer([entry(9, { description: 'neu' })], 1, 1))
      renderPage()
      await userEvent.click(await screen.findByRole('button', { name: 'Mehr anzeigen' }))

      await userEvent.selectOptions(screen.getByLabelText('Sortierung'), 'Älteste zuerst')
      await act(async () => more.resolve({ ...answer([entry(3, { description: 'spät' })], 3), offset: 2 }))

      expect(await screen.findByText('neu')).toBeInTheDocument()
      expect(screen.queryByText('spät')).not.toBeInTheDocument()
      expect(screen.queryByText('Eintrag 1')).not.toBeInTheDocument()
    })
  })

  describe('Open in Time tracking', () => {
    test('links to the customer and project of the entry', async () => {
      api.searchTimeEntries.mockResolvedValue(answer([entry(1, { customer_id: 2, customer_name: 'Neu AG', project_id: 8 })]))
      renderPage()

      expect(await screen.findByRole('link', { name: /^Öffnen\s+in Zeiterfassung\s*: Neu AG/ })).toHaveAttribute('href', '/time-tracking/2/8')
    })

    test('shows only Open as the visible label, while the name says where it opens', async () => {
    renderPage()

    const button = (await screen.findAllByRole('link', { name: /^Öffnen\s+in Zeiterfassung\s*: Muster GmbH, / }))[0]
    expect(button.firstChild.textContent).toBe('Öffnen')
  })

  test('has no edit or delete action', async () => {
      renderPage()
      await screen.findByText('Eintrag 1')

      expect(screen.queryByRole('button', { name: /bearbeiten|löschen/i })).not.toBeInTheDocument()
    })
  })

  test('has no accessibility violations, in German and English, with results and without', async () => {
    const { container } = renderPage()
    await screen.findByText('Eintrag 1')
    expect(await axe(container)).toHaveNoViolations()

    act(() => switchLocale('en'))
    expect(screen.getByRole('heading', { level: 1, name: 'Entries' })).toBeInTheDocument()
    expect(await axe(container)).toHaveNoViolations()

    api.searchTimeEntries.mockResolvedValue(answer([], 0, 0))
    await userEvent.selectOptions(screen.getByLabelText('Sort'), 'Oldest first')
    await screen.findByText('No entries found')
    expect(await axe(container)).toHaveNoViolations()
  })

  test('starts again with the current month when the page is opened anew', async () => {
    const { unmount } = renderPage()
    await screen.findByText('Eintrag 1')
    await userEvent.click(screen.getByRole('button', { name: 'Filter zurücksetzen' }))
    unmount()

    renderPage()

    await waitFor(() => expect(lastQuery()).toEqual({ from: '2026-09-01', to: '2026-09-30', sort: 'newest' }))
  })

  describe('further cases', () => {
    test('says the counts in English, with the singular and the plural', async () => {
      api.searchTimeEntries.mockResolvedValueOnce(answer([entry(1)], 1, 1.5)).mockResolvedValueOnce(answer([entry(1), entry(2)], 2, 3))
      renderPage()
      await waitFor(() => expect(status()).toHaveTextContent('1 Eintrag'))
      act(() => switchLocale('en'))
      expect(status()).toHaveTextContent('1 entry, 1:30 h')

      await userEvent.selectOptions(screen.getByLabelText('Sort'), 'Oldest first')

      await waitFor(() => expect(status()).toHaveTextContent('2 entries, 3:00 h'))
    })

    test('says how many of the matches are shown, in English', async () => {
      api.searchTimeEntries.mockResolvedValue(answer([entry(1), entry(2)], 5, 4))
      renderPage()
      await screen.findByText('2 von 5 angezeigt')

      act(() => switchLocale('en'))

      expect(screen.getByText('Showing 2 of 5')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Show more' })).toBeInTheDocument()
    })

    test('does not search again for a text of only spaces', async () => {
      renderPage()
      await screen.findByText('Eintrag 1')

      await userEvent.type(searchField(), '   {Enter}')
      await new Promise((resolve) => setTimeout(resolve, 400))

      expect(api.searchTimeEntries).toHaveBeenCalledTimes(1)
    })

    test('trims the typed text before searching', async () => {
      renderPage()
      await screen.findByText('Eintrag 1')

      await userEvent.type(searchField(), '  Konzept  {Enter}')

      expect(lastQuery().q).toBe('Konzept')
    })

    test('does not search the old text after a reset while the pause was running', async () => {
      renderPage()
      await screen.findByText('Eintrag 1')
      await userEvent.type(searchField(), 'Konzept')

      await userEvent.click(screen.getByRole('button', { name: 'Filter zurücksetzen' }))
      await waitFor(() => expect(lastQuery()).toEqual({ sort: 'newest' }))
      const calls = api.searchTimeEntries.mock.calls.length
      await new Promise((resolve) => setTimeout(resolve, 450))

      expect(api.searchTimeEntries).toHaveBeenCalledTimes(calls)
      expect(lastQuery()).toEqual({ sort: 'newest' })
    })

    test('changing the customer drops the chosen project from the search', async () => {
      renderPage()
      await screen.findByText('Eintrag 1')
      await userEvent.selectOptions(screen.getByLabelText('Kunde'), 'Muster GmbH')
      await userEvent.selectOptions(await screen.findByRole('option', { name: 'Wartung' }).then(() => screen.getByLabelText('Projekt')), 'Wartung')
      expect(lastQuery()).toMatchObject({ customerId: '1', projectId: '8' })

      await userEvent.selectOptions(screen.getByLabelText('Kunde'), 'Neu AG')

      expect(lastQuery()).toMatchObject({ customerId: '2' })
      expect(lastQuery()).not.toHaveProperty('projectId')
    })

    test('removing the customer chip searches all customers and projects again', async () => {
      renderPage()
      await screen.findByText('Eintrag 1')
      await userEvent.selectOptions(screen.getByLabelText('Kunde'), 'Muster GmbH')
      await userEvent.selectOptions(await screen.findByRole('option', { name: 'Wartung' }).then(() => screen.getByLabelText('Projekt')), 'Wartung')

      await userEvent.click(screen.getByRole('button', { name: /Filter entfernen: Kunde: Muster GmbH/ }))

      expect(lastQuery()).toEqual({ from: '2026-09-01', to: '2026-09-30', sort: 'newest' })
      expect(screen.getByLabelText('Projekt')).toBeDisabled()
    })

    test('ignores the projects of a customer that is no longer chosen', async () => {
      const slow = deferred()
      api.getProjects.mockReturnValueOnce(slow.promise).mockResolvedValueOnce([{ id: 8, name: 'Wartung' }])
      renderPage()
      await screen.findByText('Eintrag 1')

      await userEvent.selectOptions(screen.getByLabelText('Kunde'), 'Muster GmbH')
      await userEvent.selectOptions(screen.getByLabelText('Kunde'), 'Neu AG')
      await screen.findByRole('option', { name: 'Wartung' })
      await act(async () => slow.resolve([{ id: 7, name: 'Website' }]))

      expect(screen.queryByRole('option', { name: 'Website' })).not.toBeInTheDocument()
      expect(screen.getByRole('option', { name: 'Wartung' })).toBeInTheDocument()
    })

    test('hides the error of a failed search when the next search works', async () => {
      renderPage()
      await screen.findByText('Eintrag 1')
      api.searchTimeEntries.mockRejectedValueOnce(new ApiError(500, 'boom'))
      await userEvent.selectOptions(screen.getByLabelText('Sortierung'), 'Älteste zuerst')
      await screen.findByRole('alert')

      await userEvent.selectOptions(screen.getByLabelText('Sortierung'), 'Neueste zuerst')

      await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    })

    test('shows no results and no alert before a failed first search is retried', async () => {
      api.searchTimeEntries.mockRejectedValueOnce(new ApiError(500, 'boom'))
      renderPage()

      expect(await screen.findByRole('alert')).toBeInTheDocument()
      expect(screen.queryByRole('table')).not.toBeInTheDocument()
      expect(status()).toBeEmptyDOMElement()
      expect(screen.getByRole('region', { name: 'Ergebnisse' })).toHaveAttribute('aria-busy', 'false')
    })

    test('keeps focus on Show more while the next page loads, and retries after an error', async () => {
      const more = deferred()
      api.searchTimeEntries
        .mockResolvedValueOnce(answer([entry(1), entry(2)], 4, 4))
        .mockReturnValueOnce(more.promise)
        .mockResolvedValueOnce(answer([entry(3), entry(4)], 4, 4))
      renderPage()
      const button = await screen.findByRole('button', { name: 'Mehr anzeigen' })

      await userEvent.click(button)
      expect(button).toHaveFocus()
      expect(screen.getByRole('region', { name: 'Ergebnisse' })).toHaveAttribute('aria-busy', 'true')
      await act(async () => more.reject(new ApiError(500, 'boom')))
      await screen.findByRole('alert')
      await userEvent.click(screen.getByRole('button', { name: 'Mehr anzeigen' }))

      await screen.findByText('Eintrag 4')
      expect(lastPaging()).toEqual({ limit: 50, offset: 2 })
      expect(screen.getAllByRole('row')).toHaveLength(5)
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })

    test('a later page replaces the total and hours of the first answer', async () => {
      api.searchTimeEntries
        .mockResolvedValueOnce(answer([entry(1), entry(2)], 3, 3))
        .mockResolvedValueOnce(answer([entry(3)], 3, 4.25))
      renderPage()

      await userEvent.click(await screen.findByRole('button', { name: 'Mehr anzeigen' }))

      await waitFor(() => expect(status()).toHaveTextContent('3 Einträge, 4:15 h'))
    })
  })

  describe('Resume', () => {
    test('has a button on each finished result, named with its project and description, none on the running one', async () => {
      api.searchTimeEntries.mockResolvedValue(answer([entry(1), entry(2, { end_time: null })]))
      renderPage()
      await screen.findByText('Eintrag 1')

      expect(screen.getAllByRole('button', { name: /^Fortsetzen/ })).toHaveLength(1)
      expect(screen.getByRole('button', { name: 'Fortsetzen: Website, Eintrag 1' })).toBeInTheDocument()
    })

    test('calls onResume with the result, next to the link that opens it in Time tracking', async () => {
      const onResume = vi.fn()
      renderPage({ onResume })
      await screen.findByText('Eintrag 1')

      await userEvent.click(screen.getByRole('button', { name: 'Fortsetzen: Website, Eintrag 2' }))

      expect(onResume).toHaveBeenCalledWith(expect.objectContaining({ id: 2, project_id: 7, customer_id: 1 }))
      expect(screen.getAllByRole('link', { name: /Öffnen/ })).toHaveLength(2)
    })

    test('with a running timer, does nothing and says why', async () => {
      const onResume = vi.fn()
      renderPage({ onResume, timer: { activeEntry: { id: 99 }, busy: false } })
      await screen.findByText('Eintrag 1')

      const button = screen.getByRole('button', { name: 'Fortsetzen: Website, Eintrag 1' })
      await userEvent.click(button)

      expect(button).toHaveAttribute('aria-disabled', 'true')
      expect(button).toHaveAccessibleDescription('Stoppe zuerst den laufenden Timer.')
      expect(onResume).not.toHaveBeenCalled()
    })

    test('loads the first page again when the running timer changes, so a resumed entry shows as running', async () => {
      const { rerender } = renderPage()
      await screen.findByText('Eintrag 1')
      expect(api.searchTimeEntries).toHaveBeenCalledTimes(1)
      api.searchTimeEntries.mockResolvedValue(answer([entry(1, { end_time: null }), entry(2)]))

      rerender(<Entries customers={customers} timer={{ activeEntry: { id: 1 }, busy: false }} onResume={vi.fn()} />)

      await waitFor(() => expect(api.searchTimeEntries).toHaveBeenCalledTimes(2))
      await waitFor(() => expect(screen.getAllByRole('button', { name: /^Fortsetzen/ })).toHaveLength(1))
      expect(lastPaging()).toMatchObject({ offset: 0 })
    })

    test('has no accessibility violations', async () => {
      const { container } = renderPage()
      await screen.findByText('Eintrag 1')

      expect(await axe(container)).toHaveNoViolations()
    })
  })
})

describe('Entries: setting the task of several results', () => {
  const box = (name) => screen.getByRole('checkbox', { name })

  test('sets the task of the selected results, loads the results again and tells it', async () => {
    api.setTask.mockResolvedValue({ updated: 2 })
    renderPage()
    await screen.findByText('Eintrag 1')

    await userEvent.click(screen.getByRole('checkbox', { name: 'Alle angezeigten auswählen' }))
    expect(screen.getByText('2 Einträge ausgewählt')).toBeInTheDocument()
    api.searchTimeEntries.mockResolvedValue(answer([entry(1, { task: 'Fix login' }), entry(2, { task: 'Fix login' })]))
    await userEvent.click(screen.getByRole('button', { name: 'Aufgabe setzen' }))
    await userEvent.type(screen.getByLabelText('Aufgabe'), 'Fix login')
    await userEvent.click(screen.getByRole('button', { name: 'Übernehmen' }))

    await waitFor(() => expect(api.setTask).toHaveBeenCalledWith([1, 2], 'Fix login'))
    expect(await screen.findByText('Aufgabe für 2 Einträge geändert.')).toHaveFocus()
    expect(await screen.findAllByText('Fix login')).toHaveLength(2)
    expect(screen.queryByText('2 Einträge ausgewählt')).not.toBeInTheDocument()
    expect(api.searchTimeEntries).toHaveBeenCalledTimes(2)
  })

  test('keeps the selection and shows the error when it fails', async () => {
    api.setTask.mockRejectedValue(new ApiError(409, 'x'))
    renderPage()
    await screen.findByText('Eintrag 1')
    await userEvent.click(box(/Eintrag 1$/))
    await userEvent.click(screen.getByRole('button', { name: 'Aufgabe setzen' }))
    await userEvent.type(screen.getByLabelText('Aufgabe'), 'A')

    await userEvent.click(screen.getByRole('button', { name: 'Übernehmen' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Die Aufgabe konnte nicht gesetzt werden. Für einen der Einträge läuft ein Timer')
    expect(screen.getByLabelText('Aufgabe')).toHaveValue('A')
    expect(screen.getByRole('checkbox', { name: /Eintrag 1$/ })).toBeChecked()
  })

  test('suggests the tasks of the results', async () => {
    api.searchTimeEntries.mockResolvedValue(answer([entry(1, { task: 'Fix login' }), entry(2, { task: 'Review' })]))
    const { container } = renderPage()
    await screen.findAllByText('Fix login')
    await userEvent.click(screen.getByRole('checkbox', { name: 'Alle angezeigten auswählen' }))

    await userEvent.click(screen.getByRole('button', { name: 'Aufgabe setzen' }))

    expect([...container.querySelectorAll('datalist option')].map((o) => o.value)).toEqual(['Fix login', 'Review'])
  })

  test('a selected result that is not in the results any more is no longer selected', async () => {
    renderPage()
    await screen.findByText('Eintrag 1')
    await userEvent.click(box(/Eintrag 1$/))
    expect(screen.getByText('1 Eintrag ausgewählt')).toBeInTheDocument()

    api.searchTimeEntries.mockResolvedValue(answer([entry(2)]))
    await userEvent.selectOptions(screen.getByLabelText('Kunde'), 'Muster GmbH')

    await waitFor(() => expect(screen.queryByText('1 Eintrag ausgewählt')).not.toBeInTheDocument())
  })

  test('has no accessibility violations with a selection and the question open', async () => {
    const { container } = renderPage()
    await screen.findByText('Eintrag 1')
    await userEvent.click(box(/Eintrag 1$/))
    await userEvent.click(screen.getByRole('button', { name: 'Aufgabe setzen' }))

    expect(await axe(container)).toHaveNoViolations()
  })
})

describe('Entries: selecting results further', () => {
  const box = (name) => screen.getByRole('checkbox', { name })
  const entryNumber = (n) => (name) => name.endsWith(`Eintrag ${n}`)

  test('keeps the selection when Show more adds the next page, and the header box then selects all shown', async () => {
    api.searchTimeEntries.mockResolvedValueOnce(answer([entry(1), entry(2)], 3)).mockResolvedValueOnce({ ...answer([entry(3)], 3), offset: 2 })
    renderPage()
    await screen.findByText('Eintrag 1')
    await userEvent.click(box(entryNumber(1)))

    await userEvent.click(screen.getByRole('button', { name: 'Mehr anzeigen' }))
    await screen.findByText('Eintrag 3')

    expect(screen.getByText('1 Eintrag ausgewählt')).toBeInTheDocument()
    expect(box(entryNumber(1))).toBeChecked()
    expect(box('Alle angezeigten auswählen').indeterminate).toBe(true)
    await userEvent.click(box('Alle angezeigten auswählen'))
    expect(screen.getByText('3 Einträge ausgewählt')).toBeInTheDocument()
  })

  test('sends the ids of the selected results of both pages', async () => {
    api.searchTimeEntries.mockResolvedValueOnce(answer([entry(1), entry(2)], 3)).mockResolvedValueOnce({ ...answer([entry(3)], 3), offset: 2 })
    api.setTask.mockResolvedValue({ updated: 2 })
    renderPage()
    await screen.findByText('Eintrag 1')
    await userEvent.click(box(entryNumber(2)))
    await userEvent.click(screen.getByRole('button', { name: 'Mehr anzeigen' }))
    await screen.findByText('Eintrag 3')
    await userEvent.click(box(entryNumber(3)))

    await userEvent.click(screen.getByRole('button', { name: 'Aufgabe setzen' }))
    await userEvent.click(screen.getByRole('button', { name: 'Übernehmen' }))

    await waitFor(() => expect(api.setTask).toHaveBeenCalledWith([2, 3], ''))
  })

  test('has no checkbox on the running result, and the header box leaves it out', async () => {
    api.searchTimeEntries.mockResolvedValue(answer([entry(1), entry(2, { end_time: null })]))
    renderPage()
    await screen.findByText('Eintrag 1')

    await userEvent.click(box('Alle angezeigten auswählen'))

    expect(screen.getByText('1 Eintrag ausgewählt')).toBeInTheDocument()
    expect(screen.getAllByRole('checkbox')).toHaveLength(2)
  })

  test('says it all in English', async () => {
    api.setTask.mockResolvedValue({ updated: 1 })
    renderPage()
    await screen.findByText('Eintrag 1')
    act(() => switchLocale('en'))

    await userEvent.click(screen.getByRole('checkbox', { name: /^Select: Website, .*Eintrag 1$/ }))
    expect(screen.getByText('1 entry selected')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Set task' }))
    expect(screen.getByText(/The task of 1 entry changes\./)).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Task'), 'Fix login')
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }))

    expect(await screen.findByText('Task changed for 1 entry.')).toBeInTheDocument()
  })

  test('says the error in English', async () => {
    api.setTask.mockRejectedValue(new ApiError(404, 'x'))
    renderPage()
    await screen.findByText('Eintrag 1')
    act(() => switchLocale('en'))
    await userEvent.click(screen.getByRole('checkbox', { name: /Eintrag 1$/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Set task' }))

    await userEvent.click(screen.getByRole('button', { name: 'Apply' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('The task could not be set. An entry does not exist any more.')
  })

  test('a second click on Apply while the request is sent sends nothing more', async () => {
    const pending = deferred()
    api.setTask.mockReturnValue(pending.promise)
    renderPage()
    await screen.findByText('Eintrag 1')
    await userEvent.click(box(entryNumber(1)))
    await userEvent.click(screen.getByRole('button', { name: 'Aufgabe setzen' }))

    await userEvent.click(screen.getByRole('button', { name: 'Übernehmen' }))
    await userEvent.click(screen.getByRole('button', { name: 'Übernehmen' }))

    expect(api.setTask).toHaveBeenCalledTimes(1)
    await act(async () => pending.resolve({ updated: 1 }))
  })

  it('reloads with the filters of now when they changed while the task was being set', async () => {
    const pending = deferred()
    api.setTask.mockReturnValue(pending.promise)
    renderPage()
    await screen.findByText('Eintrag 1')
    await userEvent.click(box(/Eintrag 1$/))
    await userEvent.click(screen.getByRole('button', { name: 'Aufgabe setzen' }))
    await userEvent.click(screen.getByRole('button', { name: 'Übernehmen' }))

    await userEvent.selectOptions(screen.getByLabelText('Kunde'), 'Neu AG')
    await waitFor(() => expect(lastQuery()).toMatchObject({ customerId: '2' }))
    await act(async () => pending.resolve({ updated: 1 }))

    await waitFor(() => expect(api.setTask).toHaveBeenCalled())
    expect(lastQuery()).toMatchObject({ customerId: '2' })
    expect(api.searchTimeEntries.mock.calls.at(-1)[1]).toMatchObject({ offset: 0 })
  })

  it('does not bring the old success message back when a later selection is cleared', async () => {
    api.setTask.mockResolvedValue({ updated: 1 })
    renderPage()
    await screen.findByText('Eintrag 1')
    await userEvent.click(box(entryNumber(1)))
    await userEvent.click(screen.getByRole('button', { name: 'Aufgabe setzen' }))
    await userEvent.click(screen.getByRole('button', { name: 'Übernehmen' }))
    await screen.findByText('Aufgabe für 1 Eintrag geändert.')

    await userEvent.click(box(entryNumber(2)))
    await userEvent.click(screen.getByRole('button', { name: 'Auswahl aufheben' }))

    expect(screen.queryByText('Aufgabe für 1 Eintrag geändert.')).not.toBeInTheDocument()
  })
})

describe('Entries: the billing filter', () => {
  test('sends billable=0 or 1 with the search, and leaves it out for all entries', async () => {
    renderPage()
    await screen.findByText('Eintrag 1')

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Abrechnung' }), 'Nicht abrechenbar')
    await waitFor(() => expect(lastQuery()).toEqual({ from: '2026-09-01', to: '2026-09-30', billable: '0', sort: 'newest' }))
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Abrechnung' }), 'Abrechenbar')
    await waitFor(() => expect(lastQuery().billable).toBe('1'))
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Abrechnung' }), 'Alle Einträge')
    await waitFor(() => expect(lastQuery()).toEqual({ from: '2026-09-01', to: '2026-09-30', sort: 'newest' }))
  })

  test('marks a not billable result in words', async () => {
    api.searchTimeEntries.mockResolvedValue(answer([{ ...entry(1), billable: false }, entry(2)]))
    renderPage()

    await screen.findByText('Eintrag 1')

    expect(within(screen.getByRole('region', { name: 'Ergebnisse' })).getAllByText('Nicht abrechenbar')).toHaveLength(1)
  })
})
