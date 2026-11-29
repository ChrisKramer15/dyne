// Pure fantasy-point calculations. No I/O.

import type { PlayerLine, Roster } from './matchupsData'

export type ScoringMap = Record<string, number>

/** Points for one stat: count * scoring[stat]. A stat missing from the map is worth zero. */
export function statPoints(stat: string, count: number, scoring: ScoringMap): number {
  const value = Object.prototype.hasOwnProperty.call(scoring, stat) ? scoring[stat] : 0
  const points = count * value
  return Number.isFinite(points) ? points : 0
}

/** Sum of statPoints over every stat on the player's line. */
export function playerPoints(player: Pick<PlayerLine, 'stats'>, scoring: ScoringMap): number {
  let total = 0
  for (const [stat, count] of Object.entries(player.stats)) {
    total += statPoints(stat, count, scoring)
  }
  return total
}

/** Sum of starter points; bench players contribute nothing. */
export function teamScore(roster: Pick<Roster, 'players'>, scoring: ScoringMap): number {
  let total = 0
  for (const player of roster.players) {
    if (!player.isBench) total += playerPoints(player, scoring)
  }
  return total
}

/** Display format: always two decimal places. */
export function formatPoints(points: number): string {
  return points.toFixed(2)
}
