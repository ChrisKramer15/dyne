import { describe, it, expect, afterEach } from 'vitest'
import { render, cleanup, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import PlayersPage from './PlayersPage'

afterEach(cleanup)

describe('PlayersPage', () => {
  it('renders no content besides the league navigation', () => {
    const { container } = render(
      <MemoryRouter>
        <PlayersPage leagueId="11111111-1111-4111-8111-111111111111" />
      </MemoryRouter>,
    )
    expect(container.querySelector('main')?.childElementCount).toBe(0)
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.queryByRole('search')).toBeNull()
  })
})
