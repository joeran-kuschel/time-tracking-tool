import { describe, expect, test } from 'vitest'
import { render, screen } from '../support/render'
import { axe } from '../support/axe'
import { switchLocale } from '@/i18n'
import BudgetStatus from '@/components/BudgetStatus'
import { budgetStatus } from '@/budget'

const hours = (usedMinutes, budget = '10.00') => budgetStatus({ id: 1, budget_hours: budget, budget_amount: null }, { usedMinutes })
const amount = (usedAmount, budget = '100.00') => budgetStatus({ id: 1, budget_hours: null, budget_amount: budget }, { usedAmount })
const warning = () => screen.getByRole('status')

describe('BudgetStatus', () => {
  test('says how much of an hours budget is used, in words and numbers', () => {
    render(<BudgetStatus status={hours(150)} />)

    expect(screen.getByText('Budget: 2:30 h von 10:00 h verbraucht (25 %)')).toBeInTheDocument()
    expect(warning()).toBeEmptyDOMElement()
  })

  test('says how much of an amount budget is used, with the amounts in the format of the language', () => {
    render(<BudgetStatus status={amount('25.50', '1000.00')} />)

    expect(screen.getByText(/Budget: 25,50\s€ von 1\.000,00\s€ verbraucht \(2 %\)/)).toBeInTheDocument()
  })

  test('warns in words from 80 %', () => {
    render(<BudgetStatus status={hours(480)} />)

    expect(warning()).toHaveTextContent('Fast aufgebraucht: 80 % des Budgets sind verbraucht.')
  })

  test('says so when the budget is exactly used', () => {
    render(<BudgetStatus status={hours(600)} />)

    expect(warning()).toHaveTextContent('Das Budget ist ganz aufgebraucht.')
  })

  test('says by how much the budget is exceeded', () => {
    const { unmount } = render(<BudgetStatus status={hours(645)} />)
    expect(warning()).toHaveTextContent('Das Budget ist um 0:45 h überschritten.')
    unmount()

    render(<BudgetStatus status={amount('112.50')} />)
    expect(warning()).toHaveTextContent(/Das Budget ist um 12,50\s€ überschritten\./)
  })

  test('follows the language', async () => {
    render(<BudgetStatus status={hours(645)} />)

    await switchLocale('en')

    expect(await screen.findByText('Budget: 10:45 h of 10:00 h used (107 %)')).toBeInTheDocument()
    expect(warning()).toHaveTextContent('The budget is exceeded by 0:45 h.')
    await switchLocale('de')
  })

  test('has a polite status region that is there before a warning, and no violations at any level', async () => {
    const { container, rerender } = render(<BudgetStatus status={hours(60)} />)
    const region = warning()

    for (const minutes of [60, 480, 600, 700]) {
      rerender(<BudgetStatus status={hours(minutes)} />)
      expect(await axe(container)).toHaveNoViolations()
    }
    expect(warning()).toBe(region)
  })
})
