import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthContext } from '../../../auth/authContext'
import type { AuthState } from '../../../auth/authReducer'
import type { LoadMatchupsResult, Matchup, SeasonInfo, Team } from './matchupsData'
import { MATCHUPS_FAILURE_MESSAGE, type MatchupService } from './matchupService'
import MatchupsPage from './MatchupsPage'

const loadMatchups = vi.fn<MatchupService['loadMatchups']>()
const loadMyLeagues = vi.fn()

vi.mock('../leagueLoader', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../leagueLoader')>()
  return { ...actual, getDefaultLeagueLoader: () => ({ loadMyLeagues }) }
})

vi.mock('./matchupService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./matchupService')>()
  return { ...actual, getDefaultMatchupService: () => ({ loadMatchups }) }
})

const LEAGUE = 'league-1'
const authed: AuthState = { status: 'authenticated', userMetadata: {}, userId: 'me' }
const SEASON: SeasonInfo = { currentWeek: 2, firstWeek: 1, lastWeek: 10 }

const team = (id: string, name: string, userId: string | null): Team => ({
  id,
  name,
  ownerDisplayName: `${name} owner`,
  userId,
})

function matchup(id: string, a: Team, b: Team): Matchup {
  return {
    id,
    week: 2,
    status: 'live',
    startTime: null,
    teams: [a, b],
    scores: [5, 3],
    rosters: [
      { teamId: a.id, players: [] },
      { teamId: b.id, players: [] },
    ],
  }
}

const MINE = matchup('m1', team('t1', 'Alpha', 'me'), team('t2', 'Bravo', 'u2'))
const OTHER = matchup('m2', team('t3', 'Charlie', 'u3'), team('t4', 'Delta', 'u4'))

function ok(matchups: Matchup[]): LoadMatchupsResult {
  return { ok: true, season: SEASON, matchups }
}

function renderPage(auth: AuthState = authed) {
  return render(
    <MemoryRouter initialEntries={[`/leagues/${LEAGUE}/matchups`]}>
      <AuthContext.Provider value={auth}>
        <MatchupsPage leagueId={LEAGUE} />
      </AuthContext.Provider>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  loadMatchups.mockReset()
  loadMyLeagues.mockReset()
  loadMyLeagues.mockResolvedValue({ ok: true, leagues: [] })
})
afterEach(cleanup)

describe('MatchupsPage', () => {
  it("applies the league type's accent class to the page", async () => {
    loadMyLeagues.mockResolvedValue({
      ok: true,
      leagues: [{ id: LEAGUE, name: 'L', leagueType: 'Dynasty' }],
    })
    loadMatchups.mockResolvedValue(ok([MINE, OTHER]))
    const { container } = renderPage()
    await screen.findByRole('region', { name: 'My matchup' })
    await waitFor(() => expect(container.querySelector('.app-shell')).toHaveClass('accent-green'))
  })

  it('renders NotFoundView when the league is not found', async () => {
    loadMatchups.mockResolvedValue({ ok: false, reason: 'not_found', message: 'nope' })
    renderPage()
    expect(await screen.findByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'League' })).not.toBeInTheDocument()
  })

  it('shows a loading status with the nav while the first load is pending', () => {
    loadMatchups.mockReturnValue(new Promise(() => {}))
    renderPage()
    expect(screen.getByRole('status')).toHaveTextContent('Loading')
    expect(screen.getByRole('navigation', { name: 'League' })).toBeInTheDocument()
  })

  it('shows the error message with Retry, and Retry reloads', async () => {
    loadMatchups.mockResolvedValueOnce({ ok: false, reason: 'error', message: 'boom' })
    renderPage()
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(MATCHUPS_FAILURE_MESSAGE)
    expect(screen.getByRole('navigation', { name: 'League' })).toBeInTheDocument()

    loadMatchups.mockResolvedValue(ok([MINE, OTHER]))
    await userEvent.click(within(alert).getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('region', { name: 'My matchup' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(loadMatchups.mock.calls.length).toBeGreaterThanOrEqual(2)
  })

  it('shows the season-not-started message with the nav when there is no schedule', async () => {
    loadMatchups.mockResolvedValue({ ok: false, reason: 'no_schedule', message: '' })
    renderPage()
    expect(await screen.findByText(/season has not started/i)).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: 'League' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Scoreboard' })).not.toBeInTheDocument()
  })

  it('renders exactly one h1 in every state', async () => {
    loadMatchups.mockResolvedValue(ok([MINE, OTHER]))
    renderPage()
    await screen.findByRole('region', { name: 'My matchup' })
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  })

  it('selects a scoreboard matchup, then returns to my matchup', async () => {
    loadMatchups.mockResolvedValue(ok([MINE, OTHER]))
    renderPage()
    const board = await screen.findByRole('region', { name: 'Scoreboard' })
    let detail = screen.getByRole('region', { name: 'Matchup detail' })
    expect(within(detail).getByRole('heading', { name: 'Alpha' })).toBeInTheDocument()
    expect(within(detail).queryByText('Other matchup')).not.toBeInTheDocument()

    const select = within(board).getByRole('button')
    expect(select).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(select)

    detail = screen.getByRole('region', { name: 'Matchup detail' })
    expect(within(detail).getByRole('heading', { name: 'Charlie' })).toBeInTheDocument()
    expect(within(detail).getByText('Other matchup')).toBeInTheDocument()
    expect(within(board).getByRole('button')).toHaveAttribute('aria-pressed', 'true')

    await userEvent.click(screen.getByRole('button', { name: 'Back to my matchup' }))
    detail = screen.getByRole('region', { name: 'Matchup detail' })
    expect(within(detail).getByRole('heading', { name: 'Alpha' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Back to my matchup' })).not.toBeInTheDocument()
  })

  it('shows the no-team message and still shows the Scoreboard when the user has no team', async () => {
    loadMatchups.mockResolvedValue(ok([OTHER]))
    renderPage()
    expect(await screen.findByText('You have no team in this league.')).toBeInTheDocument()
    const board = screen.getByRole('region', { name: 'Scoreboard' })
    expect(within(board).getByRole('button')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('navigation', { name: 'League' })).toBeInTheDocument())
  })
})
