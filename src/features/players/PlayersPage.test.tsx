import { describe, it, expect, afterEach } from 'vitest'
import { render, cleanup, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import PlayersPage from './PlayersPage'

afterEach(cleanup)

describe('PlayersPage', () => {
  it('renders the page title', () => {
    render(
      <MemoryRouter initialEntries={['/leagues/l1/players']}>
        <PlayersPage leagueId="l1" />
      </MemoryRouter>,
    )
    expect(screen.getByRole('heading', { name: 'Players' })).toBeTruthy()
  })
})
