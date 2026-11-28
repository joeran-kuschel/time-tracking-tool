import { describe, expect, test } from 'vitest'
import { activeOnly, isArchived, projectIsArchived, withCustomerArchive } from '@/archive'

describe('archive helpers', () => {
  test('isArchived is true only for a record with archived_at', () => {
    expect(isArchived({ archived_at: '2026-09-01T10:00:00Z' })).toBe(true)
    expect(isArchived({ archived_at: null })).toBe(false)
    expect(isArchived({})).toBe(false)
    expect(isArchived(null)).toBe(false)
    expect(isArchived(undefined)).toBe(false)
  })

  test('a project is archived itself, through its customer, or through the customer flag of a dashboard row', () => {
    const when = '2026-09-01T10:00:00Z'
    expect(projectIsArchived({ archived_at: null }, { archived_at: null })).toBe(false)
    expect(projectIsArchived({ archived_at: when }, { archived_at: null })).toBe(true)
    expect(projectIsArchived({ archived_at: null }, { archived_at: when })).toBe(true)
    expect(projectIsArchived({ archived_at: null, customer_archived_at: when })).toBe(true)
    expect(projectIsArchived({ archived_at: null, customer_archived_at: null })).toBe(false)
    expect(projectIsArchived({ archived_at: null }, null)).toBe(false)
    expect(projectIsArchived(undefined, undefined)).toBe(false)
  })

  test('activeOnly leaves out the archived records and keeps the order', () => {
    const records = [{ id: 1, archived_at: null }, { id: 2, archived_at: '2026-09-01T10:00:00Z' }, { id: 3 }]

    expect(activeOnly(records).map((r) => r.id)).toEqual([1, 3])
  })

  test('withCustomerArchive marks every project archived while the customer is, and changes nothing otherwise', () => {
    const when = '2026-09-01T10:00:00Z'
    const projects = [{ id: 1, archived_at: null }, { id: 2, archived_at: '2025-01-01T00:00:00Z' }]

    expect(withCustomerArchive(projects, { archived_at: null })).toBe(projects)
    expect(withCustomerArchive(projects, null)).toBe(projects)
    const marked = withCustomerArchive(projects, { archived_at: when })
    expect(marked.map((p) => p.archived_at)).toEqual([when, '2025-01-01T00:00:00Z'])
    expect(projects[0].archived_at).toBeNull()
  })
})
