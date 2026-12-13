import { INACTIVITY_THRESHOLD, isAffiliated } from './levels.ts'

export type PlayerStatus = 'signed' | 'free_agent' | 'unaffiliated'

export interface StatusTransaction {
  typeCode: string
  /** ISO date (`YYYY-MM-DD`, optionally followed by a time). */
  date: string
  /** Sport id of the team named by the transaction. `REL` carries its team in `toTeam`. */
  toTeamSportId?: number
}

export interface StatusInput {
  lastGameSeason: number | null
  /** Seasons in which the player appears on an affiliated roster list. */
  rosterSeasons: number[]
  latestCompletedSeason: number
  /** Null when the player has no current team or it is not affiliated. */
  currentTeamSportId: number | null
  freeAgent: { dateSigned: string | null; newTeamSportId: number | null } | null
  transactions: StatusTransaction[]
}

export interface StatusResult {
  status: PlayerStatus
  isActive: boolean
  referenceSeason: number | null
  seasonsSinceReference: number | null
  reason: string
}

/** Transaction type codes that end a free agency or release: signing, assignment, trade, claim, selection. */
const RESOLVING_CODES: ReadonlySet<string> = new Set(['SFA', 'SGN', 'ASG', 'TR', 'CLW', 'SC'])

/** Count of seasons greater than `reference` and at most `latestCompleted`. */
export function completedSeasonsSince(reference: number, latestCompleted: number): number {
  return Math.max(0, latestCompleted - reference)
}

function dayOf(date: string): string {
  return date.slice(0, 10)
}

function yearOf(date: string): number {
  return Number(date.slice(0, 4))
}

type Event = 'resolve' | 'dfa' | 'rel'

/** Higher wins when two events fall on the same day, so the outcome never depends on input order. */
const EVENT_PRIORITY: Record<Event, number> = { resolve: 2, dfa: 1, rel: 0 }

function eventOf(typeCode: string): Event | null {
  if (RESOLVING_CODES.has(typeCode)) return 'resolve'
  if (typeCode === 'DFA') return 'dfa'
  if (typeCode === 'REL') return 'rel'
  return null
}

/** The latest DFA, REL or resolving transaction, or null when there is none. */
function latestEvent(transactions: StatusTransaction[]): Event | null {
  let best: { event: Event; day: string } | null = null
  for (const t of transactions) {
    const event = eventOf(t.typeCode)
    if (event === null) continue
    const day = dayOf(t.date)
    if (
      best === null ||
      day > best.day ||
      (day === best.day && EVENT_PRIORITY[event] > EVENT_PRIORITY[best.event])
    ) {
      best = { event, day }
    }
  }
  return best === null ? null : best.event
}

function deriveStatusOnly(input: StatusInput): PlayerStatus {
  const fa = input.freeAgent
  if (fa !== null && fa.dateSigned === null) return 'free_agent'
  if (fa !== null && fa.dateSigned !== null && isAffiliated(fa.newTeamSportId ?? undefined)) {
    return 'signed'
  }

  const latest = latestEvent(input.transactions)
  if (latest === 'dfa') return 'free_agent'
  if (latest === 'rel') return 'unaffiliated'

  return isAffiliated(input.currentTeamSportId ?? undefined) ? 'signed' : 'unaffiliated'
}

export function deriveStatus(input: StatusInput): StatusResult {
  const status = deriveStatusOnly(input)
  const maxRoster = input.rosterSeasons.length > 0 ? Math.max(...input.rosterSeasons) : null
  const referenceSeason = input.lastGameSeason ?? maxRoster

  const retiredAfter = referenceSeason ?? Number.NEGATIVE_INFINITY
  const lastGame = input.lastGameSeason ?? retiredAfter
  const retired = input.transactions.some((t) => t.typeCode === 'RET' && yearOf(t.date) > lastGame)

  if (retired) {
    return {
      status,
      isActive: false,
      referenceSeason,
      seasonsSinceReference:
        referenceSeason === null
          ? null
          : completedSeasonsSince(referenceSeason, input.latestCompletedSeason),
      reason: 'retired',
    }
  }

  if (referenceSeason === null) {
    return {
      status,
      isActive: false,
      referenceSeason: null,
      seasonsSinceReference: null,
      reason: 'no affiliated activity',
    }
  }

  const seasonsSinceReference = completedSeasonsSince(referenceSeason, input.latestCompletedSeason)
  const isActive = seasonsSinceReference < INACTIVITY_THRESHOLD
  const source = input.lastGameSeason !== null ? 'last game' : 'last roster appearance'
  return {
    status,
    isActive,
    referenceSeason,
    seasonsSinceReference,
    reason: `${isActive ? 'active' : 'inactive'}: ${seasonsSinceReference} completed seasons since ${source} in ${referenceSeason}`,
  }
}
