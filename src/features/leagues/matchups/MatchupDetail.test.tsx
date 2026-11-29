import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import MatchupDetail from './MatchupDetail'
import PlayerStatBreakdown from './PlayerStatBreakdown'
import type { Matchup, PlayerLine } from './matchupsData'

const scoring = { HR: 4, RBI: 1 }

function player(over: Partial<PlayerLine> & { playerId: string; name: string }): PlayerLine {
  return {
    mlbTeamAbbr: 'NYY',
    slot: 'C',
    isBench: false,
    stats: {},
    gameStatus: null,
    ...over,
  }
}

function makeMatchup(over: Partial<Matchup> = {}): Matchup {
  return {
    id: 'm1',
    week: 1,
    status: 'live',
    startTime: null,
    teams: [
      { id: 't1', name: 'Alpha', ownerDisplayName: 'A', userId: 'u1' },
      { id: 't2', name: 'Beta', ownerDisplayName: 'B', userId: 'u2' },
    ],
    scores: [0, 0],
    rosters: [
      {
        teamId: 't1',
        players: [
          player({ playerId: 'p1', name: 'Alice Catcher', slot: 'C', stats: { HR: 2, RBI: 3 }, gameStatus: 'in_progress' }),
          player({ playerId: 'p2', name: 'Bob Bench', slot: 'BN', isBench: true, gameStatus: 'finished' }),
        ],
      },
      { teamId: 't2', players: [player({ playerId: 'p3', name: 'Cy Outfield', slot: 'OF', gameStatus: 'upcoming' })] },
    ],
    ...over,
  }
}

function renderDetail(matchup: Matchup, props: { isMine?: boolean; onSelectPlayer?: (id: string) => void } = {}) {
  const onSelectPlayer = props.onSelectPlayer ?? vi.fn()
  render(
    <MatchupDetail
      matchup={matchup}
      isMine={props.isMine ?? true}
      slotOrder={['C', 'OF']}
      scoring={scoring}
      onSelectPlayer={onSelectPlayer}
    />,
  )
  return onSelectPlayer
}

describe('MatchupDetail', () => {
  it('shows slot, name, MLB team, game status and points for a starter', () => {
    renderDetail(makeMatchup())
    const row = screen.getByRole('button', { name: /Alice Catcher/ })
    expect(row).toHaveTextContent('C')
    expect(row).toHaveTextContent('NYY')
    expect(row).toHaveTextContent('Game in progress')
    expect(row).toHaveTextContent('11.00')
  })

  it('shows each game status text', () => {
    renderDetail(makeMatchup())
    expect(screen.getByText('Game in progress')).toBeInTheDocument()
    expect(screen.getByText('Game finished')).toBeInTheDocument()
    expect(screen.getByText('Game upcoming')).toBeInTheDocument()
  })

  it('shows an Empty row for an unfilled slot', () => {
    renderDetail(makeMatchup())
    // Team 1 has no OF, team 2 has no C.
    expect(screen.getAllByText('Empty')).toHaveLength(2)
  })

  it('lists bench players in a separate Bench section', () => {
    renderDetail(makeMatchup())
    const bench = screen.getAllByRole('heading', { name: 'Bench' })
    expect(bench).toHaveLength(2)
    const list = bench[0].nextElementSibling as HTMLElement
    expect(within(list).getByText('Bob Bench')).toBeInTheDocument()
    expect(within(list).queryByText('Alice Catcher')).not.toBeInTheDocument()
  })

  it('shows zero placeholders for an upcoming matchup', () => {
    renderDetail(makeMatchup({ status: 'upcoming' }))
    expect(screen.getByRole('button', { name: /Alice Catcher/ })).toHaveTextContent('0.00')
    expect(screen.getByRole('button', { name: /Alice Catcher/ })).not.toHaveTextContent('11.00')
    expect(screen.queryByText('11.00')).not.toBeInTheDocument()
  })

  it('labels a matchup that is not the viewer\'s as "Other matchup"', () => {
    renderDetail(makeMatchup(), { isMine: false })
    expect(screen.getByText('Other matchup')).toBeInTheDocument()
  })

  it('omits the "Other matchup" label for the viewer\'s matchup', () => {
    renderDetail(makeMatchup(), { isMine: true })
    expect(screen.queryByText('Other matchup')).not.toBeInTheDocument()
  })

  it('calls onSelectPlayer with the player id on click', async () => {
    const onSelect = renderDetail(makeMatchup())
    await userEvent.click(screen.getByRole('button', { name: /Cy Outfield/ }))
    expect(onSelect).toHaveBeenCalledWith('p3')
  })

  it('calls onSelectPlayer via keyboard Enter and Space', async () => {
    const onSelect = renderDetail(makeMatchup())
    const btn = screen.getByRole('button', { name: /Alice Catcher/ })
    btn.focus()
    await userEvent.keyboard('{Enter}')
    await userEvent.keyboard(' ')
    expect(onSelect).toHaveBeenCalledTimes(2)
    expect(onSelect).toHaveBeenCalledWith('p1')
  })
})

describe('PlayerStatBreakdown', () => {
  it('shows per-stat counts, points and the total', () => {
    render(<PlayerStatBreakdown player={player({ playerId: 'p1', name: 'Alice Catcher', stats: { HR: 2, RBI: 3 } })} scoring={scoring} />)
    expect(screen.getByRole('heading', { name: 'Alice Catcher' })).toBeInTheDocument()
    const hr = screen.getByRole('row', { name: /HR/ })
    expect(hr).toHaveTextContent('2')
    expect(hr).toHaveTextContent('8.00')
    expect(screen.getByRole('row', { name: /RBI/ })).toHaveTextContent('3.00')
    expect(screen.getByRole('row', { name: /Total/ })).toHaveTextContent('11.00')
  })

  it('shows an empty message when the player has no stats', () => {
    render(<PlayerStatBreakdown player={player({ playerId: 'p2', name: 'Bob Bench' })} scoring={scoring} />)
    expect(screen.getByText('No stats recorded.')).toBeInTheDocument()
  })
})
