import { describe, expect, test, vi } from 'vitest'
import { render, screen } from '../support/render'
import userEvent from '@testing-library/user-event'
import { axe } from '../support/axe'
import ExportForm from '@/components/ExportForm'

const now = new Date(2026, 8, 21, 10, 0)

function renderForm(props) {
  return render(<ExportForm scope="Website" now={now} onSubmit={vi.fn().mockResolvedValue(true)} onCancel={vi.fn()} {...props} />)
}

const setDate = async (label, value) => {
  const field = screen.getByLabelText(label)
  await userEvent.clear(field)
  await userEvent.type(field, value)
}

describe('ExportForm', () => {
  test('has two labelled date fields, from the first of the month until today, and names what is exported', () => {
    renderForm()

    expect(screen.getByLabelText('Von')).toHaveValue('2026-09-01')
    expect(screen.getByLabelText('Bis (einschließlich)')).toHaveValue('2026-09-21')
    expect(screen.getByText('Einträge für Website, die an diesen Tagen beginnen.')).toBeInTheDocument()
  })

  test('sends the chosen days', async () => {
    const onSubmit = vi.fn().mockResolvedValue(true)
    renderForm({ onSubmit })

    await setDate('Von', '2026-08-15')
    await setDate('Bis (einschließlich)', '2026-09-03')
    await userEvent.click(screen.getByRole('button', { name: 'CSV herunterladen' }))

    expect(onSubmit).toHaveBeenCalledWith({ from: '2026-08-15', to: '2026-09-03' })
  })

  test('accepts a single day', async () => {
    const onSubmit = vi.fn().mockResolvedValue(true)
    renderForm({ onSubmit })

    await setDate('Bis (einschließlich)', '2026-09-01')
    await userEvent.click(screen.getByRole('button', { name: 'CSV herunterladen' }))

    expect(onSubmit).toHaveBeenCalledWith({ from: '2026-09-01', to: '2026-09-01' })
  })

  test('refuses a first day after the last day with an alert next to the fields', async () => {
    const onSubmit = vi.fn()
    renderForm({ onSubmit })

    await setDate('Von', '2026-09-30')
    await userEvent.click(screen.getByRole('button', { name: 'CSV herunterladen' }))

    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('Der erste Tag darf nicht nach dem letzten Tag liegen.')
    expect(screen.getByLabelText('Bis (einschließlich)')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByLabelText('Bis (einschließlich)')).toHaveAccessibleDescription(alert.textContent)
    expect(onSubmit).not.toHaveBeenCalled()
  })

  test('shows the error of a failed download', () => {
    renderForm({ error: 'CSV konnte nicht heruntergeladen werden.' })

    expect(screen.getByRole('alert')).toHaveTextContent('CSV konnte nicht heruntergeladen werden.')
  })

  test('has no accessibility violations, with and without an error', async () => {
    const { container } = renderForm()
    expect(await axe(container)).toHaveNoViolations()

    await setDate('Von', '2026-09-30')
    await userEvent.click(screen.getByRole('button', { name: 'CSV herunterladen' }))
    expect(await axe(container)).toHaveNoViolations()
  })
})
