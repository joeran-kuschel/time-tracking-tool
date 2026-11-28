import { afterEach, describe, expect, test, vi } from 'vitest'
import { render, screen, within } from '../../support/render'
import { axe } from '../../support/axe'
import InvoicePreview from '@/components/invoices/InvoicePreview'

const preview = {
  customer: { id: 1, name: 'Muster GmbH' }, from: '2026-10-01', to: '2026-11-30', invoiceDate: '2026-12-01', language: 'de', number: '2026-0007',
  lines: [
    { projectId: 2, name: 'Beratung', minutes: 60, hours: '1.00', hourlyRate: '50.00', amount: '50.00' },
    { projectId: 1, name: 'Website', minutes: 120, hours: '2.00', hourlyRate: '80.00', amount: '160.00' },
    { projectId: 1, name: 'Website', minutes: 120, hours: '2.00', hourlyRate: '95.00', amount: '190.00' },
  ],
  currency: 'EUR', vatMode: 'regular', vatRate: 19, net: '400.00', vat: '76.00', gross: '476.00', missing: [],
}
const props = { preview, customer: { id: 1 }, overlapping: [], confirming: false, creating: false, createError: null, onAskCreate() {}, onCancel() {}, onCreate() {} }

afterEach(() => vi.restoreAllMocks())

describe('InvoicePreview with a rate change inside the period', () => {
  test('shows two lines for one project, each with its own rate and amount', () => {
    render(<InvoicePreview {...props} />)

    const rows = within(screen.getByRole('table', { name: 'Rechnung für Muster GmbH' })).getAllByRole('row')
      .map((row) => [...row.querySelectorAll('th, td')].map((c) => c.textContent.replace(/\s/g, ' ')))
    expect(rows.slice(0, 4)).toEqual([
      ['Projekt', 'Stunden', 'Satz', 'Betrag'],
      ['Beratung', '1:00 h', '50,00 €/h', '50,00 €'],
      ['Website', '2:00 h', '80,00 €/h', '160,00 €'],
      ['Website', '2:00 h', '95,00 €/h', '190,00 €'],
    ])
  })

  test('gives no warning about duplicate keys for the two lines of the project', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})

    render(<InvoicePreview {...props} />)

    expect(error.mock.calls.filter(([message]) => String(message).includes('same key'))).toEqual([])
  })

  test('has no accessibility violations', async () => {
    const { container } = render(<InvoicePreview {...props} />)

    expect(await axe(container)).toHaveNoViolations()
  })
})
