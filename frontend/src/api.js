const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000/api';

// status is the HTTP status, or 0 when the server can't be reached
export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Called when a request is answered with 401 although the user was logged in: the session has ended
let sessionEndedHandler = () => {}
export const onSessionEnded = (handler) => { sessionEndedHandler = handler }

// Sends a request with the login cookie; answers that aren't ok throw ApiError with the backend's error message.
// endsSession: false for the requests where 401 is an expected answer (login, asking for the session)
async function send(url, options, { endsSession = true } = {}) {
  let response;
  try {
    response = await fetch(url, { credentials: 'include', ...options });
  } catch {
    throw new ApiError(0, 'Server not reachable');
  }

  if (!response.ok) {
    if (response.status === 401 && endsSession) sessionEndedHandler();
    const data = await response.json().catch(() => null);
    throw new ApiError(response.status, data?.error || response.statusText);
  }
  return response;
}

async function request(path, { method = 'GET', body, endsSession } = {}) {
  const options = body === undefined
    ? { method }
    : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };

  const response = await send(`${API_URL}${path}`, options, { endsSession });
  return response.json().catch(() => null);
}

// The file name from a Content-Disposition header, preferring the UTF-8 form (filename*=UTF-8''…);
// fallback when the header has none
export function fileNameFrom(header, fallback) {
  const utf8 = header?.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf8) return decodeURIComponent(utf8[1]);
  const quoted = header?.match(/filename="((?:[^"\\]|\\.)*)"/);
  if (quoted) return quoted[1].replace(/\\(.)/g, '$1');
  // A name of letters, digits and the like has no quotes (filename=invoice-2026-0001.pdf)
  const token = header?.match(/filename=([^\s";]+)/i);
  return token ? token[1] : fallback;
}

// Saves a blob as a file through a temporary link
function saveFile(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

// The browser's time zone (e.g. "Europe/Berlin"): the backend limits months by it, like the dashboard does
const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const timeZone = () => encodeURIComponent(browserTimeZone());

// format: the report's file type in the backend's path, 'pdf' or 'csv'
// amounts: also ask for hourly rates and amounts; the parameter is only sent when true
const amountsParam = (amounts) => (amounts ? '&amounts=1' : '');

// group: sum the hours per day and task (the parameter is only sent when true)
const groupParam = (group) => (group ? '&group=task' : '');

const reportUrl = (format, customerId, month, year, locale, amounts, group) =>
  `${API_URL}/reports/customer/${customerId}/${format}?month=${month}&year=${year}&lang=${locale}&tz=${timeZone()}${amountsParam(amounts)}${groupParam(group)}`;

// Loads the file first, so a failed download throws ApiError instead of leaving the page
async function download(url, fallbackName) {
  const response = await send(url, { method: 'GET' });
  saveFile(await response.blob(), fileNameFrom(response.headers.get('Content-Disposition'), fallbackName));
}

// The budget fields of a project request
const budgetBody = (budget) => (budget ? { budgetHours: budget.hours, budgetAmount: budget.amount } : {})

export const api = {
  // Login. 401 means the credentials are wrong (or, for getSession, that nobody is logged in)
  login: (email, password) =>
    request('/auth/login', { method: 'POST', body: { email, password }, endsSession: false }),

  // A 401 means the session was already gone, which is what logging out wants
  logout: () =>
    request('/auth/logout', { method: 'POST', endsSession: false }).catch((err) => {
      if (err.status === 401) return null;
      throw err;
    }),

  // { email } of the logged-in user, or null when nobody is logged in
  getSession: () =>
    request('/auth/me', { endsSession: false }).catch((err) => {
      if (err.status === 401) return null
      throw err
    }),

  // Customers
  getCustomers: () => request('/customers'),

  // options: the optional fields of a customer, sent as they are. { roundingMinutes, roundingDirection } is the customer's
  // own rounding rule (both null: the global setting, see customerRounding.js); { reportLanguage } is the language of its
  // reports (null: the language of the app, see reportLanguage.js). A field that is left out keeps the stored value (for a
  // new customer: the global rule, the language of the app).
  createCustomer: (name, email, options) =>
    request('/customers', { method: 'POST', body: { name, email, ...options } }),

  updateCustomer: (id, name, email, options) =>
    request(`/customers/${id}`, { method: 'PUT', body: { name, email, ...options } }),

  deleteCustomer: (id) => request(`/customers/${id}`, { method: 'DELETE' }),

  // Archiving hides a customer (or project) from the daily lists and keeps its entries; 409: the running timer belongs to it
  archiveCustomer: (id) => request(`/customers/${id}/archive`, { method: 'POST' }),
  unarchiveCustomer: (id) => request(`/customers/${id}/unarchive`, { method: 'POST' }),

  // Projects
  getProjects: (customerId) => request(`/projects/customer/${customerId}`),

  // budget: { hours, amount } (a number or null each; at most one) or none
  createProject: (customerId, name, hourlyRate, budget) =>
    request('/projects', { method: 'POST', body: { customerId, name, hourlyRate, ...budgetBody(budget) } }),

  // A changed hourlyRate applies from the month validFrom ('YYYY-MM', the current month without one); earlier months keep theirs.
  // The answer is the project, with sentReports ([{ year, month }]) when the change reaches reports that are already sent (tz: where
  // the months of the entries begin)
  // budget: { hours, amount } replaces the budget (null clears it), none keeps it
  updateProject: (id, name, hourlyRate, validFrom, budget) =>
    request(`/projects/${id}`, { method: 'PUT', body: { name, hourlyRate, ...(validFrom && { validFrom }), ...budgetBody(budget), tz: browserTimeZone() } }),

  // How much of the budget of each project of a customer is used, billed: [{ projectId, usedMinutes, usedAmount }]
  getProjectBudgets: (customerId) => request(`/projects/customer/${customerId}/budgets?tz=${timeZone()}`),

  // The rate history of a project, newest first: [{ validFrom: 'YYYY-MM-DD', hourlyRate: '95.00' }]
  getProjectRates: (id) => request(`/projects/${id}/rates`),

  deleteProject: (id) => request(`/projects/${id}`, { method: 'DELETE' }),
  archiveProject: (id) => request(`/projects/${id}/archive`, { method: 'POST' }),
  unarchiveProject: (id) => request(`/projects/${id}/unarchive`, { method: 'POST' }),

  // Time Entries; without endTime, createTimeEntry starts the timer. task: the name that entries of one activity share;
  // billable: false for time that is tracked but not billed (left out: billable)
  createTimeEntry: (projectId, startTime, description, endTime, task, billable) =>
    request('/time-entries', { method: 'POST', body: { projectId, startTime, description, endTime, task, ...(billable !== undefined && { billable }) } }),

  // Sets the task of several finished entries at once ('' removes it) -> { updated }; 404: an entry is gone, 409: one is running
  setTask: (ids, task) => request('/time-entries/task', { method: 'PATCH', body: { ids, task } }),

  // The tasks used in a project, the latest first (suggestions for the Task field)
  getTasks: (projectId) => request(`/time-entries/tasks/${projectId}`),

  // changes: { startTime, endTime, projectId, description, task, billable }
  updateTimeEntry: (id, changes) =>
    request(`/time-entries/${id}`, { method: 'PATCH', body: changes }),

  deleteTimeEntry: (id) => request(`/time-entries/${id}`, { method: 'DELETE' }),

  // Starts a finished entry again: the same entry runs on, so the time since its end counts as work time
  resumeTimeEntry: (id) => request(`/time-entries/${id}/resume`, { method: 'POST' }),

  stopTimeEntry: (id, endTime) =>
    request(`/time-entries/${id}`, { method: 'PATCH', body: { endTime } }),

  getActiveEntry: () => request('/time-entries/active'),

  // All entries of the customer's projects, with project_name
  getCustomerTimeEntries: (customerId) => request(`/time-entries/customer/${customerId}?tz=${timeZone()}`),

  // What the customer's billable unit adds to the billing figures of a month: { unit, adjustments }
  getCustomerBilling: (customerId, { month, year }) =>
    request(`/time-entries/customer/${customerId}/billing?month=${month}&year=${year}&tz=${timeZone()}`),

  // Entries of all customers, one page: filters { q, customerId, projectId, billable ('1' or '0'), from, to, sort } (YYYY-MM-DD in the
  // browser's time zone; empty ones are left out) -> { entries, total, hours, limit, offset }
  searchTimeEntries: (filters, { limit, offset }) => {
    const params = Object.entries({ ...filters, limit, offset })
      .filter(([, value]) => value !== undefined && value !== null && value !== '')
      .map(([name, value]) => `${name}=${encodeURIComponent(value)}`)
    return request(`/time-entries/search?${[...params, `tz=${timeZone()}`].join('&')}`)
  },

  // App-wide settings: an object with one entry per option (none yet)
  getSettings: () => request('/settings'),

  // options: the settings to change; answers with all settings
  updateSettings: (options) => request('/settings', { method: 'PUT', body: options }),
  // Your logo for the PDF report: the image as a Blob (ApiError 404 when there is none), stored as { contentType, data (base64) }
  getLogo: async () => (await send(`${API_URL}/settings/logo`, { method: 'GET' })).blob(),
  putLogo: (logo) => request('/settings/logo', { method: 'PUT', body: logo }),
  deleteLogo: () => request('/settings/logo', { method: 'DELETE' }),

  // Reports
  getMonthlyReport: (customerId, month, year, amounts, group) =>
    request(`/reports/customer/${customerId}?month=${month}&year=${year}&tz=${timeZone()}${amountsParam(amounts)}${groupParam(group)}`),

  // The list of all reports, one page at a time: { reports: [{ customerId, customerName, year, month, minutes, status }],
  // total, months ('2026-09' for each month that has reports, for the month filter) }. filters: customerId and month
  // ('2026-09'), both optional.
  getReportOverview: (filters, { limit, offset }) => {
    const params = Object.entries({ ...filters, limit, offset })
      .filter(([, value]) => value !== undefined && value !== null && value !== '')
      .map(([name, value]) => `${name}=${encodeURIComponent(value)}`)
    return request(`/reports/overview?${[...params, `tz=${timeZone()}`].join('&')}`)
  },

  // status: 'draft', 'ready' or 'sent'
  setReportStatus: (customerId, month, year, status) =>
    request(`/reports/customer/${customerId}/status`, { method: 'PUT', body: { month, year, status } }),

  // The PDF shown in the browser instead of downloaded
  pdfPreviewUrl: (customerId, month, year, locale) => `${reportUrl('pdf', customerId, month, year, locale)}&inline=1`,

  // Invoices (the backend's documentation/backend/invoices.md). invoice: { customerId, from, to, invoiceDate, lang, groupByTask }, the days as
  // 'YYYY-MM-DD'; the browser's time zone is added. previewInvoice answers with the lines, the totals and what is missing and
  // takes no number; createInvoice takes one, makes the PDF and stores both (422: something is missing, 409: the number is
  // used, 404: the customer is gone).
  previewInvoice: (invoice) => request('/invoices/preview', { method: 'POST', body: { ...invoice, tz: browserTimeZone() } }),

  createInvoice: (invoice) => request('/invoices', { method: 'POST', body: { ...invoice, tz: browserTimeZone() } }),

  getInvoices: () => request('/invoices'),

  deleteInvoice: (id) => request(`/invoices/${id}`, { method: 'DELETE' }),

  downloadInvoicePdf: (id) => download(`${API_URL}/invoices/${id}/pdf`, 'invoice.pdf'),

  // The stored PDF shown in the browser instead of downloaded
  invoicePdfUrl: (id) => `${API_URL}/invoices/${id}/pdf?inline=1`,

  // Dashboard: entries starting in [from, to), recent entries, all projects and last month's report statuses
  getDashboard: (from, to, month, year) =>
    request(`/dashboard?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&month=${month}&year=${year}&tz=${timeZone()}`),

  downloadPDF: (customerId, month, year, locale, amounts, group) =>
    download(reportUrl('pdf', customerId, month, year, locale, amounts, group), 'report.pdf'),

  // The same entries as a CSV file; its separators follow the language
  downloadCSV: (customerId, month, year, locale, amounts, group) =>
    download(reportUrl('csv', customerId, month, year, locale, amounts, group), 'report.csv'),

  // The entries of all customers of a month as one CSV file, in the language of the app
  downloadAllCSV: (month, year, locale) =>
    download(`${API_URL}/reports/csv?month=${month}&year=${year}&lang=${locale}&tz=${timeZone()}`, 'report.csv'),

  // The CSV of a free period (from and to as YYYY-MM-DD, to included, in the browser's time zone), optionally of one project
  downloadPeriodCSV: (customerId, from, to, locale, projectId) =>
    download(`${API_URL}/reports/customer/${customerId}/csv?from=${from}&to=${to}&lang=${locale}&tz=${timeZone()}${projectId ? `&projectId=${projectId}` : ''}`, 'report.csv'),
};
