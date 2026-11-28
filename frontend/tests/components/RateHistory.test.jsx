import { describe, expect, test } from 'vitest'
import { render, screen, within } from '../support/render'
import userEvent from '@testing-library/user-event'
import { axe } from '../support/axe'
import { i18n } from '@/i18n'
import RateHistory from '@/components/RateHistory'

const raised = [{ validFrom: '2026-11-01', hourlyRate: '95.00' }, { validFrom: '1970-01-01', hourlyRate: '80.00' }]
const several = [
  { validFrom: '2027-02-01', hourlyRate: '110.00' },
  { validFrom: '2026-11-01', hourlyRate: '95.00' },
  { validFrom: '1970-01-01', hourlyRate: '80.00' },
]
const details = () => document.querySelector('details')
const items = () => within(screen.getByRole('list', { hidden: true })).getAllByRole('listitem', { hidden: true }).map((li) => li.textContent.replace(/\s/g, ' '))

describe('RateHistory', () => {
  test.each([[undefined], [null], [[]], [[{ validFrom: '1970-01-01', hourlyRate: '80.00' }]]])('shows nothing for %j', (rates) => {
    const { container } = render(<RateHistory rates={rates} />)

    expect(container).toBeEmptyDOMElement()
  })

  test('is collapsed until the user opens it', async () => {
    render(<RateHistory rates={raised} />)

    expect(details()).not.toHaveAttribute('open')
    await userEvent.click(screen.getByText('Satzverlauf'))
    expect(details()).toHaveAttribute('open')
    expect(screen.getByRole('list')).toBeVisible()
  })

  // jsdom does not open a details element on Enter or Space (the browser does), so only the way in is checked here
  test('the summary can be reached with the Tab key', async () => {
    render(<RateHistory rates={raised} />)

    await userEvent.tab()

    expect(screen.getByText('Satzverlauf')).toHaveFocus()
  })

  test('lists the rates newest first: from a month on, and the oldest one before the month of the next', () => {
    render(<RateHistory rates={several} />)

    expect(items()).toEqual(['Ab Februar 2027: 110,00 €/h', 'Ab November 2026: 95,00 €/h', 'Vor November 2026: 80,00 €/h'])
  })

  test('two rates give one "from" and one "before" line', () => {
    render(<RateHistory rates={raised} />)

    expect(items()).toEqual(['Ab November 2026: 95,00 €/h', 'Vor November 2026: 80,00 €/h'])
  })

  test('has English texts', () => {
    i18n.activate('en')
    render(<RateHistory rates={raised} />)

    expect(screen.getByText('Rate history')).toBeInTheDocument()
    expect(items()).toEqual(['From November 2026: €95.00/h', 'Before November 2026: €80.00/h'])
  })

  test('follows a language switch', async () => {
    const { rerender } = render(<RateHistory rates={raised} />)
    i18n.activate('en')
    rerender(<RateHistory rates={raised} />)

    expect(await screen.findByText('Rate history')).toBeInTheDocument()
  })

  test('shows a rate of 0', () => {
    render(<RateHistory rates={[{ validFrom: '2026-11-01', hourlyRate: '0.00' }, { validFrom: '1970-01-01', hourlyRate: '80.00' }]} />)

    expect(items()[0]).toBe('Ab November 2026: 0,00 €/h')
  })

  test('has no accessibility violations, closed and open', async () => {
    const { container } = render(<RateHistory rates={several} />)
    expect(await axe(container)).toHaveNoViolations()

    await userEvent.click(screen.getByText('Satzverlauf'))
    expect(await axe(container)).toHaveNoViolations()
  })
})
