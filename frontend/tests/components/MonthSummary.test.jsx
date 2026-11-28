import { describe, expect, test, vi } from 'vitest'
import { renderWithRouter as render, screen, within } from '../support/render'
import userEvent from '@testing-library/user-event'
import { axe } from '../support/axe'
import { i18n } from '@/i18n'
import MonthSummary from '@/components/MonthSummary'

const now = new Date(2026, 8, 22, 12, 0)
const projects = [{ id: 7, name: 'Website', hourly_rate: '95.00' }, { id: 8, name: 'Wartung', hourly_rate: '80.00' }]
const entries = [
  { id: 1, project_id: 7, start_time: '2026-09-21T09:00:00', end_time: '2026-09-21T12:30:00' },
  { id: 2, project_id: 8, start_time: '2026-09-17T14:00:00', end_time: '2026-09-17T15:30:00' },
  { id: 3, project_id: 7, start_time: '2026-08-31T09:00:00', end_time: '2026-08-31T17:00:00' },
  { id: 4, project_id: 7, start_time: '2026-09-22T10:00:00', end_time: null },
]

function figure(label) {
  return screen.getByText(label).nextElementSibling
}

describe('MonthSummary', () => {
  test('sums up the finished entries of the current month', () => {
    render(<MonthSummary entries={entries} projects={projects} customerId={3} now={now} />)

    expect(screen.getByRole('heading', { name: 'September 2026' })).toBeInTheDocument()
    expect(figure('Stunden diesen Monat')).toHaveTextContent('5:00 h')
    expect(figure('Abrechenbarer Betrag')).toHaveTextContent('452,50 €')
    expect(figure('Einträge')).toHaveTextContent('2')
    const perProject = screen.getAllByRole('listitem')
    expect(within(perProject[0]).getByText('Website')).toBeInTheDocument()
    expect(perProject[0]).toHaveTextContent('3:30 h')
    expect(perProject[1]).toHaveTextContent('1:30 h')
  })

  test("gives screen readers each project's share of the total", () => {
    render(<MonthSummary entries={entries} projects={projects} customerId={3} now={now} />)
    const perProject = screen.getAllByRole('listitem')
    expect(perProject[0]).toHaveTextContent('3:30 h, 70 % vom Gesamtwert')
    expect(perProject[1]).toHaveTextContent('1:30 h, 30 % vom Gesamtwert')
  })

  test('words the share in the active language', () => {
    i18n.activate('en')
    render(<MonthSummary entries={entries} projects={projects} customerId={3} now={now} />)
    expect(screen.getAllByRole('listitem')[0]).toHaveTextContent('3:30 h, 70% of total')
  })

  test('says so when nothing is recorded this month', () => {
    render(<MonthSummary entries={[]} projects={projects} customerId={3} now={now} />)
    expect(screen.getByText('In diesem Monat ist noch keine Zeit erfasst.')).toBeInTheDocument()
  })

  test('opens the report', async () => {
    render(<MonthSummary entries={entries} projects={projects} customerId={3} now={now} />)

    expect(screen.getByRole('link', { name: 'Bericht öffnen' })).toHaveAttribute('href', '/reports/3')
  })

  // jsdom has no layout. Equal-width grid columns (`grid-cols-3`) let a long amount run into the next figure, so the
  // figures must size to their content; check the real layout in a browser.
  test('lets each figure size to its content instead of using equal grid columns', () => {
    render(<MonthSummary entries={entries} projects={projects} customerId={3} now={now} />)

    const list = screen.getByText('Stunden diesen Monat').closest('dl')
    expect(list).toHaveClass('flex', 'flex-wrap')
    expect(list.className).not.toMatch(/grid-cols/)
  })

  test('marks the durations as a length of time for assistive technology', () => {
    const { container } = render(<MonthSummary entries={entries} projects={projects} customerId={3} now={now} />)

    expect([...container.querySelectorAll('time')].map((t) => t.getAttribute('datetime'))).toEqual(['PT5H0M', 'PT3H30M', 'PT1H30M'])
  })

  test('has no detectable accessibility violations', async () => {
    const { container } = render(<MonthSummary entries={entries} projects={projects} customerId={3} now={now} />)
    expect(await axe(container)).toHaveNoViolations()
  })
})

describe('MonthSummary with a rounding rule', () => {
  // 65 min at 95.00 is 1.25 h = 118.75; 20 min at 80.00 is 0.50 h = 40.00 (billed_* come from the server)
  const rounded = [
    { id: 1, project_id: 7, start_time: '2026-09-21T09:00:00', end_time: '2026-09-21T10:05:00', billed_hours: '1.25', billed_amount: '118.75' },
    { id: 2, project_id: 8, start_time: '2026-09-17T14:00:00', end_time: '2026-09-17T14:20:00', billed_hours: '0.50', billed_amount: '40.00' },
    { id: 4, project_id: 7, start_time: '2026-09-22T10:00:00', end_time: null, billed_hours: null, billed_amount: null },
  ]
  const rule = { minutes: 15, direction: 'up' }

  test('shows the billed hours and amounts, per project too, and names the rule', () => {
    render(<MonthSummary entries={rounded} projects={projects} customerId={3} now={now} rounding={rule} />)

    expect(figure('Stunden diesen Monat')).toHaveTextContent('1:45 h')
    expect(figure('Abrechenbarer Betrag')).toHaveTextContent(/158,75\s€/)
    expect(figure('Einträge')).toHaveTextContent('2')
    const perProject = screen.getAllByRole('listitem')
    expect(perProject[0]).toHaveTextContent('Website')
    expect(perProject[0]).toHaveTextContent('1:15 h')
    expect(perProject[1]).toHaveTextContent('0:30 h')
    expect(screen.getByText('Stunden auf Viertelstunden aufgerundet.')).toBeInTheDocument()
  })

  test('names no rule and counts the exact hours without one', () => {
    render(<MonthSummary entries={entries} projects={projects} customerId={3} now={now} />)

    expect(screen.queryByText(/gerundet/)).not.toBeInTheDocument()
    expect(figure('Stunden diesen Monat')).toHaveTextContent('5:00 h')
  })

  test.each([['0.17', 6, 'ten minutes'], ['0.08', 12, 'five minutes']])('%s h billed per entry, %i entries: exactly 1:00 h, %s', (billed, count, _) => {
    const many = Array.from({ length: count }, (_, i) => ({
      id: i + 1, project_id: 7, start_time: '2026-09-21T09:00:00', end_time: '2026-09-21T09:03:00', billed_hours: billed, billed_amount: '1.00',
    }))
    render(<MonthSummary entries={many} projects={projects} customerId={3} now={now} rounding={{ minutes: 5, direction: 'nearest' }} />)

    expect(figure('Stunden diesen Monat')).toHaveTextContent('1:00 h')
    expect(screen.getAllByRole('listitem')[0]).toHaveTextContent('1:00 h')
  })

  test('names the rule in English', () => {
    i18n.activate('en')
    render(<MonthSummary entries={rounded} projects={projects} customerId={3} now={now} rounding={{ minutes: 30, direction: 'nearest' }} />)

    expect(screen.getByText('Hours rounded to the nearest half hour.')).toBeInTheDocument()
  })

  test('has no detectable accessibility violations with the note', async () => {
    const { container } = render(<MonthSummary entries={rounded} projects={projects} customerId={3} now={now} rounding={rule} />)

    expect(await axe(container)).toHaveNoViolations()
  })
})

describe('MonthSummary with a rounding rule that is mixed', () => {
  test('says the rounding differs by customer', () => {
    render(<MonthSummary entries={entries} projects={projects} customerId={3} now={now} rounding={{ mixed: true }} />)

    expect(screen.getByText('Die Rundung unterscheidet sich je Kunde.')).toBeInTheDocument()
  })
})

describe('MonthSummary with a billable unit', () => {
  // Website 3:30 h (95.00) and Wartung 1:30 h (80.00) in the month. A unit of 60: 3:30 -> 4:00 (+30 min, 47.50), 1:30 -> 2:00 (+30 min, 40.00)
  const billing = { unit: 60, adjustments: [{ projectId: 7, minutes: 30, amount: '47.50' }, { projectId: 8, minutes: 30, amount: '40.00' }] }

  test('shows the billed hours and amount, per project too, and names the unit', () => {
    render(<MonthSummary entries={entries} projects={projects} customerId={3} now={now} billing={billing} />)

    expect(figure('Stunden diesen Monat')).toHaveTextContent('6:00 h')
    expect(figure('Abrechenbarer Betrag')).toHaveTextContent(/540,00\s€/)
    expect(figure('Einträge')).toHaveTextContent('2')
    const perProject = screen.getAllByRole('listitem')
    expect(perProject[0]).toHaveTextContent('4:00 h')
    expect(perProject[1]).toHaveTextContent('2:00 h')
    expect(screen.getByText('Monatsstunden je Projekt auf volle Stunden aufgerundet.')).toBeInTheDocument()
  })

  test('gives the shares of the billed hours', () => {
    render(<MonthSummary entries={entries} projects={projects} customerId={3} now={now} billing={billing} />)

    expect(screen.getAllByRole('listitem')[0]).toHaveTextContent('4:00 h, 67 % vom Gesamtwert')
  })

  test('is exactly what the report of the month shows: hours and amounts of the projects add up to the totals', () => {
    // the report: Website 4:00 h = 380,00, Wartung 2:00 h = 160,00, total 6:00 h = 540,00
    render(<MonthSummary entries={entries} projects={projects} customerId={3} now={now} billing={billing} />)

    expect(figure('Stunden diesen Monat')).toHaveTextContent('6:00 h')
    expect(figure('Abrechenbarer Betrag')).toHaveTextContent(/540,00\s€/)
  })

  test('adds a cent-only adjustment to the amount and leaves the hours', () => {
    render(<MonthSummary entries={entries} projects={projects} customerId={3} now={now} billing={{ unit: 60, adjustments: [{ projectId: 7, minutes: 0, amount: '0.01' }] }} />)

    expect(figure('Stunden diesen Monat')).toHaveTextContent('5:00 h')
    expect(figure('Abrechenbarer Betrag')).toHaveTextContent(/452,51\s€/)
  })

  test('counts the adjustment on top of the rounded hours and names both notes', () => {
    const rounded = [{ id: 1, project_id: 7, start_time: '2026-09-21T09:00:00', end_time: '2026-09-21T09:20:00', billed_hours: '0.50', billed_amount: '47.50' }]
    render(<MonthSummary entries={rounded} projects={projects} customerId={3} now={now} rounding={{ minutes: 30, direction: 'up' }}
      billing={{ unit: 60, adjustments: [{ projectId: 7, minutes: 30, amount: '47.50' }] }} />)

    expect(figure('Stunden diesen Monat')).toHaveTextContent('1:00 h')
    expect(figure('Abrechenbarer Betrag')).toHaveTextContent(/95,00\s€/)
    expect(screen.getByText('Stunden auf halbe Stunden aufgerundet.')).toBeInTheDocument()
    expect(screen.getByText('Monatsstunden je Projekt auf volle Stunden aufgerundet.')).toBeInTheDocument()
  })

  test('names the unit in English', () => {
    i18n.activate('en')
    render(<MonthSummary entries={entries} projects={projects} customerId={3} now={now} billing={{ unit: 30, adjustments: [] }} />)

    expect(screen.getByText('Monthly hours of each project rounded up to half hours.')).toBeInTheDocument()
  })

  test('is as before without the billing prop, and with no unit', () => {
    const { rerender } = render(<MonthSummary entries={entries} projects={projects} customerId={3} now={now} />)
    expect(figure('Stunden diesen Monat')).toHaveTextContent('5:00 h')
    expect(screen.queryByText(/Monatsstunden/)).not.toBeInTheDocument()

    rerender(<MonthSummary entries={entries} projects={projects} customerId={3} now={now} billing={{ unit: 0, adjustments: [] }} />)

    expect(figure('Stunden diesen Monat')).toHaveTextContent('5:00 h')
    expect(figure('Abrechenbarer Betrag')).toHaveTextContent(/452,50\s€/)
    expect(screen.queryByText(/Monatsstunden/)).not.toBeInTheDocument()
  })

  test('a month without entries says so, with the unit of the customer and no adjustments', () => {
    render(<MonthSummary entries={[]} projects={projects} customerId={3} now={now} billing={{ unit: 60, adjustments: [] }} />)

    expect(screen.getByText('In diesem Monat ist noch keine Zeit erfasst.')).toBeInTheDocument()
  })

  test('has no detectable accessibility violations with the note', async () => {
    const { container } = render(<MonthSummary entries={entries} projects={projects} customerId={3} now={now} billing={billing} />)

    expect(await axe(container)).toHaveNoViolations()
  })
})
