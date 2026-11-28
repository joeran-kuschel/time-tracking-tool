import { describe, expect, test, vi } from 'vitest'
import { render, screen } from '../support/render'
import userEvent from '@testing-library/user-event'
import { axe } from '../support/axe'
import EntryForm from '@/components/EntryForm'
import { fromInputs } from '@/entryTime'

const projects = [{ id: 7, name: 'Website' }, { id: 8, name: 'Shop' }]

function renderForm(props) {
  return render(<EntryForm projects={projects} projectId={7} legend="Zeit nachtragen" submitLabel="Speichern"
    onSubmit={vi.fn().mockResolvedValue({ id: 1 })} onCancel={vi.fn()} {...props} />)
}

async function fill(date, start, end) {
  const field = (label) => screen.getByLabelText(label)
  await userEvent.clear(field('Datum'))
  await userEvent.type(field('Datum'), date)
  await userEvent.type(field('Start'), start)
  await userEvent.type(field('Ende'), end)
}

describe('EntryForm', () => {
  test('sends the task, and offers the earlier tasks', async () => {
    const onSubmit = vi.fn().mockResolvedValue({ id: 1 })
    const { container } = renderForm({ onSubmit, taskSuggestions: ['Fix login'] })

    expect([...container.querySelectorAll('datalist option')].map((option) => option.value)).toEqual(['Fix login'])
    await fill('2026-09-21', '08:00', '09:30')
    await userEvent.type(screen.getByLabelText('Aufgabe (optional)'), 'Fix login')
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))

    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ task: 'Fix login' }))
  })

  test('opens an entry with its task, and clears it when it is emptied', async () => {
    const onSubmit = vi.fn().mockResolvedValue({ id: 1 })
    const entry = { id: 1, project_id: 7, start_time: '2026-09-21T08:00:00Z', end_time: '2026-09-21T09:30:00Z', task: 'Fix login', description: null }
    renderForm({ entry, onSubmit })

    expect(screen.getByLabelText('Aufgabe (optional)')).toHaveValue('Fix login')
    await userEvent.clear(screen.getByLabelText('Aufgabe (optional)'))
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))

    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ task: '' }))
  })

  test('takes at most 100 characters of a task', () => {
    renderForm()

    expect(screen.getByLabelText('Aufgabe (optional)')).toHaveAttribute('maxlength', '100')
  })

  test('has no field without suggestions turning into a list', () => {
    const { container } = renderForm()

    expect(container.querySelector('datalist')).toBeNull()
    expect(screen.getByLabelText('Aufgabe (optional)')).not.toHaveAttribute('list')
  })

  test('adds an entry for the selected project with local times', async () => {
    const onSubmit = vi.fn().mockResolvedValue({ id: 1 })
    renderForm({ onSubmit })

    expect(screen.getByLabelText('Projekt')).toHaveValue('7')
    await fill('2026-09-21', '08:00', '09:30')
    await userEvent.type(screen.getByLabelText('Beschreibung (optional)'), 'Konzept')
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))

    expect(onSubmit).toHaveBeenCalledWith({
      projectId: 7,
      task: '',
      startTime: fromInputs('2026-09-21', '08:00'),
      endTime: fromInputs('2026-09-21', '09:30'),
      description: 'Konzept',
      billable: true,
    })
  })

  test('refuses an end that is not after the start and points to the end field', async () => {
    const onSubmit = vi.fn()
    renderForm({ onSubmit })

    await fill('2026-09-21', '10:00', '09:00')
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))

    expect(onSubmit).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Ende')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByLabelText('Ende')).toHaveAccessibleDescription('Das Ende muss nach dem Start liegen.')
  })

  test('edits an entry, including moving it to another project', async () => {
    const onSubmit = vi.fn().mockResolvedValue({ id: 1 })
    const entry = { id: 1, project_id: 7, start_time: fromInputs('2026-09-21', '08:00'), end_time: fromInputs('2026-09-21', '09:00'), description: 'Alt' }
    renderForm({ entry, onSubmit })

    expect(screen.getByLabelText('Start')).toHaveValue('08:00')
    expect(screen.getByLabelText('Beschreibung (optional)')).toHaveValue('Alt')
    await userEvent.selectOptions(screen.getByLabelText('Projekt'), '8')
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))

    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ projectId: 8, endTime: fromInputs('2026-09-21', '09:00') }))
  })

  test('keeps the day offset of an entry that ran past midnight', async () => {
    const onSubmit = vi.fn().mockResolvedValue({ id: 1 })
    const entry = { id: 1, project_id: 7, start_time: fromInputs('2026-09-21', '22:00'), end_time: fromInputs('2026-09-22', '01:00'), description: null }
    renderForm({ entry, onSubmit })

    expect(screen.getByLabelText('Ende (nächster Tag)')).toHaveValue('01:00')
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))

    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
      startTime: fromInputs('2026-09-21', '22:00'),
      endTime: fromInputs('2026-09-22', '01:00'),
    }))
  })

  describe('correcting an entry that ends before it starts', () => {
    const broken = (startDate, start, endDate, end) => ({
      id: 1, project_id: 7, start_time: fromInputs(startDate, start), end_time: fromInputs(endDate, end), description: null,
    })

    async function correct(entry, newEnd) {
      const onSubmit = vi.fn().mockResolvedValue({ id: 1 })
      renderForm({ entry, onSubmit })

      await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))
      expect(onSubmit).not.toHaveBeenCalled()
      expect(screen.getByLabelText('Ende')).toHaveAccessibleDescription('Das Ende muss nach dem Start liegen.')

      await userEvent.clear(screen.getByLabelText('Ende'))
      await userEvent.type(screen.getByLabelText('Ende'), newEnd)
      await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))
      return onSubmit
    }

    test('on the same day', async () => {
      const onSubmit = await correct(broken('2026-10-09', '10:00', '2026-10-09', '09:30'), '11:00')
      const { startTime, endTime } = onSubmit.mock.calls[0][0]

      expect(startTime).toBe(fromInputs('2026-10-09', '10:00'))
      expect(endTime).toBe(fromInputs('2026-10-09', '11:00'))
      expect(new Date(endTime) > new Date(startTime)).toBe(true)
    })

    test('when the stored end is on the day before the start', async () => {
      const onSubmit = await correct(broken('2026-10-09', '10:00', '2026-10-08', '09:30'), '11:30')
      const { startTime, endTime } = onSubmit.mock.calls[0][0]

      expect(endTime).toBe(fromInputs('2026-10-09', '11:30'))
      expect(new Date(endTime) > new Date(startTime)).toBe(true)
    })
  })

  test('keeps the +1 offset of an overnight entry when only the description changes', async () => {
    const onSubmit = vi.fn().mockResolvedValue({ id: 1 })
    const entry = { id: 1, project_id: 7, start_time: fromInputs('2026-10-09', '22:00'), end_time: fromInputs('2026-10-10', '01:00'), description: null }
    renderForm({ entry, onSubmit })

    await userEvent.type(screen.getByLabelText('Beschreibung (optional)'), 'Nachtarbeit')
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))

    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
      startTime: fromInputs('2026-10-09', '22:00'),
      endTime: fromInputs('2026-10-10', '01:00'),
      description: 'Nachtarbeit',
    }))
  })

  test('has no detectable accessibility violations', async () => {
    const { container } = renderForm()
    expect(await axe(container)).toHaveNoViolations()
  })
})

describe('EntryForm: time that is not billed', () => {
  test('has a checkbox Nicht abrechenbar, off for a new entry, and sends billable true', async () => {
    const onSubmit = vi.fn().mockResolvedValue({ id: 1 })
    renderForm({ onSubmit })

    expect(screen.getByRole('checkbox', { name: 'Nicht abrechenbar' })).not.toBeChecked()
    await fill('2026-09-21', '08:00', '09:30')
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))

    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ billable: true }))
  })

  test('sends billable false when it is ticked', async () => {
    const onSubmit = vi.fn().mockResolvedValue({ id: 1 })
    renderForm({ onSubmit })

    await fill('2026-09-21', '08:00', '09:30')
    await userEvent.click(screen.getByRole('checkbox', { name: 'Nicht abrechenbar' }))
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))

    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ billable: false }))
  })

  test('opens an entry with its flag, so an edit can switch it either way', async () => {
    const onSubmit = vi.fn().mockResolvedValue({ id: 1 })
    const entry = { id: 1, project_id: 7, start_time: '2026-09-21T08:00:00Z', end_time: '2026-09-21T09:30:00Z', billable: false, description: null }
    renderForm({ entry, onSubmit })

    const box = screen.getByRole('checkbox', { name: 'Nicht abrechenbar' })
    expect(box).toBeChecked()
    await userEvent.click(box)
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))

    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ billable: true }))
  })

  test('an entry without the flag opens as billable', () => {
    renderForm({ entry: { id: 1, project_id: 7, start_time: '2026-09-21T08:00:00Z', end_time: '2026-09-21T09:30:00Z' } })

    expect(screen.getByRole('checkbox', { name: 'Nicht abrechenbar' })).not.toBeChecked()
  })
})
