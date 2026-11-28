import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { api, ApiError, fileNameFrom, onSessionEnded } from '@/api'

function mockFetch(status, body) {
  const fetch = vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    statusText: 'Status text',
    json: () => (body === undefined ? Promise.reject(new SyntaxError('no body')) : Promise.resolve(body)),
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

beforeEach(() => {
  // The browser's time zone, sent with reports and the dashboard
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ timeZone: 'Europe/Berlin' })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  onSessionEnded(() => {})
})

describe('api', () => {
  test('returns the parsed JSON on success', async () => {
    mockFetch(200, [{ id: 1, name: 'Kunde' }])
    await expect(api.getCustomers()).resolves.toEqual([{ id: 1, name: 'Kunde' }])
  })

  test('sends method, JSON header and body', async () => {
    const fetch = mockFetch(201, { id: 5 })
    await api.createTimeEntry(3, '2026-09-21T08:00:00Z', 'Konzept')

    const [url, options] = fetch.mock.calls[0]
    expect(url).toMatch(/\/time-entries$/)
    expect(options.method).toBe('POST')
    expect(options.headers).toEqual({ 'Content-Type': 'application/json' })
    expect(JSON.parse(options.body)).toEqual({ projectId: 3, startTime: '2026-09-21T08:00:00Z', description: 'Konzept' })
  })

  test('sends GET requests without a body', async () => {
    const fetch = mockFetch(200, [])
    await api.getCustomerTimeEntries(3)
    expect(fetch.mock.calls[0][0]).toMatch(/\/time-entries\/customer\/3\?tz=Europe%2FBerlin$/)
    expect(fetch.mock.calls[0][1]).toEqual({ credentials: 'include', method: 'GET' })
  })

  test('asks for what the billable unit adds to the month of a customer, in the browser\'s time zone', async () => {
    const fetch = mockFetch(200, { unit: 60, adjustments: [] })

    await expect(api.getCustomerBilling(3, { month: 9, year: 2026 })).resolves.toEqual({ unit: 60, adjustments: [] })

    expect(fetch.mock.calls[0][0]).toMatch(/\/time-entries\/customer\/3\/billing\?month=9&year=2026&tz=Europe%2FBerlin$/)
    expect(fetch.mock.calls[0][1]).toEqual({ credentials: 'include', method: 'GET' })
  })

  test('getCustomerBilling throws an ApiError for an unknown customer', async () => {
    mockFetch(404, { error: 'Customer not found' })

    await expect(api.getCustomerBilling(99, { month: 9, year: 2026 })).rejects.toMatchObject({ status: 404 })
  })

  test('asks for the running entry', async () => {
    const fetch = mockFetch(200, null)
    await expect(api.getActiveEntry()).resolves.toBeNull()
    expect(fetch.mock.calls[0][0]).toMatch(/\/time-entries\/active$/)
  })

  test.each([
    ['updateCustomer', [1, 'Neu', 'a@b.de'], '/customers/1', 'PUT', { name: 'Neu', email: 'a@b.de' }],
    ['updateCustomer', [1, 'Neu', 'a@b.de', { roundingMinutes: 15, roundingDirection: 'up' }], '/customers/1', 'PUT', { name: 'Neu', email: 'a@b.de', roundingMinutes: 15, roundingDirection: 'up' }],
    ['updateCustomer', [1, 'Neu', 'a@b.de', { roundingMinutes: null, roundingDirection: null }], '/customers/1', 'PUT', { name: 'Neu', email: 'a@b.de', roundingMinutes: null, roundingDirection: null }],
    ['createCustomer', ['Neu', 'a@b.de', { roundingMinutes: 0, roundingDirection: 'up' }], '/customers', 'POST', { name: 'Neu', email: 'a@b.de', roundingMinutes: 0, roundingDirection: 'up' }],
    ['createCustomer', ['Neu', 'a@b.de', { reportLanguage: 'en' }], '/customers', 'POST', { name: 'Neu', email: 'a@b.de', reportLanguage: 'en' }],
    ['updateCustomer', [1, 'Neu', 'a@b.de', { reportLanguage: null }], '/customers/1', 'PUT', { name: 'Neu', email: 'a@b.de', reportLanguage: null }],
    ['updateCustomer', [1, 'Neu', 'a@b.de', { roundingMinutes: 15, roundingDirection: 'up', reportLanguage: 'de' }], '/customers/1', 'PUT', { name: 'Neu', email: 'a@b.de', roundingMinutes: 15, roundingDirection: 'up', reportLanguage: 'de' }],
    ['deleteCustomer', [1], '/customers/1', 'DELETE', undefined],
    ['createProject', [1, 'Web', 80, { hours: 40, amount: null }], '/projects', 'POST', { customerId: 1, name: 'Web', hourlyRate: 80, budgetHours: 40, budgetAmount: null }],
    ['createProject', [1, 'Web', 80], '/projects', 'POST', { customerId: 1, name: 'Web', hourlyRate: 80 }],
    ['updateProject', [3, 'Web', 80, undefined, { hours: null, amount: 500 }], '/projects/3', 'PUT', { name: 'Web', hourlyRate: 80, budgetHours: null, budgetAmount: 500, tz: expect.any(String) }],
    ['updateProject', [3, 'Web', 80], '/projects/3', 'PUT', { name: 'Web', hourlyRate: 80, tz: expect.any(String) }],
    ['updateProject', [3, 'Web', 95, '2026-11'], '/projects/3', 'PUT', { name: 'Web', hourlyRate: 95, validFrom: '2026-11', tz: expect.any(String) }],
    ['updateProject', [3, 'Web', 95, ''], '/projects/3', 'PUT', { name: 'Web', hourlyRate: 95, tz: expect.any(String) }],
    ['updateProject', [3, 'Web', 95, undefined], '/projects/3', 'PUT', { name: 'Web', hourlyRate: 95, tz: expect.any(String) }],
    ['getProjectRates', [3], '/projects/3/rates', 'GET', undefined],
    ['deleteProject', [3], '/projects/3', 'DELETE', undefined],
    ['updateTimeEntry', [5, { endTime: 'e', startTime: 's' }], '/time-entries/5', 'PATCH', { endTime: 'e', startTime: 's' }],
    ['deleteTimeEntry', [5], '/time-entries/5', 'DELETE', undefined],
    ['createTimeEntry', [7, 's', 'Konzept', 'e'], '/time-entries', 'POST', { projectId: 7, startTime: 's', description: 'Konzept', endTime: 'e' }],
    ['createTimeEntry', [7, 's', 'Konzept', 'e', 'Fix', false], '/time-entries', 'POST', { projectId: 7, startTime: 's', description: 'Konzept', endTime: 'e', task: 'Fix', billable: false }],
    ['createTimeEntry', [7, 's', 'Konzept', 'e', 'Fix', true], '/time-entries', 'POST', { projectId: 7, startTime: 's', description: 'Konzept', endTime: 'e', task: 'Fix', billable: true }],
    ['updateTimeEntry', [3, { endTime: 'e', billable: false }], '/time-entries/3', 'PATCH', { endTime: 'e', billable: false }],
    ['resumeTimeEntry', [5], '/time-entries/5/resume', 'POST', undefined],
    ['setReportStatus', [1, 8, 2026, 'sent'], '/reports/customer/1/status', 'PUT', { month: 8, year: 2026, status: 'sent' }],
    ['getSettings', [], '/settings', 'GET', undefined],
    ['updateSettings', [{}], '/settings', 'PUT', {}],
    ['putLogo', [{ contentType: 'image/png', data: 'AQID' }], '/settings/logo', 'PUT', { contentType: 'image/png', data: 'AQID' }],
    ['deleteLogo', [], '/settings/logo', 'DELETE', undefined],
  ])('%s calls %s', async (name, args, path, method, body) => {
    const fetch = mockFetch(200, { id: 1 })
    await api[name](...args)

    const [url, options] = fetch.mock.calls[0]
    expect(url.endsWith(path)).toBe(true)
    expect(options.method).toBe(method)
    expect(options.body && JSON.parse(options.body)).toEqual(body)
  })

  test('getLogo loads the image as a Blob with the login cookie', async () => {
    const blob = new Blob(['png'], { type: 'image/png' })
    const fetch = vi.fn().mockResolvedValue({ ok: true, status: 200, blob: async () => blob })
    vi.stubGlobal('fetch', fetch)

    expect(await api.getLogo()).toBe(blob)
    expect(fetch.mock.calls[0][0].endsWith('/settings/logo')).toBe(true)
    expect(fetch.mock.calls[0][1]).toEqual(expect.objectContaining({ method: 'GET', credentials: 'include' }))
  })

  test('getLogo throws an ApiError with the status 404 when there is no logo', async () => {
    mockFetch(404, { error: 'No logo stored' })

    await expect(api.getLogo()).rejects.toMatchObject({ status: 404, message: 'No logo stored' })
  })

  test('loads the PDF in the given language and saves it under the backend\'s file name', async () => {
    const blob = new Blob(['%PDF-'])
    const fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ 'Content-Disposition': `attachment; filename="abrechnung-?ód?-2026-9.pdf"; filename*=UTF-8''abrechnung-%C5%81%C3%B3d%C5%BA-2026-9.pdf` }),
      blob: () => Promise.resolve(blob),
    })
    vi.stubGlobal('fetch', fetch)
    URL.createObjectURL = vi.fn(() => 'blob:pdf')
    URL.revokeObjectURL = vi.fn()
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const append = vi.spyOn(document.body, 'appendChild')

    await api.downloadPDF(1, 9, 2026, 'en')

    expect(fetch.mock.calls[0][0]).toMatch(/\/reports\/customer\/1\/pdf\?month=9&year=2026&lang=en&tz=Europe%2FBerlin$/)
    expect(URL.createObjectURL).toHaveBeenCalledWith(blob)
    expect(append.mock.calls[0][0].download).toBe('abrechnung-Łódź-2026-9.pdf')
    expect(click).toHaveBeenCalled()
  })

  test('sends the task with a new entry, asks for the tasks of a project and for grouped reports', async () => {
    const fetch = mockFetch(200, {})

    await api.createTimeEntry(7, '2026-11-24T09:00:00Z', 'Anruf', undefined, 'Fix login')
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toMatchObject({ projectId: 7, description: 'Anruf', task: 'Fix login' })

    await api.getTasks(7)
    expect(fetch.mock.calls[1][0]).toMatch(/\/time-entries\/tasks\/7$/)

    await api.getMonthlyReport(1, 9, 2026, false, true)
    expect(fetch.mock.calls[2][0]).toMatch(/\/reports\/customer\/1\?month=9&year=2026&tz=Europe%2FBerlin&group=task$/)

    await api.getMonthlyReport(1, 9, 2026, true)
    expect(fetch.mock.calls[3][0]).toMatch(/&amounts=1$/)
  })

  test('sets the task of several entries with one PATCH', async () => {
    const fetch = mockFetch(200, { updated: 2 })

    await expect(api.setTask([5, 6], 'Fix login')).resolves.toEqual({ updated: 2 })

    expect(fetch.mock.calls[0][0]).toMatch(/\/time-entries\/task$/)
    expect(fetch.mock.calls[0][1]).toMatchObject({ method: 'PATCH' })
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ ids: [5, 6], task: 'Fix login' })
  })

  test('downloads a grouped report with group=task, and a detailed one without', async () => {
    const response = { ok: true, status: 200, headers: new Headers(), blob: () => Promise.resolve(new Blob(['x'])) }
    const fetch = vi.fn().mockResolvedValue(response)
    vi.stubGlobal('fetch', fetch)
    URL.createObjectURL = vi.fn(() => 'blob:x')
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    await api.downloadPDF(1, 9, 2026, 'en', false, true)
    await api.downloadCSV(1, 9, 2026, 'en', true, true)
    await api.downloadCSV(1, 9, 2026, 'en', false, false)

    expect(fetch.mock.calls[0][0]).toMatch(/\/pdf\?.*&group=task$/)
    expect(fetch.mock.calls[1][0]).toMatch(/\/csv\?.*&amounts=1&group=task$/)
    expect(fetch.mock.calls[2][0]).not.toContain('group')
  })

  test('throws an ApiError instead of downloading when the PDF fails', async () => {
    mockFetch(404, { error: 'No time entries found for the specified month' })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    const error = await api.downloadPDF(1, 9, 2026, 'en').catch((err) => err)

    expect(error).toBeInstanceOf(ApiError)
    expect(error.status).toBe(404)
    expect(click).not.toHaveBeenCalled()
  })

  test.each([
    [`attachment; filename="a-?.pdf"; filename*=UTF-8''a-%C5%81.pdf`, 'a-Ł.pdf'],
    ['attachment; filename="Caf\u00e9 \\"Post\\".pdf"', 'Caf\u00e9 "Post".pdf'],
    [null, 'report.pdf'],
    // The backend sends no quotes around a name of letters, digits and dashes (the content-disposition library leaves them out)
    ['attachment; filename=abrechnung-Muster-2026-3.pdf', 'abrechnung-Muster-2026-3.pdf'],
    ['attachment; filename=invoice-2026-0001.pdf', 'invoice-2026-0001.pdf'],
    ['inline; filename=invoice-RE_2026_03.pdf; other=x', 'invoice-RE_2026_03.pdf'],
    ['attachment; FILENAME=invoice-7.pdf', 'invoice-7.pdf'],
    ['attachment; filename=', 'report.pdf'],
    ['inline', 'report.pdf'],
  ])('reads the file name from %p', (header, name) => {
    expect(fileNameFrom(header, 'report.pdf')).toBe(name)
  })

  test('uses the given fallback when the header has no file name', () => {
    expect(fileNameFrom('attachment', 'report.csv')).toBe('report.csv')
  })

  test('loads the CSV in the given language and the browser\'s time zone and saves it under the backend\'s file name', async () => {
    const blob = new Blob(['﻿Date,Start'])
    const fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ 'Content-Disposition': `attachment; filename="time-report-?ód?-2026-9.csv"; filename*=UTF-8''time-report-%C5%81%C3%B3d%C5%BA-2026-9.csv` }),
      blob: () => Promise.resolve(blob),
    })
    vi.stubGlobal('fetch', fetch)
    URL.createObjectURL = vi.fn(() => 'blob:csv')
    URL.revokeObjectURL = vi.fn()
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const append = vi.spyOn(document.body, 'appendChild')

    await api.downloadCSV(1, 9, 2026, 'en')

    expect(fetch.mock.calls[0][0]).toMatch(/\/reports\/customer\/1\/csv\?month=9&year=2026&lang=en&tz=Europe%2FBerlin$/)
    expect(URL.createObjectURL).toHaveBeenCalledWith(blob)
    expect(append.mock.calls[0][0].download).toBe('time-report-Łódź-2026-9.csv')
    expect(click).toHaveBeenCalled()
  })

  test('saves the CSV as report.csv when the backend sends no file name', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, headers: new Headers(), blob: async () => new Blob() }))
    URL.createObjectURL = vi.fn(() => 'blob:csv')
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const append = vi.spyOn(document.body, 'appendChild')

    await api.downloadCSV(1, 9, 2026, 'de')

    expect(append.mock.calls[0][0].download).toBe('report.csv')
  })

  test('loads the CSV of all customers for a month with the language and the time zone', async () => {
    const fetch = vi.fn().mockResolvedValue({ ok: true, status: 200, headers: new Headers(), blob: async () => new Blob() })
    vi.stubGlobal('fetch', fetch)
    URL.createObjectURL = vi.fn(() => 'blob:csv')
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    await api.downloadAllCSV(9, 2026, 'en')

    expect(fetch.mock.calls[0][0]).toMatch(/\/reports\/csv\?month=9&year=2026&lang=en&tz=Europe%2FBerlin$/)
  })

  test('loads the CSV of a free period with the dates, the language and the time zone, and of one project when given', async () => {
    const fetch = vi.fn().mockResolvedValue({ ok: true, status: 200, headers: new Headers(), blob: async () => new Blob() })
    vi.stubGlobal('fetch', fetch)
    URL.createObjectURL = vi.fn(() => 'blob:csv')
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    await api.downloadPeriodCSV(1, '2026-09-21', '2026-10-02', 'en')
    await api.downloadPeriodCSV(1, '2026-09-21', '2026-10-02', 'de', 7)

    expect(fetch.mock.calls[0][0]).toMatch(/\/reports\/customer\/1\/csv\?from=2026-09-21&to=2026-10-02&lang=en&tz=Europe%2FBerlin$/)
    expect(fetch.mock.calls[1][0]).toMatch(/csv\?from=2026-09-21&to=2026-10-02&lang=de&tz=Europe%2FBerlin&projectId=7$/)
  })

  test('throws an ApiError instead of downloading when the CSV fails', async () => {
    mockFetch(404, { error: 'No time entries found for the specified month' })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    const error = await api.downloadCSV(1, 9, 2026, 'en').catch((err) => err)

    expect(error).toBeInstanceOf(ApiError)
    expect(error.status).toBe(404)
    expect(click).not.toHaveBeenCalled()
  })

  test('builds the URL of the PDF preview', () => {
    expect(api.pdfPreviewUrl(1, 9, 2026, 'de')).toMatch(/\/reports\/customer\/1\/pdf\?month=9&year=2026&lang=de&tz=Europe%2FBerlin&inline=1$/)
  })

  test('asks for a monthly report in the browser\'s time zone', async () => {
    const fetch = mockFetch(200, {})
    await api.getMonthlyReport(1, 9, 2026)

    expect(fetch.mock.calls[0][0]).toMatch(/\/reports\/customer\/1\?month=9&year=2026&tz=Europe%2FBerlin$/)
  })

  test('asks for the amounts of a monthly report only when told to', async () => {
    const fetch = mockFetch(200, {})
    await api.getMonthlyReport(1, 9, 2026, true)
    await api.getMonthlyReport(1, 9, 2026, false)

    expect(fetch.mock.calls[0][0]).toMatch(/\/reports\/customer\/1\?month=9&year=2026&tz=Europe%2FBerlin&amounts=1$/)
    expect(fetch.mock.calls[1][0]).toMatch(/\/reports\/customer\/1\?month=9&year=2026&tz=Europe%2FBerlin$/)
  })

  test.each(['PDF', 'CSV'])('asks for the amounts of the %s download only when told to', async (format) => {
    const fetch = vi.fn().mockResolvedValue({ ok: true, status: 200, headers: new Headers(), blob: () => Promise.resolve(new Blob(['x'])) })
    vi.stubGlobal('fetch', fetch)
    URL.createObjectURL = vi.fn(() => 'blob:x')
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    await api[`download${format}`](1, 9, 2026, 'en', true)
    await api[`download${format}`](1, 9, 2026, 'en', false)
    await api[`download${format}`](1, 9, 2026, 'en')

    const path = `/reports/customer/1/${format.toLowerCase()}?month=9&year=2026&lang=en&tz=Europe%2FBerlin`
    expect(fetch.mock.calls[0][0].endsWith(`${path}&amounts=1`)).toBe(true)
    expect(fetch.mock.calls[1][0].endsWith(path)).toBe(true)
    expect(fetch.mock.calls[2][0].endsWith(path)).toBe(true)
  })

  test('searches the entries with the filters, the page and the browser\'s time zone', async () => {
    const fetch = mockFetch(200, { entries: [], total: 0, hours: 0 })
    await api.searchTimeEntries(
      { q: 'a&b 100%', customerId: '2', projectId: '5', from: '2026-09-01', to: '2026-09-30', sort: 'oldest' },
      { limit: 50, offset: 100 }
    )

    expect(fetch.mock.calls[0][0]).toMatch(
      /\/time-entries\/search\?q=a%26b%20100%25&customerId=2&projectId=5&from=2026-09-01&to=2026-09-30&sort=oldest&limit=50&offset=100&tz=Europe%2FBerlin$/
    )
  })

  test('leaves empty filters out of the search, but keeps an offset of 0', async () => {
    const fetch = mockFetch(200, {})
    await api.searchTimeEntries({ q: '', customerId: undefined, projectId: null, sort: 'newest' }, { limit: 50, offset: 0 })

    expect(fetch.mock.calls[0][0]).toMatch(/\/time-entries\/search\?sort=newest&limit=50&offset=0&tz=Europe%2FBerlin$/)
  })

  test('asks for the list of reports with the filters, the page and the browser\'s time zone', async () => {
    const fetch = mockFetch(200, { reports: [], total: 0, months: [] })
    await api.getReportOverview({ customerId: 2, month: '2026-09' }, { limit: 50, offset: 100 })

    expect(fetch.mock.calls[0][0]).toMatch(/\/reports\/overview\?customerId=2&month=2026-09&limit=50&offset=100&tz=Europe%2FBerlin$/)
  })

  test('leaves the filters of the list of reports out when they are empty, but keeps an offset of 0', async () => {
    const fetch = mockFetch(200, {})
    await api.getReportOverview({ customerId: null, month: '' }, { limit: 50, offset: 0 })

    expect(fetch.mock.calls[0][0]).toMatch(/\/reports\/overview\?limit=50&offset=0&tz=Europe%2FBerlin$/)
  })

  test.each([
    ['archiveCustomer', '/customers/3/archive'],
    ['unarchiveCustomer', '/customers/3/unarchive'],
    ['archiveProject', '/projects/3/archive'],
    ['unarchiveProject', '/projects/3/unarchive'],
  ])('%s posts to %s', async (name, path) => {
    const fetch = mockFetch(200, { id: 3 })
    await api[name](3)

    expect(fetch.mock.calls[0][0].endsWith(path)).toBe(true)
    expect(fetch.mock.calls[0][1].method).toBe('POST')
  })

  test('asks for the dashboard of a range and month', async () => {
    const fetch = mockFetch(200, {})
    await api.getDashboard('2026-08-31T22:00:00.000Z', '2026-09-30T22:00:00.000Z', 9, 2026)

    expect(fetch.mock.calls[0][0]).toMatch(
      /\/dashboard\?from=2026-08-31T22%3A00%3A00\.000Z&to=2026-09-30T22%3A00%3A00\.000Z&month=9&year=2026&tz=Europe%2FBerlin$/
    )
  })

  test('throws an ApiError with status and backend message on error responses', async () => {
    mockFetch(400, { error: 'projectId and startTime are required' })
    const error = await api.createTimeEntry().catch((err) => err)

    expect(error).toBeInstanceOf(ApiError)
    expect(error.status).toBe(400)
    expect(error.message).toBe('projectId and startTime are required')
  })

  test('falls back to the status text when the error response has no JSON body', async () => {
    mockFetch(502)
    const error = await api.getCustomers().catch((err) => err)

    expect(error.status).toBe(502)
    expect(error.message).toBe('Status text')
  })

  test('throws an ApiError with status 0 when the server is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    const error = await api.getCustomers().catch((err) => err)

    expect(error).toBeInstanceOf(ApiError)
    expect(error.status).toBe(0)
  })
})

describe('invoices', () => {
  const request = { customerId: 3, from: '2026-02-01', to: '2026-02-28', invoiceDate: '2026-03-05', lang: 'de' }

  test.each([['previewInvoice', '/invoices/preview'], ['createInvoice', '/invoices']])('%s posts the request with the browser time zone', async (name, path) => {
    const fetch = mockFetch(200, { number: '2026-0001' })

    await api[name](request)

    const [url, options] = fetch.mock.calls[0]
    expect(url.endsWith(path)).toBe(true)
    expect(options.method).toBe('POST')
    expect(options.headers).toEqual({ 'Content-Type': 'application/json' })
    expect(JSON.parse(options.body)).toEqual({ ...request, tz: 'Europe/Berlin' })
  })

  test('the time zone does not change what the caller passed', async () => {
    mockFetch(200, {})
    const copy = { ...request }

    await api.previewInvoice(request)

    expect(request).toEqual(copy)
  })

  test('getInvoices asks for the list', async () => {
    const fetch = mockFetch(200, [{ id: 1 }])

    await expect(api.getInvoices()).resolves.toEqual([{ id: 1 }])

    expect(fetch.mock.calls[0][0]).toMatch(/\/invoices$/)
    expect(fetch.mock.calls[0][1]).toEqual({ credentials: 'include', method: 'GET' })
  })

  test('deleteInvoice sends DELETE for the id and takes the empty 204 answer', async () => {
    const fetch = mockFetch(204)

    await expect(api.deleteInvoice(7)).resolves.toBeNull()

    expect(fetch.mock.calls[0][0]).toMatch(/\/invoices\/7$/)
    expect(fetch.mock.calls[0][1].method).toBe('DELETE')
  })

  test.each([[422, 'Details for the invoice are missing'], [409, 'The invoice number 2026-0001 is already used'], [404, 'Customer not found']])('a %i answer throws an ApiError with its status and message', async (status, message) => {
    mockFetch(status, { error: message })

    const error = await api.createInvoice(request).catch((err) => err)

    expect(error).toBeInstanceOf(ApiError)
    expect(error.status).toBe(status)
    expect(error.message).toBe(message)
  })

  test('the PDF url is the stored file, shown inline', () => {
    expect(api.invoicePdfUrl(7)).toMatch(/\/invoices\/7\/pdf\?inline=1$/)
  })

  test('downloadInvoicePdf saves the file under the name the backend gives', async () => {
    const blob = new Blob(['pdf'])
    const fetch = vi.fn().mockResolvedValue({ ok: true, status: 200, headers: { get: () => 'attachment; filename=invoice-2026-0001.pdf' }, blob: () => Promise.resolve(blob) })
    vi.stubGlobal('fetch', fetch)
    URL.createObjectURL = vi.fn(() => 'blob:pdf')
    URL.revokeObjectURL = vi.fn()
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const append = vi.spyOn(document.body, 'appendChild')

    await api.downloadInvoicePdf(7)

    expect(fetch.mock.calls[0][0]).toMatch(/\/invoices\/7\/pdf$/)
    expect(URL.createObjectURL).toHaveBeenCalledWith(blob)
    expect(append.mock.calls[0][0].download).toBe('invoice-2026-0001.pdf')
    expect(click).toHaveBeenCalled()
  })

  test('a failed download throws the ApiError and saves nothing', async () => {
    mockFetch(404, { error: 'Invoice not found' })

    const error = await api.downloadInvoicePdf(99).catch((err) => err)

    expect(error.status).toBe(404)
  })
})

describe('login', () => {
  test.each([
    ['getCustomers', []],
    ['createCustomer', ['Kunde', 'a@b.de']],
    ['deleteProject', [3]],
    ['getDashboard', ['f', 't', 9, 2026]],
    ['getSettings', []],
    ['putLogo', [{ contentType: 'image/png', data: 'AQID' }]],
    ['deleteLogo', []],
    ['downloadPDF', [1, 9, 2026, 'de']],
    ['downloadCSV', [1, 9, 2026, 'de']],
    ['downloadAllCSV', [9, 2026, 'de']],
    ['downloadPeriodCSV', [1, '2026-09-01', '2026-09-30', 'de']],
    ['previewInvoice', [{ customerId: 1 }]],
    ['createInvoice', [{ customerId: 1 }]],
    ['getInvoices', []],
    ['deleteInvoice', [3]],
    ['downloadInvoicePdf', [3]],
  ])('%s sends the login cookie', async (name, args) => {
    const fetch = mockFetch(200, {})
    if (name.startsWith('download')) {
      fetch.mockResolvedValue({ ok: true, status: 200, blob: async () => new Blob(), headers: { get: () => null } })
      vi.stubGlobal('URL', { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} })
    }
    await api[name](...args)

    expect(fetch.mock.calls[0][1].credentials).toBe('include')
  })

  test('sends email and password as JSON', async () => {
    const fetch = mockFetch(200, { email: 'me@example.com' })

    await expect(api.login('me@example.com', 'Secret-1!')).resolves.toEqual({ email: 'me@example.com' })

    const [url, options] = fetch.mock.calls[0]
    expect(url).toMatch(/\/auth\/login$/)
    expect(options.method).toBe('POST')
    expect(JSON.parse(options.body)).toEqual({ email: 'me@example.com', password: 'Secret-1!' })
  })

  test('logs out with a POST', async () => {
    const fetch = mockFetch(204)
    await api.logout()

    expect(fetch.mock.calls[0][0]).toMatch(/\/auth\/logout$/)
    expect(fetch.mock.calls[0][1].method).toBe('POST')
  })

  test('asks who is logged in', async () => {
    const fetch = mockFetch(200, { email: 'me@example.com' })

    await expect(api.getSession()).resolves.toEqual({ email: 'me@example.com' })
    expect(fetch.mock.calls[0][0]).toMatch(/\/auth\/me$/)
  })

  test('answers null when nobody is logged in, without ending a session', async () => {
    mockFetch(401, { error: 'Not logged in' })
    const ended = vi.fn()
    onSessionEnded(ended)

    await expect(api.getSession()).resolves.toBeNull()
    expect(ended).not.toHaveBeenCalled()
  })

  test.each([[0], [500]])('still throws when asking who is logged in fails with status %i', async (status) => {
    if (status === 0) vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('network')))
    else mockFetch(status, { error: 'Failed' })

    const error = await api.getSession().catch((err) => err)

    expect(error).toBeInstanceOf(ApiError)
    expect(error.status).toBe(status)
  })

  test('a wrong password throws the 401 without ending a session', async () => {
    mockFetch(401, { error: 'Wrong email or password' })
    const ended = vi.fn()
    onSessionEnded(ended)

    const error = await api.login('me@example.com', 'wrong').catch((err) => err)

    expect(error.status).toBe(401)
    expect(ended).not.toHaveBeenCalled()
  })

  test('a logout answered with 401 counts as logged out', async () => {
    mockFetch(401, { error: 'Not logged in' })

    await expect(api.logout()).resolves.toBeNull()
  })

  test.each([[0], [500]])('a logout that fails with status %i throws', async (status) => {
    if (status === 0) vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('network')))
    else mockFetch(status, { error: 'Failed' })

    const error = await api.logout().catch((err) => err)

    expect(error).toBeInstanceOf(ApiError)
    expect(error.status).toBe(status)
  })

  test('a failed logout does not end the session either', async () => {
    mockFetch(401, { error: 'Not logged in' })
    const ended = vi.fn()
    onSessionEnded(ended)

    await api.logout().catch(() => {})

    expect(ended).not.toHaveBeenCalled()
  })

  test.each([
    ['getCustomers', []],
    ['createCustomer', ['Kunde']],
    ['getDashboard', ['f', 't', 9, 2026]],
    ['downloadPDF', [1, 9, 2026, 'de']],
    ['downloadCSV', [1, 9, 2026, 'de']],
    ['previewInvoice', [{ customerId: 1 }]],
    ['createInvoice', [{ customerId: 1 }]],
    ['getInvoices', []],
    ['downloadInvoicePdf', [3]],
  ])('a 401 from %s says the session has ended and still throws', async (name, args) => {
    mockFetch(401, { error: 'Not logged in' })
    const ended = vi.fn()
    onSessionEnded(ended)

    const error = await api[name](...args).catch((err) => err)

    expect(ended).toHaveBeenCalledTimes(1)
    expect(error).toBeInstanceOf(ApiError)
    expect(error.status).toBe(401)
  })

  test.each([403, 404, 500])('a %i does not end the session', async (status) => {
    mockFetch(status, { error: 'Failed' })
    const ended = vi.fn()
    onSessionEnded(ended)

    await api.getCustomers().catch(() => {})

    expect(ended).not.toHaveBeenCalled()
  })

  test('a 401 with no JSON body still ends the session', async () => {
    mockFetch(401)
    const ended = vi.fn()
    onSessionEnded(ended)

    const error = await api.getCustomers().catch((err) => err)

    expect(ended).toHaveBeenCalledTimes(1)
    expect(error.status).toBe(401)
  })

  test('an unreachable server does not end the session', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('network')))
    const ended = vi.fn()
    onSessionEnded(ended)

    await api.getCustomers().catch(() => {})

    expect(ended).not.toHaveBeenCalled()
  })

  test('a handler that was replaced is not called any more', async () => {
    mockFetch(401, {})
    const first = vi.fn()
    const second = vi.fn()
    onSessionEnded(first)
    onSessionEnded(second)

    await api.getCustomers().catch(() => {})

    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledTimes(1)
  })

  test('the login keeps the cookie setting and the JSON header', async () => {
    const fetch = mockFetch(200, { email: 'me@example.com' })
    await api.login('me@example.com', 'x')

    expect(fetch.mock.calls[0][1].credentials).toBe('include')
    expect(fetch.mock.calls[0][1].headers).toEqual({ 'Content-Type': 'application/json' })
  })

  test('the logout and the session check send the cookie too', async () => {
    const fetch = mockFetch(200, {})
    await api.logout()
    await api.getSession()

    expect(fetch.mock.calls.map(([, options]) => options.credentials)).toEqual(['include', 'include'])
  })
})
