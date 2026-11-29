import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import LeagueBottomNav from './LeagueBottomNav'

afterEach(cleanup)

const LEAGUE_ID = '123e4567-e89b-42d3-a456-426614174000'
const BASE = `/leagues/${LEAGUE_ID}`

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <LeagueBottomNav leagueId={LEAGUE_ID} />
    </MemoryRouter>,
  )
}

function currentLinks(): HTMLElement[] {
  return screen.getAllByRole('link').filter((a) => a.getAttribute('aria-current') === 'page')
}

describe('LeagueBottomNav', () => {
  it('lists Overview, Matchups, Players, Chat, Back to Home in that order', () => {
    renderAt(BASE)
    const nav = screen.getByRole('navigation', { name: 'League' })
    const labels = within(nav)
      .getAllByRole('link')
      .map((a) => a.textContent)
    expect(labels).toEqual(['Overview', 'Matchups', 'Players', 'Chat', 'Back to Home'])
  })

  it('links Players to /leagues/:leagueId/players and marks only it current there', () => {
    renderAt(`${BASE}/players`)
    expect(screen.getByRole('link', { name: 'Players' }).getAttribute('href')).toBe(`${BASE}/players`)
    const current = currentLinks()
    expect(current).toHaveLength(1)
    expect(current[0].textContent).toBe('Players')
  })

  it('links the Matchups button to /leagues/:leagueId/matchups', () => {
    renderAt(BASE)
    expect(screen.getByRole('link', { name: 'Matchups' }).getAttribute('href')).toBe(
      `${BASE}/matchups`,
    )
  })

  it('keeps the other buttons pointing at their existing targets', () => {
    renderAt(BASE)
    expect(screen.getByRole('link', { name: 'Overview' }).getAttribute('href')).toBe(BASE)
    expect(screen.getByRole('link', { name: 'Chat' }).getAttribute('href')).toBe(`${BASE}/chat`)
    expect(screen.getByRole('link', { name: 'Back to Home' }).getAttribute('href')).toBe('/leagues')
  })

  it('marks only Matchups as current on the matchups page', () => {
    renderAt(`${BASE}/matchups`)
    const current = currentLinks()
    expect(current).toHaveLength(1)
    expect(current[0].textContent).toBe('Matchups')
  })

  it('does not mark Matchups as current on the Overview page', () => {
    renderAt(BASE)
    const current = currentLinks()
    expect(current).toHaveLength(1)
    expect(current[0].textContent).toBe('Overview')
  })

  it('does not mark Matchups as current on the chat page', () => {
    renderAt(`${BASE}/chat`)
    const current = currentLinks()
    expect(current).toHaveLength(1)
    expect(current[0].textContent).toBe('Chat')
  })
})
