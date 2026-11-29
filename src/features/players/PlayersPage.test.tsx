import { describe, it, expect, afterEach, vi } from 'vitest'
import { render, cleanup, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import PlayersPage from './PlayersPage'
import type { MlbTeam, PlayerRow, StatLine } from './playerData'
import type { PlayerService } from './playerService'

afterEach(cleanup)

const nyy: MlbTeam = { id: 147, name: 'New York Yankees', abbreviation: 'NYY', sportId: 1, sportName: 'MLB', parentOrgId: 147 }
const bos: MlbTeam = { id: 111, name: 'Boston Red Sox', abbreviation: 'BOS', sportId: 1, sportName: 'MLB', parentOrgId: 111 }
const swb: MlbTeam = { id: 531, name: 'Scranton/Wilkes-Barre RailRiders', abbreviation: 'SWB', sportId: 11, sportName: 'Triple-A', parentOrgId: 147 }

const judge: PlayerRow = {
  id: 1,
  fullName: 'Aaron Judge',
  cells: {
    id: 1, full_name: 'Aaron Judge', position: 'RF', team_name: 'New York Yankees', sport_id: 1, org_name: 'New York Yankees',
    age: 34, bats: 'R', throws: 'R', hit_season: 2026, hit_sport_id: 1, hit_g: 152, hit_hr: 53, hit_avg: 0.331, hit_ops: 1.145,
    hit_pa: null,
  },
}
const rookie: PlayerRow = {
  id: 2,
  fullName: 'Pat Prospect',
  cells: { id: 2, full_name: 'Pat Prospect', position: 'SS', team_name: 'Scranton/Wilkes-Barre RailRiders', sport_id: 11, org_name: 'New York Yankees', age: 21, bats: 'L', throws: 'R', hit_hr: 12, hit_avg: 0.25 },
}

const lines: StatLine[] = [
  { playerId: 1, season: 2026, sportId: 1, group: 'hitting', teamId: 147, stats: { avg: '.331', homeRuns: 53, groundOuts: 84 } },
]

function fakeService(over: Partial<PlayerService> = {}): PlayerService {
  return {
    loadTeams: () => Promise.resolve({ ok: true, teams: [nyy, bos, swb] }),
    searchPlayers: vi.fn(() => Promise.resolve({ ok: true as const, rows: [judge, rookie], total: 2 })),
    loadStats: () => Promise.resolve({ ok: true, lines }),
    ...over,
  }
}

const renderPage = (service: PlayerService) =>
  render(
    <MemoryRouter initialEntries={['/leagues/l1/players']}>
      <PlayersPage leagueId="l1" service={service} />
    </MemoryRouter>,
  )

const lastQuery = (service: PlayerService) => {
  const calls = vi.mocked(service.searchPlayers).mock.calls
  return calls[calls.length - 1]
}

describe('PlayersPage', () => {
  it('renders one h1, a table of players with formatted stats, and the nav', async () => {
    renderPage(fakeService())
    expect(screen.getByRole('heading', { level: 1, name: 'Players' })).toBeInTheDocument()
    const table = await screen.findByRole('table')
    const judgeRow = within(table).getByRole('row', { name: /Aaron Judge/ })
    expect(within(judgeRow).getByText('.331')).toBeInTheDocument()
    expect(within(judgeRow).getByText('1.145')).toBeInTheDocument()
    expect(within(judgeRow).getByText('53')).toBeInTheDocument()
    // Missing values show a dash; levels show their name.
    expect(within(judgeRow).getAllByText('-').length).toBeGreaterThan(0)
    expect(within(table).getByRole('row', { name: /Pat Prospect/ })).toHaveTextContent('Triple-A')
    expect(screen.getByRole('status')).toHaveTextContent('2 players')
    // The league nav is shown, with Players current.
    const nav = screen.getByRole('navigation', { name: 'League' })
    expect(within(nav).getByRole('link', { name: 'Players' })).toHaveAttribute('href', '/leagues/l1/players')
    expect(within(nav).getByRole('link', { name: 'Players' })).toHaveAttribute('aria-current', 'page')
  })

  it('has a filter box under every column heading', async () => {
    renderPage(fakeService())
    const table = await screen.findByRole('table')
    const headers = within(table).getAllByRole('columnheader')
    const filters = within(table).getAllByLabelText(/^Filter /)
    expect(filters).toHaveLength(headers.length)
  })

  it('starts on hitting stats and switches columns and the query with the view tabs', async () => {
    const user = userEvent.setup()
    const service = fakeService()
    renderPage(service)
    await screen.findByRole('table')
    expect(screen.getByRole('button', { name: 'RBI' })).toBeInTheDocument()
    expect(lastQuery(service)[0]).toMatchObject({ view: 'hitting' })
    await user.click(screen.getByRole('button', { name: 'Pitching' }))
    expect(screen.getByRole('button', { name: 'ERA' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'RBI' })).toBeNull()
    await waitFor(() => expect(lastQuery(service)[0]).toMatchObject({ view: 'pitching' }))
    await user.click(screen.getByRole('button', { name: 'All players' }))
    expect(screen.queryByRole('button', { name: 'ERA' })).toBeNull()
    await waitFor(() => expect(lastQuery(service)[0]).toMatchObject({ view: 'all' }))
  })

  it('cycles the sort on a column heading: high-to-low, low-to-high, then off', async () => {
    const user = userEvent.setup()
    const service = fakeService()
    renderPage(service)
    await screen.findByRole('table')
    const header = () => screen.getByRole('columnheader', { name: /HR/ })
    expect(header()).not.toHaveAttribute('aria-sort')
    await user.click(within(header()).getByRole('button'))
    expect(header()).toHaveAttribute('aria-sort', 'descending')
    await waitFor(() => expect(lastQuery(service)[0].sort).toEqual({ key: 'hit_hr', direction: 'desc' }))
    await user.click(within(header()).getByRole('button'))
    expect(header()).toHaveAttribute('aria-sort', 'ascending')
    await user.click(within(header()).getByRole('button'))
    expect(header()).not.toHaveAttribute('aria-sort')
    await waitFor(() => expect(lastQuery(service)[0].sort).toBeNull())
  })

  it('sorts text columns A to Z first', async () => {
    const user = userEvent.setup()
    const service = fakeService()
    renderPage(service)
    await screen.findByRole('table')
    await user.click(within(screen.getByRole('columnheader', { name: /Team/ })).getByRole('button'))
    await waitFor(() => expect(lastQuery(service)[0].sort).toEqual({ key: 'team_name', direction: 'asc' }))
  })

  it('drops a sort on a column the new view does not show', async () => {
    const user = userEvent.setup()
    const service = fakeService()
    renderPage(service)
    await screen.findByRole('table')
    await user.click(within(screen.getByRole('columnheader', { name: /HR/ })).getByRole('button'))
    await user.click(screen.getByRole('button', { name: 'All players' }))
    await waitFor(() => expect(lastQuery(service)[0]).toMatchObject({ view: 'all', sort: null }))
  })

  it('filters text, number and select columns after a pause in typing', async () => {
    const user = userEvent.setup()
    const service = fakeService()
    renderPage(service)
    await screen.findByRole('table')
    await user.type(screen.getByLabelText('Filter Player name'), 'judge')
    await user.type(screen.getByLabelText('Filter Home runs'), '>=30')
    await user.selectOptions(screen.getByLabelText('Filter Position'), 'RF')
    await user.selectOptions(await screen.findByLabelText('Filter MLB organization'), 'New York Yankees')
    await waitFor(() =>
      expect(lastQuery(service)[0].filters).toEqual({
        full_name: 'judge',
        hit_hr: '>=30',
        position: 'RF',
        org_name: '147',
      }),
    )
    expect(lastQuery(service)[1]).toBe(0)
  })

  it('flags an invalid number filter', async () => {
    const user = userEvent.setup()
    renderPage(fakeService())
    await screen.findByRole('table')
    const box = screen.getByLabelText('Filter Home runs')
    await user.type(box, 'lots')
    expect(box).toHaveAttribute('aria-invalid', 'true')
    await user.clear(box)
    await user.type(box, '>5')
    expect(box).not.toHaveAttribute('aria-invalid')
  })

  it('clears every filter', async () => {
    const user = userEvent.setup()
    const service = fakeService()
    renderPage(service)
    await screen.findByRole('table')
    expect(screen.queryByRole('button', { name: /Clear filters/ })).toBeNull()
    await user.selectOptions(screen.getByLabelText('Filter Position'), 'RF')
    await user.click(screen.getByRole('button', { name: 'Clear filters (1)' }))
    expect(screen.getByLabelText('Filter Position')).toHaveValue('')
    await waitFor(() => expect(lastQuery(service)[0].filters).toEqual({}))
  })

  it('loads and shows every stat when a row is expanded', async () => {
    const user = userEvent.setup()
    renderPage(fakeService())
    const table = await screen.findByRole('table')
    expect(screen.queryByText('Ground Outs')).toBeNull()
    const toggle = within(table).getByRole('button', { name: 'Show all stats for Aaron Judge' })
    await user.click(toggle)
    expect(await screen.findByText('Ground Outs')).toBeInTheDocument()
    expect(within(table).getByRole('button', { name: 'Hide all stats for Aaron Judge' })).toHaveAttribute('aria-expanded', 'true')
    await user.click(within(table).getByRole('button', { name: 'Hide all stats for Aaron Judge' }))
    expect(screen.queryByText('Ground Outs')).toBeNull()
  })

  it('shows an empty message when nothing matches', async () => {
    renderPage(fakeService({ searchPlayers: () => Promise.resolve({ ok: true, rows: [], total: 0 }) }))
    expect(await screen.findByText('No players match these filters.')).toBeInTheDocument()
  })

  it('shows the error when players fail to load', async () => {
    renderPage(fakeService({ searchPlayers: () => Promise.resolve({ ok: false, reason: 'Players could not be loaded.' }) }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Players could not be loaded.')
  })

  it('pages through results', async () => {
    const user = userEvent.setup()
    const service = fakeService({
      searchPlayers: vi.fn(() => Promise.resolve({ ok: true as const, rows: [judge], total: 120 })),
    })
    renderPage(service)
    await screen.findByRole('table')
    await user.click(screen.getAllByRole('button', { name: 'Next' })[0])
    await waitFor(() => expect(lastQuery(service)[1]).toBe(1))
    expect(lastQuery(service)[2]).toBe(50)
  })
})
