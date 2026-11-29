// Pure conversion between backend matchup rows and Matchup objects. No I/O.

import type { Matchup, MatchupRow, PlayerLine, Roster, Team } from './matchupsData'

type TeamLookup = ReadonlyMap<string, Team> | Readonly<Record<string, Team>>

const GAME_STATUSES = ['upcoming', 'in_progress', 'finished'] as const

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Finite numbers and finite numeric strings pass through; everything else becomes 0. */
function toScore(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value)
    return Number.isFinite(n) ? n : 0
  }
  return 0
}

function toStats(value: unknown): Record<string, number> {
  const stats: Record<string, number> = {}
  if (!isRecord(value)) return stats
  for (const [key, count] of Object.entries(value)) stats[key] = toScore(count)
  return stats
}

function toGameStatus(value: unknown): PlayerLine['gameStatus'] {
  return GAME_STATUSES.find((s) => s === value) ?? null
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function parsePlayerLine(raw: unknown): PlayerLine | null {
  if (!isRecord(raw)) return null
  return {
    playerId: str(raw.player_id),
    name: str(raw.name),
    mlbTeamAbbr: str(raw.mlb_team_abbr),
    slot: str(raw.slot),
    isBench: raw.is_bench === true,
    stats: toStats(raw.stats),
    gameStatus: toGameStatus(raw.game_status),
  }
}

function parseRoster(teamId: string, raw: unknown): Roster {
  const players: PlayerLine[] = []
  if (Array.isArray(raw)) {
    for (const item of raw) {
      const line = parsePlayerLine(item)
      if (line) players.push(line)
    }
  }
  return { teamId, players }
}

function lookupTeam(teams: TeamLookup, id: string): Team {
  const found = teams instanceof Map ? teams.get(id) : (teams as Record<string, Team>)[id]
  return found ?? { id, name: '', ownerDisplayName: '', userId: null }
}

/** Convert a backend row plus already-fetched team metadata into a Matchup. Never throws. */
export function parseMatchupRow(row: MatchupRow, teamsById: TeamLookup): Matchup {
  return {
    id: row.id,
    week: row.week,
    status: row.status,
    startTime: row.start_time ?? null,
    teams: [lookupTeam(teamsById, row.home_team_id), lookupTeam(teamsById, row.away_team_id)],
    scores: [toScore(row.home_score), toScore(row.away_score)],
    rosters: [
      parseRoster(row.home_team_id, row.home_roster),
      parseRoster(row.away_team_id, row.away_roster),
    ],
  }
}

function serializePlayerLine(line: PlayerLine): Record<string, unknown> {
  return {
    player_id: line.playerId,
    name: line.name,
    mlb_team_abbr: line.mlbTeamAbbr,
    slot: line.slot,
    is_bench: line.isBench,
    stats: { ...line.stats },
    game_status: line.gameStatus,
  }
}

/** Inverse of parseMatchupRow. `league_id` is not part of Matchup, so it is left empty. */
export function serializeMatchup(matchup: Matchup): MatchupRow {
  const [home, away] = matchup.teams
  return {
    id: matchup.id,
    league_id: '',
    week: matchup.week,
    status: matchup.status,
    start_time: matchup.startTime,
    home_team_id: home.id,
    away_team_id: away.id,
    home_score: matchup.scores[0],
    away_score: matchup.scores[1],
    home_roster: matchup.rosters[0].players.map(serializePlayerLine),
    away_roster: matchup.rosters[1].players.map(serializePlayerLine),
  }
}
