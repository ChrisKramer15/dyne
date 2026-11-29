// Matchup types shared by the matchup service, serializer, score calculator and UI.

import type { MatchupStatus } from '../leaguesData'

export type { MatchupStatus }

export interface Team {
  id: string
  name: string
  ownerDisplayName: string
  /** Null only in synthetic/bye placeholders; real teams always have an owner. */
  userId: string | null
}

export interface PlayerLine {
  playerId: string
  name: string
  mlbTeamAbbr: string
  /** Roster slot label, e.g. "C", "1B", "OF", "BN". */
  slot: string
  isBench: boolean
  /** Stat key -> count, using the same keys as League.scoring. */
  stats: Record<string, number>
  gameStatus: 'upcoming' | 'in_progress' | 'finished' | null
}

export interface Roster {
  teamId: string
  /** Starters and bench together; isBench distinguishes them. */
  players: PlayerLine[]
}

export interface Matchup {
  id: string
  week: number
  status: MatchupStatus
  /** ISO 8601. Null only before the schedule is set. */
  startTime: string | null
  teams: [Team, Team]
  /** Index-aligned with teams. */
  scores: [number, number]
  /** Index-aligned with teams. */
  rosters: [Roster, Roster]
  /** Present only for a bye entry; teams, scores and rosters are unused in that case. */
  bye?: { teamId: string }
}

export interface SeasonInfo {
  currentWeek: number
  /** Inclusive range of valid weeks. */
  firstWeek: number
  lastWeek: number
}

/** Backend row shape at the Matchup_Serializer boundary. */
export interface MatchupRow {
  id: string
  league_id: string
  week: number
  status: MatchupStatus
  start_time: string | null
  home_team_id: string
  away_team_id: string
  /** Coerced to a number; non-numeric or missing becomes 0. */
  home_score: unknown
  away_score: unknown
  /** jsonb array of player lines using snake_case keys. */
  home_roster: unknown
  away_roster: unknown
}

export type LoadMatchupsResult =
  | { ok: true; season: SeasonInfo; matchups: Matchup[] }
  | { ok: false; reason: 'not_found' | 'no_schedule' | 'error'; message: string }
