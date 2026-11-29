import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import WeekSelector from './WeekSelector'
import type { SeasonInfo } from './matchupsData'

const season: SeasonInfo = { firstWeek: 1, lastWeek: 5, currentWeek: 3 }

function setup(selectedWeek: number, s: SeasonInfo = season) {
  const onChange = vi.fn()
  const view = render(<WeekSelector season={s} selectedWeek={selectedWeek} onChange={onChange} />)
  return { onChange, ...view }
}

describe('WeekSelector', () => {
  it('shows the selected week label and an option per week', () => {
    setup(2)
    expect(screen.getByLabelText('Week 2')).toBeInTheDocument()
    expect(screen.getAllByRole('option')).toHaveLength(5)
  })

  it('marks only the current week', () => {
    setup(2)
    expect(screen.getByRole('option', { name: 'Week 3 (current)' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Week 2' })).toBeInTheDocument()
    expect(screen.getAllByRole('option', { name: /current/ })).toHaveLength(1)
  })

  it('calls onChange when a week is selected', async () => {
    const { onChange } = setup(2)
    await userEvent.selectOptions(screen.getByRole('combobox'), '4')
    expect(onChange).toHaveBeenCalledWith(4)
  })

  it('steps with previous and next buttons', async () => {
    const { onChange } = setup(2)
    await userEvent.click(screen.getByRole('button', { name: 'Next week' }))
    expect(onChange).toHaveBeenLastCalledWith(3)
    await userEvent.click(screen.getByRole('button', { name: 'Previous week' }))
    expect(onChange).toHaveBeenLastCalledWith(1)
  })

  it('disables previous at the first week and next at the last week', () => {
    const first = setup(1)
    expect(screen.getByRole('button', { name: 'Previous week' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Next week' })).toBeEnabled()
    first.unmount()
    setup(5)
    expect(screen.getByRole('button', { name: 'Next week' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Previous week' })).toBeEnabled()
  })

  it('updates the live announcement region when the week changes', () => {
    const onChange = vi.fn()
    const { container, rerender } = render(
      <WeekSelector season={season} selectedWeek={2} onChange={onChange} />,
    )
    const region = container.querySelector('[aria-live="polite"]')!
    expect(region).toHaveTextContent('Week 2')
    expect(region).not.toHaveTextContent('current')
    rerender(<WeekSelector season={season} selectedWeek={3} onChange={onChange} />)
    expect(region).toHaveTextContent('Week 3 (current week)')
  })
})
