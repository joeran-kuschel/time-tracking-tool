import { describe, expect, test } from 'vitest'
import { entryMinutes } from '@/format'
import {
  byCustomer, dailyMinutes, dashboardRange, isoWeek, startOfWeek, trackedMinutes, weekMinutes, weekNumber, weeklyMinutes, workingDaysSoFar,
} from '@/dashboard'

// Thursday, 24 September 2026
const now = new Date(2026, 8, 24, 15, 0)

const entry = (id, customer, project, rate, start, end) => ({
  id, customer_id: customer.id, customer_name: customer.name, project_id: project.id, project_name: project.name,
  hourly_rate: rate, start_time: start, end_time: end,
})
const muster = { id: 1, name: 'Muster GmbH' }
const berger = { id: 2, name: 'Berger' }
const website = { id: 7, name: 'Website' }
const shop = { id: 8, name: 'Shop' }
const pflege = { id: 9, name: 'Pflege' }

const entries = [
  entry(1, muster, website, '95.00', '2026-08-31T09:00:00', '2026-08-31T11:00:00'), // Monday before the month
  entry(2, muster, website, '95.00', '2026-09-01T09:00:00', '2026-09-01T12:30:00'),
  entry(3, muster, shop, '80.00', '2026-09-21T09:00:00', '2026-09-21T10:30:00'),
  entry(4, berger, pflege, '85.00', '2026-09-22T13:00:00', '2026-09-22T17:00:00'),
  entry(5, berger, pflege, '85.00', '2026-09-24T09:00:00', null), // running
]

describe('weeks', () => {
  test('start on Monday', () => {
    expect(startOfWeek(now)).toEqual(new Date(2026, 8, 21))
    expect(startOfWeek(new Date(2026, 8, 27, 23))).toEqual(new Date(2026, 8, 21))
    expect(startOfWeek(new Date(2026, 8, 21))).toEqual(new Date(2026, 8, 21))
  })

  test('are numbered by ISO 8601', () => {
    expect(isoWeek(now)).toBe(39)
    expect(isoWeek(new Date(2026, 8, 1))).toBe(36)
    expect(isoWeek(new Date(2027, 0, 1))).toBe(53)
    expect(isoWeek(new Date(2026, 0, 1))).toBe(1)
  })
})

describe('dashboardRange', () => {
  test('covers the month', () => {
    expect(dashboardRange(now)).toEqual({ from: new Date(2026, 8, 1), to: new Date(2026, 9, 1) })
  })

  // The range fits a week from Monday and one from Sunday, so the setting can change without loading again
  test('reaches back when a week started in the month before, whether it starts on Monday or Sunday', () => {
    expect(dashboardRange(new Date(2026, 8, 2))).toEqual({ from: new Date(2026, 7, 30), to: new Date(2026, 9, 1) })
  })

  test('reaches ahead when the week ends in the next month', () => {
    expect(dashboardRange(new Date(2026, 8, 29))).toEqual({ from: new Date(2026, 8, 1), to: new Date(2026, 9, 5) })
  })
})

describe('a week from Sunday', () => {
  // Thursday, 24 September 2026: the week from Monday starts on the 21st, the one from Sunday on the 20th
  test('startOfWeek goes back to the chosen day, and defaults to Monday', () => {
    expect(startOfWeek(now)).toEqual(new Date(2026, 8, 21))
    expect(startOfWeek(now, 1)).toEqual(new Date(2026, 8, 21))
    expect(startOfWeek(now, 0)).toEqual(new Date(2026, 8, 20))
    expect(startOfWeek(new Date(2026, 8, 20), 0)).toEqual(new Date(2026, 8, 20)) // a Sunday is its own week start
    expect(startOfWeek(new Date(2026, 8, 20), 1)).toEqual(new Date(2026, 8, 14)) // and belongs to the week from the 14th otherwise
    expect(startOfWeek(new Date(2026, 8, 19), 0)).toEqual(new Date(2026, 8, 13)) // Saturday
  })

  test('weekNumber is the ISO week that holds most of the days', () => {
    expect(weekNumber(now)).toBe(39)
    expect(weekNumber(now, 0)).toBe(39) // Sunday 20 to Saturday 26 September: its Monday is in ISO week 39
    expect(weekNumber(new Date(2026, 8, 20), 0)).toBe(39) // the Sunday itself is ISO week 38, but its week is number 39
    expect(isoWeek(new Date(2026, 8, 20))).toBe(38)
    expect(weekNumber(new Date(2026, 0, 1), 0)).toBe(1) // Thursday 1 January 2026 is in ISO week 1
  })

  test('weekMinutes counts from Sunday: the entry on Sunday 20 September joins the week', () => {
    const sunday = [entry(10, muster, website, '95.00', '2026-09-20T10:00:00', '2026-09-20T11:00:00'), ...entries]

    expect(weekMinutes(sunday, now, 0)).toBe(60 + 90 + 240)
    expect(weekMinutes(sunday, now)).toBe(90 + 240) // from Monday it belongs to the week before
  })

  test('weekMinutes from Sunday ends on Saturday', () => {
    const saturday = [entry(11, muster, website, '95.00', '2026-09-26T10:00:00', '2026-09-26T11:00:00'), entry(12, muster, website, '95.00', '2026-09-27T10:00:00', '2026-09-27T11:00:00')]

    expect(weekMinutes(saturday, now, 0)).toBe(60)
    expect(weekMinutes(saturday, now, 1)).toBe(120)
  })

  test('weeklyMinutes starts a new bar on Sunday and numbers it', () => {
    const rows = weeklyMinutes([], now, 0).map(({ week, start, end }) => [week, start.getDate(), end.getDate()])

    expect(rows).toEqual([[36, 1, 5], [37, 6, 12], [38, 13, 19], [39, 20, 26], [40, 27, 30]])
  })

  // Sunday 31 December 2023 starts a week whose Monday is 1 January 2024, ISO week 1; the Sunday itself is ISO week 52
  test('weekNumber counts a week from Sunday into the new year by its Monday', () => {
    expect(weekNumber(new Date(2023, 11, 31), 0)).toBe(1)
    expect(weekNumber(new Date(2023, 11, 30), 0)).toBe(52)
    expect(weekNumber(new Date(2023, 11, 31))).toBe(52)
  })

  test('weeklyMinutes numbers the first bar of January by the week it belongs to', () => {
    const rows = weeklyMinutes([], new Date(2024, 0, 10), 0).map(({ week, start, end }) => [week, start.getDate(), end.getDate()])

    expect(rows[0]).toEqual([1, 1, 6]) // Monday 1 to Saturday 6 January: the week from Sunday 31 December
  })

  test('dashboardRange covers a week from Sunday over the turn of the year', () => {
    expect(dashboardRange(new Date(2024, 0, 2))).toEqual({ from: new Date(2023, 11, 31), to: new Date(2024, 1, 1) })
  })

  test('weeklyMinutes from Monday is unchanged', () => {
    const rows = weeklyMinutes([], now).map(({ week, start, end }) => [week, start.getDate(), end.getDate()])

    expect(rows).toEqual([[36, 1, 6], [37, 7, 13], [38, 14, 20], [39, 21, 27], [40, 28, 30]])
  })
})

describe('weekMinutes', () => {
  test('adds up the finished entries of the current week', () => {
    expect(weekMinutes(entries, now)).toBe(90 + 240)
  })

  test('includes the days of the week in the month before', () => {
    expect(weekMinutes(entries, new Date(2026, 8, 2))).toBe(120 + 210)
  })
})

test('workingDaysSoFar counts Monday to Friday up to today', () => {
  expect(workingDaysSoFar(now)).toBe(18)
  expect(workingDaysSoFar(new Date(2026, 8, 1))).toBe(1)
  expect(workingDaysSoFar(new Date(2026, 10, 1))).toBe(0) // a Sunday
})

describe('dailyMinutes', () => {
  test('has one row per day of the month, without entries of other months', () => {
    const days = dailyMinutes(entries, now)

    expect(days).toHaveLength(30)
    expect(days[0]).toEqual({ date: new Date(2026, 8, 1), minutes: 210 })
    expect(days[20].minutes).toBe(90)
    expect(days[23].minutes).toBe(0)
    expect(days.reduce((sum, d) => sum + d.minutes, 0)).toBe(540)
  })
})

describe('weeklyMinutes', () => {
  test('has one row per calendar week touching the month, clipped to the month', () => {
    const weeks = weeklyMinutes(entries, now)

    expect(weeks.map((w) => w.week)).toEqual([36, 37, 38, 39, 40])
    expect(weeks[0]).toEqual({ week: 36, start: new Date(2026, 8, 1), end: new Date(2026, 8, 6), minutes: 210 })
    expect(weeks[3].minutes).toBe(330)
    expect(weeks[4]).toMatchObject({ start: new Date(2026, 8, 28), end: new Date(2026, 8, 30), minutes: 0 })
  })
})

describe('byCustomer', () => {
  test('adds up hours and amounts per customer, most hours first, with rates and projects', () => {
    const rows = byCustomer(entries.slice(1))

    expect(rows.map((r) => [r.name, r.minutes, r.amount])).toEqual([
      ['Muster GmbH', 300, 3.5 * 95 + 1.5 * 80],
      ['Berger', 240, 4 * 85],
    ])
    expect(rows[0].rates).toEqual([80, 95])
    expect(rows[0].projects.map((p) => p.project.name)).toEqual(['Website', 'Shop'])
  })

  test('leaves out customers with only a running entry', () => {
    expect(byCustomer([entries[4]])).toEqual([])
  })
})

describe('billing figures with rounded hours', () => {
  const at = (id, customer, projectId, rate, start, end, billed) => ({
    id, customer_id: customer, customer_name: `K${customer}`, project_id: projectId, project_name: `P${projectId}`, hourly_rate: rate,
    start_time: start, end_time: end, ...(billed ? { billed_hours: billed[0], billed_amount: billed[1] } : {}),
  })
  const rounded = [
    at(1, 1, 7, '95.00', '2026-09-01T09:00:00', '2026-09-01T10:05:00', ['1.25', '118.75']),
    at(2, 1, 8, '80.00', '2026-09-21T09:00:00', '2026-09-21T09:20:00', ['0.50', '40.00']),
    at(3, 2, 9, '85.00', '2026-09-22T13:00:00', '2026-09-22T13:07:00', ['0.25', '21.25']),
  ]

  test('byCustomer adds up the billed hours and amounts per customer', () => {
    const rows = byCustomer(rounded)

    expect(rows.map((r) => [r.name, r.minutes, r.amount])).toEqual([['K1', 105, 158.75], ['K2', 15, 21.25]])
  })

  test('the tracked minutes stay exact: trackedMinutes ignores billed_hours', () => {
    expect(trackedMinutes(rounded)).toBe(65 + 20 + 7)
    expect(trackedMinutes(rounded)).not.toBe(120)
  })

  test('the week minutes and the daily minutes stay exact', () => {
    const now = new Date(2026, 8, 24, 15, 0)

    expect(weekMinutes(rounded, now)).toBe(20 + 7)
    expect(dailyMinutes(rounded, now)[0].minutes).toBe(65)
  })

  test('trackedMinutes counts a running entry as 0', () => {
    expect(trackedMinutes([{ start_time: '2026-09-22T10:00:00', end_time: null }])).toBe(0)
  })
})

describe('byCustomer in whole minutes', () => {
  test('twelve entries of 5 minutes (billed 0.08 h) are 60 minutes, six of 10 minutes (0.17 h) too', () => {
    const many = (customer, count, billed) => Array.from({ length: count }, (_, i) => ({
      id: customer * 100 + i, customer_id: customer, customer_name: `K${customer}`, project_id: customer, project_name: 'P', hourly_rate: '60.00',
      start_time: '2026-09-21T09:00:00', end_time: '2026-09-21T09:03:00', billed_hours: billed, billed_amount: '1.00',
    }))

    const rows = byCustomer([...many(1, 12, '0.08'), ...many(2, 6, '0.17')])

    expect(rows.map((r) => [r.name, r.minutes])).toEqual([['K1', 60], ['K2', 60]])
  })

  test('sums whole minutes per entry: three entries of 30 seconds are 3 minutes', () => {
    const half = (id) => ({ id, start_time: '2026-09-21T09:00:00', end_time: '2026-09-21T09:00:30' })

    expect(trackedMinutes([1, 2, 3].map(half))).toBe(3)
  })
})

describe('dailyMinutes and weeklyMinutes counted as billed hours', () => {
  // 7 and 44 minutes on Tuesday the 1st, rounded up to quarter hours: 15 and 45; a running entry; one that ends before it starts
  const billedEntries = [
    { ...entry(21, muster, website, '95.00', '2026-09-01T09:00:00', '2026-09-01T09:07:00'), billed_hours: '0.25' },
    { ...entry(22, muster, website, '95.00', '2026-09-01T10:00:00', '2026-09-01T10:44:00'), billed_hours: '0.75' },
    entry(23, muster, website, '95.00', '2026-09-02T09:00:00', null),
    { ...entry(24, muster, website, '95.00', '2026-09-02T12:00:00', '2026-09-02T11:30:00'), billed_hours: null },
  ]

  test('count the exact tracked time by default', () => {
    expect(dailyMinutes(billedEntries, now)[0].minutes).toBe(51)
  })

  test('count the rounded hours of the report with entryMinutes', () => {
    const days = dailyMinutes(billedEntries, now, entryMinutes)

    expect(days[0].minutes).toBe(60)
  })

  test('count a running entry as 0 and an entry that ends before it starts as its exact negative minutes, as the billing figures do', () => {
    expect(dailyMinutes(billedEntries, now, entryMinutes)[1].minutes).toBe(-30)
  })

  test('weeklyMinutes passes the count on to the weeks', () => {
    const exact = weeklyMinutes(billedEntries, now)
    const billed = weeklyMinutes(billedEntries, now, 1, entryMinutes)

    expect(exact[0].minutes).toBe(51 - 30)
    expect(billed[0].minutes).toBe(60 - 30)
  })

  test('trackedMinutes stays exact whatever the entries carry', () => {
    expect(trackedMinutes(billedEntries.slice(0, 2))).toBe(51)
  })
})

describe('byCustomer with adjustments of the billable unit', () => {
  // Muster: Website 210 min (95.00), Shop 90 min (80.00); Berger: Pflege 240 min (85.00)
  const month = entries.slice(1)
  const adjustments = [{ projectId: 7, minutes: 30, amount: '47.50' }, { projectId: 9, minutes: 60, amount: '85.00' }]

  test('adds each adjustment to the customer that owns the project', () => {
    const rows = byCustomer(month, adjustments)

    expect(rows.map((r) => [r.name, r.minutes, r.amount])).toEqual([
      ['Muster GmbH', 330, 4 * 95 + 1.5 * 80],
      ['Berger', 300, 5 * 85],
    ])
    expect(rows.find((r) => r.name === 'Muster GmbH').projects.map((p) => [p.project.name, p.minutes])).toEqual([['Website', 240], ['Shop', 90]])
  })

  test('orders the customers by the billed minutes: a unit can change who comes first', () => {
    // Without the unit Muster has 300 minutes and Berger 240; with 120 more Berger has 360
    expect(byCustomer(month).map((r) => r.name)).toEqual(['Muster GmbH', 'Berger'])
    expect(byCustomer(month, [{ projectId: 9, minutes: 120, amount: '170.00' }]).map((r) => r.name)).toEqual(['Berger', 'Muster GmbH'])
  })

  test('is as before without adjustments', () => {
    expect(byCustomer(month, [])).toEqual(byCustomer(month))
  })

  test('a cent-only adjustment changes the amount of its customer only', () => {
    const rows = byCustomer(month, [{ projectId: 9, minutes: 0, amount: '0.01' }])

    expect(rows.find((r) => r.name === 'Berger')).toMatchObject({ minutes: 240 })
    expect(rows.find((r) => r.name === 'Berger').amount).toBeCloseTo(340.01, 10)
    expect(rows.find((r) => r.name === 'Muster GmbH').amount).toBeCloseTo(3.5 * 95 + 1.5 * 80, 10)
  })

  test('a customer with only a running entry stays out, whatever the adjustments', () => {
    expect(byCustomer([entries[4]], [{ projectId: 9, minutes: 60, amount: '85.00' }])).toEqual([])
  })
})
