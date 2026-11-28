// The month choices of the rate of a project and the labels of its history. A rate applies from the first day of a month, as
// 'YYYY-MM' in the form and 'YYYY-MM-DD' in the history of the server.

// 'YYYY-MM' of a date in local time
export const monthValue = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`

// "December 2026" for 'YYYY-MM-DD' or 'YYYY-MM' (calendar months, so UTC)
export function rateMonthLabel(i18n, value) {
  const [year, month] = value.split('-').map(Number)
  return i18n.date(new Date(Date.UTC(year, month - 1, 1)), { month: 'long', year: 'numeric', timeZone: 'UTC' })
}

// The months a new rate can start in: a year back and a year ahead of `now`, as [{ value: 'YYYY-MM', label }], oldest first
export function rateMonthOptions(i18n, now = new Date()) {
  return Array.from({ length: 25 }, (_, index) => {
    const value = monthValue(new Date(now.getFullYear(), now.getMonth() - 12 + index, 1))
    return { value, label: rateMonthLabel(i18n, value) }
  })
}
