import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { MatchupCard } from './MatchupCard'
import type { Matchup, Team } from './matchupsData'

const T1: Team = { id: 't1', name: 'Alpha', ownerDisplayName: 'Ann', userId: 'u1' }
const T2: Team = { id: 't2', name: 'Bravo', ownerDisplayName: 'Bob', userId: 'u2' }

function make(overrides: Partial<Matchup> = {}): Matchup {
  return {
    id: 'm1',
    week: 3,
    status: 'live',
    startTime: null,
    teams: [T1, T2],
    scores: [10.5, 8],
    rosters: [
      { teamId: 't1', players: [] },
      { teamId: 't2', players: [] },
    ],
    ...overrides,
  }
}

describe('MatchupCard', () => {
  it('shows team names, owners (mine variant), formatted scores and Live text label', () => {
    render(<MatchupCard matchup={make()} viewerTeamId="t1" variant="mine" />)
    expect(screen.getByText('Alpha')).toBeInTheDocument()
    expect(screen.getByText('Bravo')).toBeInTheDocument()
    expect(screen.getByText('Ann')).toBeInTheDocument()
    expect(screen.getByText('Bob')).toBeInTheDocument()
    expect(screen.getByText('10.50')).toBeInTheDocument()
    expect(screen.getByText('8.00')).toBeInTheDocument()
    expect(screen.getByText('Live')).toBeInTheDocument()
  })

  it('omits owner names in the other variant', () => {
    render(<MatchupCard matchup={make()} viewerTeamId="t1" variant="other" />)
    expect(screen.queryByText('Ann')).not.toBeInTheDocument()
    expect(screen.queryByText('Bob')).not.toBeInTheDocument()
    expect(screen.getByText('Alpha')).toBeInTheDocument()
  })

  it('upcoming: shows placeholder scores, Upcoming label and start time', () => {
    render(
      <MatchupCard
        matchup={make({ status: 'upcoming', startTime: '2025-04-01T18:00:00Z', scores: [0, 0] })}
        viewerTeamId={null}
        variant="other"
      />,
    )
    expect(screen.getAllByText('--')).toHaveLength(2)
    expect(screen.getByText('Upcoming')).toBeInTheDocument()
    expect(document.querySelector('time')).toHaveAttribute('datetime', '2025-04-01T18:00:00Z')
  })

  it('upcoming with null start time renders no time element', () => {
    render(<MatchupCard matchup={make({ status: 'upcoming' })} viewerTeamId={null} variant="other" />)
    expect(document.querySelector('time')).toBeNull()
  })

  it('final: shows Final label and a text Winner label on the higher scorer only', () => {
    render(<MatchupCard matchup={make({ status: 'final' })} viewerTeamId={null} variant="other" />)
    expect(screen.getByText('Final')).toBeInTheDocument()
    const winners = screen.getAllByText('Winner')
    expect(winners).toHaveLength(1)
    expect(winners[0].closest('.matchup-team')).toHaveTextContent('Alpha')
    expect(screen.queryByText('Tie')).not.toBeInTheDocument()
  })

  it('final tie: shows Tie text on both teams and no Winner', () => {
    render(
      <MatchupCard matchup={make({ status: 'final', scores: [5, 5] })} viewerTeamId={null} variant="other" />,
    )
    expect(screen.getAllByText('Tie')).toHaveLength(2)
    expect(screen.queryByText('Winner')).not.toBeInTheDocument()
  })

  it('live has no Winner or Tie label', () => {
    render(<MatchupCard matchup={make()} viewerTeamId={null} variant="other" />)
    expect(screen.queryByText('Winner')).not.toBeInTheDocument()
    expect(screen.queryByText('Tie')).not.toBeInTheDocument()
  })

  it('marks the viewer team with non-color text', () => {
    render(<MatchupCard matchup={make()} viewerTeamId="t2" variant="other" />)
    expect(screen.getAllByText('(your team)')).toHaveLength(1)
    expect(screen.getByText('(your team)').closest('.matchup-team')).toHaveTextContent('Bravo')
  })

  it('renders no viewer marker when viewerTeamId is null', () => {
    render(<MatchupCard matchup={make()} viewerTeamId={null} variant="other" />)
    expect(screen.queryByText('(your team)')).not.toBeInTheDocument()
  })

  it('renders a bye entry with a Bye text label and no scores or status', () => {
    render(
      <MatchupCard
        matchup={make({ bye: { teamId: 't1' }, teams: [T1, T2] })}
        viewerTeamId="t1"
        variant="other"
      />,
    )
    expect(screen.getByText('Bye')).toBeInTheDocument()
    expect(screen.getByText('Alpha')).toBeInTheDocument()
    expect(screen.getByText('(your team)')).toBeInTheDocument()
    expect(screen.queryByText('Live')).not.toBeInTheDocument()
    expect(screen.queryByText('--')).not.toBeInTheDocument()
    expect(screen.getByRole('article', { name: 'Alpha: Bye' })).toBeInTheDocument()
  })
})
