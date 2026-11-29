// Pure helpers for the matchups page. No I/O.
import type { Matchup, PlayerLine, Roster, SeasonInfo } from './matchupsData'

export type MatchupOutcome =
  | { kind: 'winner'; winnerIndex: 0 | 1 }
  | { kind: 'tie' }
  | { kind: 'none' }

/** Winner or tie for a final matchup; any other status has no outcome. */
export function matchupOutcome(matchup: Pick<Matchup, 'status' | 'scores'>): MatchupOutcome {
  if (matchup.status !== 'final') return { kind: 'none' }
  const [a, b] = matchup.scores
  if (a === b) return { kind: 'tie' }
  return { kind: 'winner', winnerIndex: a > b ? 0 : 1 }
}

/** Keeps a week inside the season's inclusive range. */
export function clampWeek(week: number, season: Pick<SeasonInfo, 'firstWeek' | 'lastWeek'>): number {
  return Math.min(season.lastWeek, Math.max(season.firstWeek, week))
}

/** Moves one week forward (+1) or back (-1); stays put at either boundary. */
export function stepWeek(
  week: number,
  direction: 1 | -1,
  season: Pick<SeasonInfo, 'firstWeek' | 'lastWeek'>,
): number {
  return clampWeek(week + direction, season)
}

/** Resolves the `week` query parameter: a whole number within the season, else currentWeek. */
export function resolveSelectedWeek(param: string | null | undefined, season: SeasonInfo): number {
  if (typeof param !== 'string' || !/^\d+$/.test(param)) return season.currentWeek
  const week = Number(param)
  if (!Number.isSafeInteger(week) || week < season.firstWeek || week > season.lastWeek) {
    return season.currentWeek
  }
  return week
}

function involvesTeam(matchup: Matchup, teamId: string): boolean {
  return !matchup.bye && matchup.teams.some((team) => team.id === teamId)
}

/**
 * Picks the viewer's matchup and returns the rest, in original order, for the Scoreboard.
 * Bye entries are never selected as the viewer's matchup.
 */
export function splitMyMatchup(
  matchups: readonly Matchup[],
  viewerTeamId: string | null | undefined,
): { mine: Matchup | undefined; others: Matchup[] } {
  const mine = viewerTeamId ? matchups.find((m) => involvesTeam(m, viewerTeamId)) : undefined
  return { mine, others: matchups.filter((m) => m !== mine) }
}

/** True only when both ids are present and equal. */
export function isViewerTeam(teamId: string, viewerTeamId: string | null | undefined): boolean {
  return viewerTeamId != null && teamId === viewerTeamId
}

/**
 * Starters ordered by the league's roster slot order. Slots missing from the order go last;
 * ties keep their original relative order.
 */
export function sortedStarters(
  roster: Pick<Roster, 'players'>,
  slotOrder: readonly string[],
): PlayerLine[] {
  const rank = (slot: string) => {
    const i = slotOrder.indexOf(slot)
    return i === -1 ? slotOrder.length : i
  }
  return roster.players
    .filter((p) => !p.isBench)
    .map((player, index) => ({ player, index }))
    .sort((x, y) => rank(x.player.slot) - rank(y.player.slot) || x.index - y.index)
    .map(({ player }) => player)
}

/** Bench players in their original order. */
export function benchOf(roster: Pick<Roster, 'players'>): PlayerLine[] {
  return roster.players.filter((p) => p.isBench)
}
