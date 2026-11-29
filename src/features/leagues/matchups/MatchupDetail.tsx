import { benchOf, sortedStarters } from './matchupHelpers'
import type { Matchup, PlayerLine, Roster } from './matchupsData'
import { formatPoints, playerPoints, teamScore, type ScoringMap } from './scoreCalculator'

interface MatchupDetailProps {
  matchup: Matchup
  /** True when the matchup includes the signed-in user's team. */
  isMine: boolean
  /** League roster slot order, e.g. ["C", "1B", "OF", "OF"]. */
  slotOrder: string[]
  scoring: ScoringMap
  onSelectPlayer: (playerId: string) => void
}

const GAME_STATUS_TEXT: Record<NonNullable<PlayerLine['gameStatus']>, string> = {
  upcoming: 'Game upcoming',
  in_progress: 'Game in progress',
  finished: 'Game finished',
}

/** Starters in slot order, with a null player for each slot that has nobody assigned. */
function starterRows(roster: Roster, slotOrder: readonly string[]): { slot: string; player: PlayerLine | null }[] {
  const starters = sortedStarters(roster, slotOrder)
  const used = new Set<PlayerLine>()
  const rows: { slot: string; player: PlayerLine | null }[] = []
  for (const slot of slotOrder) {
    const player = starters.find((p) => p.slot === slot && !used.has(p)) ?? null
    if (player) used.add(player)
    rows.push({ slot, player })
  }
  for (const player of starters) {
    if (!used.has(player)) rows.push({ slot: player.slot, player })
  }
  // Keep rows in slot order: rows from slotOrder come first, extras (unknown slots) last.
  return rows
}

interface PlayerRowProps {
  slot: string
  player: PlayerLine | null
  upcoming: boolean
  scoring: ScoringMap
  onSelectPlayer: (playerId: string) => void
}

function PlayerRow({ slot, player, upcoming, scoring, onSelectPlayer }: PlayerRowProps) {
  if (!player) {
    return (
      <li className="matchup-player-row matchup-player-row-empty">
        <span className="matchup-player-slot">{slot}</span>
        <span className="matchup-player-name">Empty</span>
        <span className="matchup-player-points">{formatPoints(0)}</span>
      </li>
    )
  }
  const points = upcoming ? 0 : playerPoints(player, scoring)
  return (
    <li className="matchup-player-row">
      <button type="button" className="matchup-player-button" onClick={() => onSelectPlayer(player.playerId)}>
        <span className="matchup-player-slot">{slot}</span>
        <span className="matchup-player-name">{player.name}</span>
        <span className="matchup-player-team">{player.mlbTeamAbbr}</span>
        {player.gameStatus && <span className="matchup-player-game">{GAME_STATUS_TEXT[player.gameStatus]}</span>}
        <span className="matchup-player-points">{formatPoints(points)}</span>
      </button>
    </li>
  )
}

/** Two-column view of both rosters: starters in slot order, then a separate bench section. */
export default function MatchupDetail({ matchup, isMine, slotOrder, scoring, onSelectPlayer }: MatchupDetailProps) {
  const upcoming = matchup.status === 'upcoming'
  return (
    <section className="matchup-detail" aria-label="Matchup detail">
      {!isMine && <p className="matchup-detail-label">Other matchup</p>}
      <div className="matchup-detail-columns">
        {matchup.teams.map((team, index) => {
          const roster = matchup.rosters[index]
          const bench = benchOf(roster)
          const score = upcoming ? 0 : teamScore(roster, scoring)
          return (
            <div key={team.id} className="matchup-detail-column">
              <h3 className="matchup-detail-team">{team.name}</h3>
              <p className="matchup-detail-score">{formatPoints(score)}</p>
              <h4 className="matchup-detail-heading">Starters</h4>
              <ul className="matchup-player-list">
                {starterRows(roster, slotOrder).map(({ slot, player }, i) => (
                  <PlayerRow
                    key={player ? player.playerId : `empty-${slot}-${i}`}
                    slot={slot}
                    player={player}
                    upcoming={upcoming}
                    scoring={scoring}
                    onSelectPlayer={onSelectPlayer}
                  />
                ))}
              </ul>
              <h4 className="matchup-detail-heading">Bench</h4>
              <ul className="matchup-player-list matchup-bench-list">
                {bench.map((player) => (
                  <PlayerRow
                    key={player.playerId}
                    slot={player.slot}
                    player={player}
                    upcoming={upcoming}
                    scoring={scoring}
                    onSelectPlayer={onSelectPlayer}
                  />
                ))}
              </ul>
            </div>
          )
        })}
      </div>
    </section>
  )
}
