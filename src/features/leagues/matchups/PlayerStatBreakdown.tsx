import type { PlayerLine } from './matchupsData'
import { formatPoints, playerPoints, statPoints, type ScoringMap } from './scoreCalculator'

interface PlayerStatBreakdownProps {
  player: PlayerLine
  scoring: ScoringMap
}

/** Per-stat count and points for one player, using the league's scoring settings. */
export default function PlayerStatBreakdown({ player, scoring }: PlayerStatBreakdownProps) {
  const stats = Object.entries(player.stats)
  return (
    <section className="player-breakdown" aria-label={`${player.name} stat breakdown`}>
      <h3 className="player-breakdown-title">{player.name}</h3>
      {stats.length === 0 ? (
        <p className="player-breakdown-empty">No stats recorded.</p>
      ) : (
        <table className="player-breakdown-table">
          <thead>
            <tr>
              <th scope="col">Stat</th>
              <th scope="col">Count</th>
              <th scope="col">Points</th>
            </tr>
          </thead>
          <tbody>
            {stats.map(([stat, count]) => (
              <tr key={stat}>
                <th scope="row">{stat}</th>
                <td>{count}</td>
                <td>{formatPoints(statPoints(stat, count, scoring))}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">Total</th>
              <td />
              <td>{formatPoints(playerPoints(player, scoring))}</td>
            </tr>
          </tfoot>
        </table>
      )}
    </section>
  )
}
