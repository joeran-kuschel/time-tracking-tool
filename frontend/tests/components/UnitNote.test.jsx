import { describe, expect, test } from 'vitest'
import { render, screen } from '../support/render'
import { axe } from '../support/axe'
import { i18n } from '@/i18n'
import UnitNote from '@/components/UnitNote'

describe('UnitNote', () => {
  test.each([
    [30, 'Monatsstunden je Projekt auf halbe Stunden aufgerundet.'],
    [60, 'Monatsstunden je Projekt auf volle Stunden aufgerundet.'],
    [{ mixed: true }, 'Die abrechenbare Einheit unterscheidet sich je Kunde.'],
  ])('names the unit %j in German', (unit, sentence) => {
    render(<UnitNote unit={unit} />)

    expect(screen.getByText(sentence)).toBeInTheDocument()
  })

  test.each([
    [30, 'Monthly hours of each project rounded up to half hours.'],
    [60, 'Monthly hours of each project rounded up to full hours.'],
    [{ mixed: true }, 'Billable unit differs by customer.'],
  ])('names the unit %j in English', (unit, sentence) => {
    i18n.activate('en')
    render(<UnitNote unit={unit} />)

    expect(screen.getByText(sentence)).toBeInTheDocument()
  })

  test('follows a language switch', () => {
    const { rerender } = render(<UnitNote unit={60} />)
    expect(screen.getByText('Monatsstunden je Projekt auf volle Stunden aufgerundet.')).toBeInTheDocument()

    i18n.activate('en')
    rerender(<UnitNote unit={60} />)

    expect(screen.getByText('Monthly hours of each project rounded up to full hours.')).toBeInTheDocument()
  })

  test.each([[0], [null], [undefined], [45]])('shows nothing for %j', (unit) => {
    const { container } = render(<UnitNote unit={unit} />)

    expect(container).toBeEmptyDOMElement()
  })

  test('takes its own class', () => {
    render(<UnitNote unit={30} className="mt-4" />)

    expect(screen.getByText('Monatsstunden je Projekt auf halbe Stunden aufgerundet.')).toHaveClass('mt-4')
  })

  test('has no detectable accessibility violations', async () => {
    const { container } = render(<UnitNote unit={60} />)

    expect(await axe(container)).toHaveNoViolations()
  })
})
