import { describe, expect, test } from 'vitest'
import { renderWithRouter as render, screen } from '../../support/render'
import { axe } from '../../support/axe'
import { i18n } from '@/i18n'
import ByCustomer from '@/components/dashboard/ByCustomer'

const now = new Date(2026, 8, 22, 12, 0)
const rows = [
  { customerId: 1, name: 'Muster GmbH', minutes: 180, amount: 285, projects: [{ project: { name: 'Website' } }] },
  { customerId: 2, name: 'Berger', minutes: 60, amount: 85, projects: [{ project: { name: 'Pflege' } }] },
]

describe('ByCustomer with a rounding rule', () => {
  test('names the rule under the heading', () => {
    render(<ByCustomer rows={rows} now={now} rounding={{ minutes: 15, direction: 'up' }} />)

    expect(screen.getByText('Stunden auf Viertelstunden aufgerundet.')).toBeInTheDocument()
  })

  test('names no rule without one, and not for an empty month', () => {
    const { rerender } = render(<ByCustomer rows={rows} now={now} />)
    expect(screen.queryByText(/gerundet/)).not.toBeInTheDocument()

    rerender(<ByCustomer rows={[]} now={now} rounding={{ minutes: 15, direction: 'up' }} />)

    expect(screen.queryByText(/gerundet/)).not.toBeInTheDocument()
    expect(screen.getByText('In diesem Monat ist noch keine Zeit erfasst.')).toBeInTheDocument()
  })

  test('has no detectable accessibility violations with the note', async () => {
    const { container } = render(<ByCustomer rows={rows} now={now} rounding={{ minutes: 30, direction: 'nearest' }} />)

    expect(await axe(container)).toHaveNoViolations()
  })
})

describe('ByCustomer', () => {
  test('links each customer to the customer on the Time tracking page', () => {
    render(<ByCustomer rows={rows} now={now} />)

    expect(screen.getByRole('link', { name: /Muster GmbH/ })).toHaveAttribute('href', '/time-tracking/1')
    expect(screen.getByRole('link', { name: /Berger/ })).toHaveAttribute('href', '/time-tracking/2')
  })


  test("gives screen readers each customer's share of the total", () => {
    render(<ByCustomer rows={rows} now={now} />)
    expect(screen.getByRole('link', { name: /Muster GmbH.*3:00 h, 75\s%\svom Gesamtwert/ })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Berger.*1:00 h, 25\s%\svom Gesamtwert/ })).toBeInTheDocument()
  })

  test('follows the active language', () => {
    i18n.activate('en')
    render(<ByCustomer rows={rows} now={now} />)
    expect(screen.getByRole('link', { name: /Muster GmbH.*3:00 h, 75% of total/ })).toBeInTheDocument()
  })

  test('shows 0 % without NaN when the total time is 0', () => {
    const { container } = render(<ByCustomer rows={[{ ...rows[0], minutes: 0 }]} now={now} />)
    expect(container).toHaveTextContent('0 % vom Gesamtwert')
    expect(container).not.toHaveTextContent('NaN')
  })

  test('rounds the share to whole percent', () => {
    const thirds = [{ ...rows[0], minutes: 120 }, { ...rows[1], minutes: 60 }]
    render(<ByCustomer rows={thirds} now={now} />)
    expect(screen.getByRole('link', { name: /Muster GmbH.*2:00 h, 67\s%\svom Gesamtwert/ })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Berger.*1:00 h, 33\s%\svom Gesamtwert/ })).toBeInTheDocument()
  })

  test('shows no share when there are no customers', () => {
    const { container } = render(<ByCustomer rows={[]} now={now} />)
    expect(container).toHaveTextContent('In diesem Monat ist noch keine Zeit erfasst.')
    expect(container).not.toHaveTextContent('Gesamtwert')
  })

  test('has no detectable accessibility violations', async () => {
    const { container } = render(<ByCustomer rows={rows} now={now} />)
    expect(await axe(container)).toHaveNoViolations()
  })
})

describe('ByCustomer with rounding rules that differ by customer', () => {
  test('says so once under the heading, in German and English', () => {
    const { unmount } = render(<ByCustomer rows={rows} now={now} rounding={{ mixed: true }} />)
    expect(screen.getAllByText('Die Rundung unterscheidet sich je Kunde.')).toHaveLength(1)
    unmount()

    i18n.activate('en')
    render(<ByCustomer rows={rows} now={now} rounding={{ mixed: true }} />)

    expect(screen.getAllByText('Rounding differs by customer.')).toHaveLength(1)
  })

  test('says nothing for an empty month', () => {
    render(<ByCustomer rows={[]} now={now} rounding={{ mixed: true }} />)

    expect(screen.queryByText(/unterscheidet sich/)).not.toBeInTheDocument()
  })

  test('has no detectable accessibility violations', async () => {
    const { container } = render(<ByCustomer rows={rows} now={now} rounding={{ mixed: true }} />)

    expect(await axe(container)).toHaveNoViolations()
  })
})

describe('ByCustomer with a billable unit', () => {
  test.each([
    [30, 'Monatsstunden je Projekt auf halbe Stunden aufgerundet.'],
    [60, 'Monatsstunden je Projekt auf volle Stunden aufgerundet.'],
    [{ mixed: true }, 'Die abrechenbare Einheit unterscheidet sich je Kunde.'],
  ])('names the unit %j under the heading', (unit, sentence) => {
    render(<ByCustomer rows={rows} now={now} unit={unit} />)

    expect(screen.getByText(sentence)).toBeInTheDocument()
  })

  test('names both the rounding rule and the unit', () => {
    render(<ByCustomer rows={rows} now={now} rounding={{ minutes: 15, direction: 'up' }} unit={60} />)

    expect(screen.getByText('Stunden auf Viertelstunden aufgerundet.')).toBeInTheDocument()
    expect(screen.getByText('Monatsstunden je Projekt auf volle Stunden aufgerundet.')).toBeInTheDocument()
  })

  test('names no unit without one, and not for an empty month', () => {
    const { rerender } = render(<ByCustomer rows={rows} now={now} unit={0} />)
    expect(screen.queryByText(/Monatsstunden/)).not.toBeInTheDocument()

    rerender(<ByCustomer rows={[]} now={now} unit={60} />)
    expect(screen.queryByText(/Monatsstunden/)).not.toBeInTheDocument()
  })

  test('has no detectable accessibility violations with the note', async () => {
    const { container } = render(<ByCustomer rows={rows} now={now} unit={60} />)

    expect(await axe(container)).toHaveNoViolations()
  })
})
