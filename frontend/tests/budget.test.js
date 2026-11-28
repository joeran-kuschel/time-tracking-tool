import { describe, expect, test } from 'vitest'
import { budgetStatus, budgetStatuses, NEARLY_USED } from '@/budget'

const hours = (budget) => ({ id: 1, budget_hours: budget, budget_amount: null })
const amount = (budget) => ({ id: 1, budget_hours: null, budget_amount: budget })

describe('budgetStatus', () => {
  test('is null for a project without a budget', () => {
    expect(budgetStatus({ id: 1, budget_hours: null, budget_amount: null }, { usedMinutes: 500 })).toBeNull()
    expect(budgetStatus({ id: 1 }, undefined)).toBeNull()
  })

  test('counts a budget in hours in minutes, and reads the decimals the server sends as text', () => {
    expect(budgetStatus(hours('40.00'), { usedMinutes: 600 })).toMatchObject({ kind: 'hours', budget: 2400, used: 600, percent: 25, level: 'ok' })
    expect(budgetStatus(hours(1.5), { usedMinutes: 0 })).toMatchObject({ budget: 90, used: 0, percent: 0 })
  })

  test('counts a budget in an amount in cents', () => {
    expect(budgetStatus(amount('3000.50'), { usedAmount: '1500.25' })).toMatchObject({ kind: 'amount', budget: 300050, used: 150025, percent: 50, level: 'ok' })
  })

  test('a project without time yet has used 0', () => {
    expect(budgetStatus(hours('10.00'), undefined)).toMatchObject({ used: 0, percent: 0, level: 'ok' })
    expect(budgetStatus(amount('10.00'), undefined)).toMatchObject({ used: 0, level: 'ok' })
  })

  test('is nearly used up from 80 % on and used up from 100 %, with the borders on the upper level', () => {
    const level = (usedMinutes) => budgetStatus(hours('10.00'), { usedMinutes }).level

    expect(NEARLY_USED).toBe(0.8)
    expect(level(479)).toBe('ok')
    expect(level(480)).toBe('nearly')
    expect(level(599)).toBe('nearly')
    expect(level(600)).toBe('over')
    expect(level(900)).toBe('over')
  })

  test('shows the percent rounded down, so 79.9 % does not read as 80 %', () => {
    const status = budgetStatus(hours('10.00'), { usedMinutes: 479 })

    expect(status.percent).toBe(79)
    expect(status.level).toBe('ok')
    expect(budgetStatus(hours('10.00'), { usedMinutes: 599 }).percent).toBe(99)
  })

  test('works for amounts at the borders too', () => {
    const level = (usedAmount) => budgetStatus(amount('100.00'), { usedAmount }).level

    expect(level('79.99')).toBe('ok')
    expect(level('80.00')).toBe('nearly')
    expect(level('100.00')).toBe('over')
    expect(level('100.01')).toBe('over')
  })
})

describe('budgetStatus: decimals', () => {
  // The percent is computed with whole numbers: as a float, 174 / 600 * 100 is 28.999999999999996 and would read 28 %
  test('shows exactly 29 % for 2:54 h of a 10 h budget', () => {
    expect(budgetStatus({ budget_hours: '10.00' }, { usedMinutes: 174 }).percent).toBe(29)
  })

  // The same for an amount: 0.57 of 1.00 EUR is 57 cents of 100, but 0.57 * 100 is 56.99999999999999
  test('shows exactly 57 % for 0.57 EUR of a 1 EUR budget', () => {
    expect(budgetStatus({ budget_amount: '1.00' }, { usedAmount: '0.57' }).percent).toBe(57)
  })

  test('does not lose a cent of a budget like 0.1 + 0.2', () => {
    const status = budgetStatus({ budget_amount: String(0.1 + 0.2) }, { usedAmount: '0.30' })

    expect(status).toMatchObject({ budget: 30, used: 30, level: 'over' })
  })

  test('copes with the largest budget', () => {
    const status = budgetStatus({ budget_amount: '1000000.00' }, { usedAmount: '999999.99' })

    expect(status).toMatchObject({ percent: 99, level: 'nearly' })
  })
})

describe('budgetStatuses', () => {
  test('lists the projects that have a budget by their id, each with its own use', () => {
    const projects = [{ id: 1, budget_hours: '10.00', budget_amount: null }, { id: 2, budget_hours: null, budget_amount: null }, { id: 3, budget_hours: null, budget_amount: '50.00' }]
    const uses = [{ projectId: 1, usedMinutes: 300, usedAmount: '20.00' }, { projectId: 3, usedMinutes: 60, usedAmount: '55.00' }]

    const statuses = budgetStatuses(projects, uses)

    expect([...statuses.keys()]).toEqual([1, 3])
    expect(statuses.get(1)).toMatchObject({ kind: 'hours', percent: 50 })
    expect(statuses.get(3)).toMatchObject({ kind: 'amount', level: 'over' })
  })

  test('is empty without projects', () => {
    expect(budgetStatuses([], []).size).toBe(0)
  })
})
