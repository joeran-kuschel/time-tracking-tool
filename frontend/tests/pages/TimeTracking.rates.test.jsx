import { beforeEach, describe, expect, test, vi } from 'vitest'
import { renderWithRouter as render, screen, waitFor, within } from '../support/render'
import userEvent from '@testing-library/user-event'
import { axe } from '../support/axe'
import App from '@/App'
import { api, ApiError } from '@/api'
import { switchLocale } from '@/i18n'
import { monthValue } from '@/rates'

vi.mock('@/api', async (importOriginal) => ({
  ...(await importOriginal()),
  api: {
    getCustomers: vi.fn(), getActiveEntry: vi.fn(), getTasks: vi.fn(), getProjects: vi.fn(), getCustomerTimeEntries: vi.fn(), getCustomerBilling: vi.fn(),
    getProjectRates: vi.fn(), updateProject: vi.fn(), getSettings: vi.fn(), getLogo: vi.fn(),
  },
}))

const muster = { id: 1, name: 'Muster GmbH', archived_at: null }
const website = { id: 7, customer_id: 1, name: 'Website', hourly_rate: '80.00', archived_at: null }
const wartung = { id: 8, customer_id: 1, name: 'Wartung', hourly_rate: '60.00', archived_at: null }
const raised = [{ validFrom: '2026-11-01', hourlyRate: '95.00' }, { validFrom: '1970-01-01', hourlyRate: '80.00' }]
const thisMonth = monthValue(new Date())

const renderAt = (route) => render(<App />, { route })
const editProject = async () => {
  await userEvent.click(await screen.findByRole('button', { name: 'Website bearbeiten' }))
  return screen.findByRole('group', { name: 'Projekt bearbeiten' })
}
const history = () => screen.queryByText('Satzverlauf')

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
  api.updateProject.mockResolvedValue({ ...website, hourly_rate: '95.00' })
})

describe('the rate of a project on the Time tracking page', () => {
  test('the edit form asks from which month a changed rate applies, with the current month chosen', async () => {
    renderAt('/time-tracking/1/7')

    const form = within(await editProject())

    const select = form.getByRole('combobox', { name: 'Ein geänderter Satz gilt ab' })
    expect(select).toHaveValue(thisMonth)
  })

  test('offers 25 months, a year back and a year ahead', async () => {
    renderAt('/time-tracking/1/7')

    const select = within(await editProject()).getByRole('combobox', { name: 'Ein geänderter Satz gilt ab' })

    const values = within(select).getAllByRole('option').map((option) => option.value)
    expect(values).toHaveLength(25)
    expect(values[12]).toBe(thisMonth)
    expect(new Set(values).size).toBe(25)
    expect(values).toEqual([...values].sort())
  })

  test('saving a new rate sends the chosen month', async () => {
    renderAt('/time-tracking/1/7')
    const form = within(await editProject())
    const rate = form.getByRole('spinbutton', { name: 'Stundensatz (€)' })
    await userEvent.clear(rate)
    await userEvent.type(rate, '95')
    const next = form.getByRole('combobox', { name: 'Ein geänderter Satz gilt ab' }).querySelectorAll('option')[13].value

    await userEvent.selectOptions(form.getByRole('combobox', { name: 'Ein geänderter Satz gilt ab' }), next)
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))

    await waitFor(() => expect(api.updateProject).toHaveBeenCalledWith(7, 'Website', 95, next, { hours: null, amount: null }))
  })

  test('saving without touching the month sends the current month', async () => {
    renderAt('/time-tracking/1/7')
    const form = within(await editProject())
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))

    await waitFor(() => expect(api.updateProject).toHaveBeenCalledWith(7, 'Website', 80, thisMonth, { hours: null, amount: null }))
  })

  test('renaming keeps the rate and still sends the month, so the server adds no history', async () => {
    renderAt('/time-tracking/1/7')
    const form = within(await editProject())
    const name = form.getByRole('textbox', { name: /Name/ })
    await userEvent.clear(name)
    await userEvent.type(name, 'Neue Website')
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))

    await waitFor(() => expect(api.updateProject).toHaveBeenCalledWith(7, 'Neue Website', 80, thisMonth, { hours: null, amount: null }))
  })

  test('the select is not on the form of a new project', async () => {
    renderAt('/time-tracking/1')
    await userEvent.click(await screen.findByRole('button', { name: 'Neues Projekt' }))

    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Ein geänderter Satz gilt ab' })).not.toBeInTheDocument()
  })

  test('the select is in English after a language switch', async () => {
    renderAt('/time-tracking/1/7')
    await switchLocale('en')

    await userEvent.click(await screen.findByRole('button', { name: 'Edit Website' }))

    expect(await screen.findByRole('combobox', { name: 'A changed rate applies from' })).toBeInTheDocument()
  })

  test('shows an error and keeps the form when saving fails', async () => {
    api.updateProject.mockRejectedValue(new ApiError(400, 'validFrom must be a month as YYYY-MM'))
    renderAt('/time-tracking/1/7')
    const form = within(await editProject())

    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Projekt konnte nicht gespeichert werden.')
    expect(screen.getByRole('group', { name: 'Projekt bearbeiten' })).toBeInTheDocument()
  })

  test('Escape cancels the edit form and sends nothing', async () => {
    renderAt('/time-tracking/1/7')
    await editProject()

    await userEvent.keyboard('{Escape}')

    expect(screen.queryByRole('group', { name: 'Projekt bearbeiten' })).not.toBeInTheDocument()
    expect(api.updateProject).not.toHaveBeenCalled()
  })

  test('the edit form has no accessibility violations', async () => {
    renderAt('/time-tracking/1/7')
    await editProject()

    expect(await axe(document.body)).toHaveNoViolations()
  })
})

describe('the rate history on the Time tracking page', () => {
  test('is not shown for a project with a single rate', async () => {
    renderAt('/time-tracking/1/7')
    await screen.findByRole('heading', { name: 'Muster GmbH' })

    await waitFor(() => expect(api.getProjectRates).toHaveBeenCalledWith(7))
    expect(history()).not.toBeInTheDocument()
  })

  test('is shown below the project filter for a project with a changed rate, collapsed', async () => {
    api.getProjectRates.mockResolvedValue(raised)
    renderAt('/time-tracking/1/7')

    expect(await screen.findByText('Satzverlauf')).toBeInTheDocument()
    expect(document.querySelector('details')).not.toHaveAttribute('open')
    await userEvent.click(screen.getByText('Satzverlauf'))
    expect(screen.getByText('Ab November 2026: 95,00 €/h')).toBeVisible()
    expect(screen.getByText('Vor November 2026: 80,00 €/h')).toBeVisible()
  })

  test('is not shown without a selected project, and no rates are asked for', async () => {
    api.getProjectRates.mockResolvedValue(raised)
    renderAt('/time-tracking/1')
    await screen.findByRole('button', { name: /^Website\s*80,00/ })

    expect(history()).not.toBeInTheDocument()
    expect(api.getProjectRates).not.toHaveBeenCalled()
  })

  test('appears after saving a changed rate, from the rates of the server', async () => {
    renderAt('/time-tracking/1/7')
    const form = within(await editProject())
    api.getProjectRates.mockResolvedValue(raised)
    api.getProjects.mockResolvedValue([{ ...website, hourly_rate: '95.00' }, wartung])
    const rate = form.getByRole('spinbutton', { name: 'Stundensatz (€)' })
    await userEvent.clear(rate)
    await userEvent.type(rate, '95')

    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))

    expect(await screen.findByText('Satzverlauf')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Website\s*95,00/ })).toBeInTheDocument()
  })

  test('is dropped when another project is selected, and the rates of that project load', async () => {
    api.getProjectRates.mockImplementation(async (id) => (id === 7 ? raised : [{ validFrom: '1970-01-01', hourlyRate: '60.00' }]))
    renderAt('/time-tracking/1/7')
    await screen.findByText('Satzverlauf')

    await userEvent.click(screen.getByRole('button', { name: /Wartung/ }))

    await waitFor(() => expect(history()).not.toBeInTheDocument())
    expect(api.getProjectRates).toHaveBeenLastCalledWith(8)
  })

  test('the late answer for a project selected before is dropped', async () => {
    let answer
    api.getProjectRates.mockImplementation((id) => (id === 7 ? new Promise((resolve) => { answer = resolve }) : Promise.resolve([{ validFrom: '1970-01-01', hourlyRate: '60.00' }])))
    renderAt('/time-tracking/1/7')
    await waitFor(() => expect(api.getProjectRates).toHaveBeenCalledWith(7))
    await userEvent.click(screen.getByRole('button', { name: /Wartung/ }))
    await waitFor(() => expect(api.getProjectRates).toHaveBeenCalledWith(8))

    answer(raised)
    await new Promise((resolve) => setTimeout(resolve, 20))

    expect(history()).not.toBeInTheDocument()
  })

  test('is not shown for an address of a project that does not exist, and nothing is asked', async () => {
    renderAt('/time-tracking/1/99')
    await screen.findByText('Dieses Projekt existiert nicht (mehr).')

    expect(api.getProjectRates).not.toHaveBeenCalled()
    expect(history()).not.toBeInTheDocument()
  })

  test('a failing rates request shows no history and no error, the page works', async () => {
    api.getProjectRates.mockRejectedValue(new ApiError(0, 'unreachable'))
    renderAt('/time-tracking/1/7')

    expect(await screen.findByRole('heading', { name: 'Muster GmbH' })).toBeInTheDocument()
    await waitFor(() => expect(api.getProjectRates).toHaveBeenCalled())
    expect(history()).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('is in English after a language switch', async () => {
    api.getProjectRates.mockResolvedValue(raised)
    renderAt('/time-tracking/1/7')
    await screen.findByText('Satzverlauf')

    await switchLocale('en')

    expect(await screen.findByText('Rate history')).toBeInTheDocument()
  })

  test('has no accessibility violations when open', async () => {
    api.getProjectRates.mockResolvedValue(raised)
    renderAt('/time-tracking/1/7')
    await userEvent.click(await screen.findByText('Satzverlauf'))

    expect(await axe(document.body)).toHaveNoViolations()
  })
})

describe('the notice about already sent reports on the Time tracking page', () => {
  const notice = 'Bereits versendete Berichte zeigen jetzt andere Beträge:'
  const withSent = (sentReports) => api.updateProject.mockResolvedValue({ ...website, hourly_rate: '95.00', ...(sentReports && { sentReports }) })
  const saveRaisedRate = async (rateValue = '95') => {
    const form = within(await editProject())
    const rate = form.getByRole('spinbutton', { name: 'Stundensatz (€)' })
    await userEvent.clear(rate)
    await userEvent.type(rate, rateValue)
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))
  }
  // The live region is the one with aria-live="polite" that holds the notice; the page has others (the timer)
  const liveRegion = () => document.querySelector('[aria-live="polite"]:not([role])')

  test('is not there after saving a rate when the answer has no sentReports', async () => {
    withSent(null)
    renderAt('/time-tracking/1/7')

    await saveRaisedRate()

    await waitFor(() => expect(api.updateProject).toHaveBeenCalled())
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Projekt bearbeiten' })).not.toBeInTheDocument())
    expect(screen.queryByText(notice)).not.toBeInTheDocument()
  })

  test('is not there for an empty sentReports list', async () => {
    withSent([])
    renderAt('/time-tracking/1/7')

    await saveRaisedRate()

    await waitFor(() => expect(screen.queryByRole('group', { name: 'Projekt bearbeiten' })).not.toBeInTheDocument())
    expect(screen.queryByText(notice)).not.toBeInTheDocument()
  })

  test('names the months as links to their reports after saving a changed rate', async () => {
    withSent([{ year: 2026, month: 9 }, { year: 2026, month: 10 }, { year: 2027, month: 1 }])
    renderAt('/time-tracking/1/7')

    await saveRaisedRate()

    expect(await screen.findByText(notice)).toBeInTheDocument()
    const links = within(screen.getByText(notice).closest('div')).getAllByRole('link')
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['September 2026', '/reports/1/2026-09'],
      ['Oktober 2026', '/reports/1/2026-10'],
      ['Januar 2027', '/reports/1/2027-01'],
    ])
  })

  test('is in English with English month names after a language switch', async () => {
    withSent([{ year: 2026, month: 10 }])
    renderAt('/time-tracking/1/7')
    await saveRaisedRate()
    await screen.findByText(notice)

    await switchLocale('en')

    expect(await screen.findByText('Already sent reports now show different amounts:')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'October 2026' })).toHaveAttribute('href', '/reports/1/2026-10')
  })

  test('the live region is there before the notice appears, and the notice appears inside it', async () => {
    withSent([{ year: 2026, month: 10 }])
    renderAt('/time-tracking/1/7')
    await screen.findByRole('button', { name: 'Website bearbeiten' })
    const region = liveRegion()
    expect(region).toBeInTheDocument()
    expect(region).toBeEmptyDOMElement()

    await saveRaisedRate()

    await screen.findByText(notice)
    expect(liveRegion()).toBe(region)
    expect(region).toHaveTextContent(notice)
  })

  test('is replaced by the notice of the next save, and gone when that save reaches no report', async () => {
    withSent([{ year: 2026, month: 10 }])
    renderAt('/time-tracking/1/7')
    await saveRaisedRate()
    expect(await screen.findByRole('link', { name: 'Oktober 2026' })).toBeInTheDocument()

    withSent([{ year: 2026, month: 12 }])
    await saveRaisedRate('100')
    expect(await screen.findByRole('link', { name: 'Dezember 2026' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Oktober 2026' })).not.toBeInTheDocument()

    withSent(null)
    await saveRaisedRate('105')
    await waitFor(() => expect(screen.queryByText(notice)).not.toBeInTheDocument())
  })

  test('is cleared when another project is selected', async () => {
    withSent([{ year: 2026, month: 10 }])
    renderAt('/time-tracking/1/7')
    await saveRaisedRate()
    await screen.findByText(notice)

    await userEvent.click(screen.getByRole('button', { name: /Wartung/ }))

    await waitFor(() => expect(screen.queryByText(notice)).not.toBeInTheDocument())
  })

  test('is cleared when another customer is selected', async () => {
    api.getCustomers.mockResolvedValue([muster, { id: 2, name: 'Andere AG', archived_at: null }])
    withSent([{ year: 2026, month: 10 }])
    renderAt('/time-tracking/1/7')
    await saveRaisedRate()
    await screen.findByText(notice)

    await userEvent.click(screen.getByRole('button', { name: /Andere AG/ }))

    await waitFor(() => expect(screen.queryByText(notice)).not.toBeInTheDocument())
  })

  test('is not shown when saving fails', async () => {
    api.updateProject.mockRejectedValue(new ApiError(500, 'Failed to update project'))
    renderAt('/time-tracking/1/7')

    await saveRaisedRate()

    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.queryByText(notice)).not.toBeInTheDocument()
  })

  test('has no accessibility violations with the notice', async () => {
    withSent([{ year: 2026, month: 9 }, { year: 2026, month: 10 }])
    renderAt('/time-tracking/1/7')
    await saveRaisedRate()
    await screen.findByText(notice)

    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('a link to a report can be used with the keyboard', async () => {
    withSent([{ year: 2026, month: 10 }])
    renderAt('/time-tracking/1/7')
    await saveRaisedRate()
    const link = await screen.findByRole('link', { name: 'Oktober 2026' })

    link.focus()

    expect(link).toHaveFocus()
  })
})
