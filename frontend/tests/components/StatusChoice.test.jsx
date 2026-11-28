import { describe, expect, test, vi } from 'vitest'
import { render, screen } from '../support/render'
import userEvent from '@testing-library/user-event'
import { axe } from '../support/axe'
import StatusChoice from '@/components/StatusChoice'

describe('StatusChoice', () => {
  test('offers the three states in a labelled group and checks the current one', () => {
    render(<StatusChoice value="ready" onChange={vi.fn()} />)

    const group = screen.getByRole('group', { name: 'Status dieses Berichts' })
    expect(group).toBeInTheDocument()
    expect(screen.getAllByRole('radio').map((r) => r.value)).toEqual(['draft', 'ready', 'sent'])
    expect(screen.getByRole('radio', { name: 'Bereit zum Versand' })).toBeChecked()
    expect(screen.getByRole('radio', { name: 'Entwurf' })).not.toBeChecked()
  })

  test('tells onChange the chosen state, with a click and with the arrow keys', async () => {
    const onChange = vi.fn()
    render(<StatusChoice value="draft" onChange={onChange} />)

    await userEvent.click(screen.getByRole('radio', { name: 'Verschickt' }))
    expect(onChange).toHaveBeenLastCalledWith('sent')

    screen.getByRole('radio', { name: 'Entwurf' }).focus()
    await userEvent.keyboard('{ArrowRight}')
    expect(onChange).toHaveBeenLastCalledWith('ready')
  })

  test('marks the chosen state with a check mark besides the fill, so color is not the only sign', () => {
    const { container } = render(<StatusChoice value="sent" onChange={vi.fn()} />)

    expect(container.querySelectorAll('svg[aria-hidden="true"]')).toHaveLength(3)
    expect(screen.getByRole('radio', { name: 'Verschickt' }).parentElement).toHaveClass('has-[:checked]:bg-accent')
  })

  test('has no accessibility violations', async () => {
    const { container } = render(<StatusChoice value="draft" onChange={vi.fn()} />)
    expect(await axe(container)).toHaveNoViolations()
  })
})
