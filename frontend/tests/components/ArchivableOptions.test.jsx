import { describe, expect, test } from 'vitest'
import { render, screen, within } from '../support/render'
import ArchivableOptions from '@/components/ArchivableOptions'

const records = [
  { id: 1, name: 'Alt AG', archived_at: '2026-09-01T10:00:00Z' },
  { id: 2, name: 'Muster GmbH', archived_at: null },
  { id: 3, name: 'Neu AG', archived_at: null },
]

function renderSelect(rows) {
  return render(<select aria-label="Kunde"><option value="">Alle</option><ArchivableOptions records={rows} /></select>)
}

describe('ArchivableOptions', () => {
  test('lists the active records, then the archived ones in a group named Archiviert', () => {
    renderSelect(records)

    const select = screen.getByLabelText('Kunde')
    expect([...select.options].map((o) => o.textContent)).toEqual(['Alle', 'Muster GmbH', 'Neu AG', 'Alt AG'])
    const group = within(select).getByRole('group', { name: 'Archiviert' })
    expect(within(group).getAllByRole('option').map((o) => o.textContent)).toEqual(['Alt AG'])
    expect(screen.getByRole('option', { name: 'Alt AG' })).toHaveValue('1')
  })

  test('has no group when nothing is archived', () => {
    renderSelect(records.slice(1))

    expect(screen.queryByRole('group')).not.toBeInTheDocument()
    expect(screen.getAllByRole('option')).toHaveLength(3)
  })

  test('has no options for no records and, with only archived ones, only the group', () => {
    const { unmount } = renderSelect([])
    expect(screen.getAllByRole('option')).toHaveLength(1)
    unmount()

    renderSelect([records[0]])
    expect(screen.getByRole('group', { name: 'Archiviert' })).toBeInTheDocument()
  })

  test('says Archived in English', async () => {
    const { switchLocale } = await import('@/i18n')
    switchLocale('en')
    renderSelect(records)

    expect(screen.getByRole('group', { name: 'Archived' })).toBeInTheDocument()
  })
})
