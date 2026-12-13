import type { SportId, StatGroup } from './levels.ts'

// ---- Raw MLB Stats API shapes (only the fields the loader reads) ----

export interface RawTeamRef {
  id: number
  name?: string
  link?: string
  parentOrgId?: number
}

export interface RawNamedCode {
  code?: string
  name?: string
  abbreviation?: string
}

export interface RawPerson {
  id: number
  fullName: string
  firstName?: string
  lastName?: string
  primaryNumber?: string
  birthDate?: string
  birthCity?: string
  birthStateProvince?: string
  birthCountry?: string
  height?: string
  weight?: number
  active?: boolean
  currentTeam?: RawTeamRef
  primaryPosition?: RawNamedCode
  batSide?: { code?: string; description?: string }
  pitchHand?: { code?: string; description?: string }
  mlbDebutDate?: string
  draftYear?: number
  /** Present only when stats are bulk-hydrated. Absent when the player has no rows. */
  stats?: RawStatGroup[]
}

export interface RawSplit {
  /** Season as a string, for example "2025". */
  season: string
  stat: Record<string, unknown>
  /** Absent on the Combined_Row. */
  team?: RawTeamRef
  sport?: { id: number; link?: string; abbreviation?: string }
  league?: { id: number; name?: string }
  player?: { id: number; fullName?: string }
  gameType?: string
  numTeams?: number
  numLeagues?: number
}

export interface RawStatGroup {
  type?: { displayName?: string }
  group?: { displayName?: string }
  /** Can be absent or empty. Treat both as no rows. */
  splits?: RawSplit[]
}

export interface RawStatsResponse {
  stats?: RawStatGroup[]
}

export interface RawFreeAgent {
  player: { id: number; fullName?: string }
  originalTeam?: RawTeamRef
  newTeam?: RawTeamRef
  notes?: string
  dateSigned?: string
  dateDeclared?: string
}

export interface RawTransaction {
  id: number
  person?: { id: number; fullName?: string }
  /** REL transactions carry the team in toTeam, not fromTeam. */
  fromTeam?: RawTeamRef
  toTeam?: RawTeamRef
  date: string
  effectiveDate?: string
  typeCode: string
  typeDesc?: string
  description?: string
}

export interface RawTeam {
  id: number
  name: string
  abbreviation?: string
  sport?: { id: number; name?: string }
  league?: { id?: number; name?: string }
  division?: { id?: number; name?: string }
  parentOrgId?: number
  parentOrgName?: string
}

export interface SeasonDates {
  seasonId: string
  regularSeasonStartDate?: string
  regularSeasonEndDate?: string
  postSeasonStartDate?: string
  postSeasonEndDate?: string
  seasonEndDate?: string
  offseasonStartDate?: string
}

// ---- Normalized shapes ----

export interface TeamSplit {
  teamId: number | null
  stats: Record<string, unknown>
}

export interface LevelSeasonLine {
  playerId: number
  season: number
  sportId: SportId
  statGroup: StatGroup
  teamId: number | null
  stats: Record<string, unknown>
  teamSplits: TeamSplit[] | null
}

export interface PlayerProfile {
  id: number
  fullName: string
  firstName: string | null
  lastName: string | null
  jerseyNumber: string | null
  birthDate: string | null
  birthCity: string | null
  birthState: string | null
  birthCountry: string | null
  height: string | null
  weight: number | null
  bats: string | null
  throws: string | null
  primaryPositionCode: string | null
  primaryPosition: string | null
  mlbDebutDate: string | null
  draftYear: number | null
  /** Raw currentTeam id. Null when absent or not at an affiliated level (Requirement 3.4). */
  currentTeamId: number | null
  /** Sport id of the current team, when known. */
  currentTeamSportId: number | null
  sourceActive: boolean | null
}

export type PlayerStatus = 'signed' | 'free_agent' | 'unaffiliated'

export interface TeamRow {
  id: number
  sport_id: number
  name: string
  abbreviation: string | null
  league_name: string | null
  division_name: string | null
  parent_org_id: number | null
}

export interface PlayerRow {
  id: number
  full_name: string
  first_name: string | null
  last_name: string | null
  jersey_number: string | null
  birth_date: string | null
  birth_city: string | null
  birth_state: string | null
  birth_country: string | null
  height: string | null
  weight: number | null
  bats: string | null
  throws: string | null
  primary_position_code: string | null
  primary_position: string | null
  mlb_debut_date: string | null
  draft_year: number | null
  team_id: number | null
  source_active: boolean | null
  status: PlayerStatus
  is_active: boolean
  last_game_season: number | null
  reference_season: number | null
  status_reason: string | null
}

export interface LoadFailure {
  playerId: number
  error: string
}

export interface LoadSummary {
  candidates: number
  /** Candidates skipped because a matching checkpoint already completed them. */
  skippedResumed: number
  /** In a dry run, the number that would be written. */
  playersWritten: number
  linesWritten: number
  playersByStatus: Record<PlayerStatus, number>
  markedInactive: number
  failures: LoadFailure[]
  elapsedMs: number
  dryRun: boolean
}
