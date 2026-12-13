import { INACTIVITY_THRESHOLD, isAffiliated } from './levels.ts'

export interface CandidateRoster {
  season: number
  sportId: number
  playerIds: number[]
}

export interface CandidateTransaction {
  playerId: number
  typeCode: string
  date: string
  /** `REL` carries its team in `toTeam`, so either side may hold the affiliated level. */
  toTeamSportId?: number
  fromTeamSportId?: number
}

export interface CandidateInput {
  rosters: CandidateRoster[]
  freeAgentIds: number[]
  transactions: CandidateTransaction[]
}

export interface CandidateResult {
  /** Unique player ids, ascending. */
  ids: number[]
  /** Affiliated roster seasons per player, unique and ascending. Players found only through other sources have no entry. */
  rosterSeasonsById: Map<number, number[]>
}

/** Transaction type codes that bring a player into the Candidate_Set: free agency, release, signing. */
const CANDIDATE_TRANSACTION_CODES: ReadonlySet<string> = new Set(['DFA', 'REL', 'SFA'])

/**
 * Seasons whose rosters are read: `latestCompleted - INACTIVITY_THRESHOLD + 1` through `currentSeason`,
 * ascending and inclusive.
 */
export function candidateWindow(latestCompleted: number, currentSeason: number): number[] {
  const start = latestCompleted - INACTIVITY_THRESHOLD + 1
  const seasons: number[] = []
  for (let season = start; season <= currentSeason; season++) seasons.push(season)
  return seasons
}

export function buildCandidates(input: CandidateInput): CandidateResult {
  const ids = new Set<number>()
  const seasonSets = new Map<number, Set<number>>()

  for (const roster of input.rosters) {
    if (!isAffiliated(roster.sportId)) continue
    for (const id of roster.playerIds) {
      ids.add(id)
      let seasons = seasonSets.get(id)
      if (seasons === undefined) {
        seasons = new Set()
        seasonSets.set(id, seasons)
      }
      seasons.add(roster.season)
    }
  }

  for (const id of input.freeAgentIds) ids.add(id)

  for (const t of input.transactions) {
    if (!CANDIDATE_TRANSACTION_CODES.has(t.typeCode)) continue
    if (isAffiliated(t.toTeamSportId) || isAffiliated(t.fromTeamSportId)) ids.add(t.playerId)
  }

  const rosterSeasonsById = new Map<number, number[]>()
  for (const [id, seasons] of seasonSets) {
    rosterSeasonsById.set(
      id,
      [...seasons].sort((a, b) => a - b),
    )
  }

  return { ids: [...ids].sort((a, b) => a - b), rosterSeasonsById }
}
