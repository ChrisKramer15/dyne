import {
  getPeople,
  getSeasonDates,
  getYearByYear,
  listFreeAgents,
  listRosterPlayers,
  listTeams,
  listTransactions,
} from './api.ts'
import { buildCandidates, candidateWindow } from './candidates.ts'
import type { CandidateTransaction } from './candidates.ts'
import { computeOptionsHash, openCheckpoint } from './checkpoint.ts'
import type { CheckpointStorage } from './checkpoint.ts'
import { AFFILIATED_SPORT_IDS, isAffiliated } from './levels.ts'
import type { SportId, StatGroup } from './levels.ts'
import type { MlbClient } from './mlbClient.ts'
import { normalizePerson, normalizeSplits, normalizeTeam } from './normalize.ts'
import type { PlayerStore } from './playerStore.ts'
import { deriveStatus } from './status.ts'
import type { StatusTransaction } from './status.ts'
import type {
  LevelSeasonLine,
  LoadFailure,
  LoadSummary,
  PlayerRow,
  PlayerStatus,
  RawFreeAgent,
  RawTransaction,
  TeamRow,
} from './types.ts'

export interface LoadOptions {
  /** Fetch and evaluate but never call the store. */
  dryRun?: boolean
  /** Process only the first N candidates (ascending id). */
  limit?: number
  /** Process only these player ids. */
  playerIds?: number[]
  /** Skip ids completed by a previous run with the same options. */
  resume?: boolean
  /** Players processed at once. Default 4. The client still enforces its own request limits. */
  concurrency?: number
}

export interface LoadDeps {
  client: MlbClient
  store: PlayerStore
  options: LoadOptions
  /** Epoch milliseconds or a Date. */
  now: () => number | Date
  /** Checkpoint storage. Without it, `resume` has no effect and nothing is persisted. */
  checkpoint?: CheckpointStorage
  log?: (message: string) => void
}

export interface PlanEntry {
  group: StatGroup
  sportId: SportId
}

const DEFAULT_CONCURRENCY = 4

/** Every stat group at every affiliated level, regardless of position (Requirements 4.1, 4.2). */
export function buildRequestPlan(): PlanEntry[] {
  const plan: PlanEntry[] = []
  for (const sportId of AFFILIATED_SPORT_IDS) {
    for (const group of ['hitting', 'pitching'] as const) plan.push({ group, sportId })
  }
  return plan
}

function toMs(value: number | Date): number {
  return value instanceof Date ? value.getTime() : value
}

function isoDay(date: string): string {
  return date.slice(0, 10)
}

async function mapPool<T>(items: T[], size: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0
  const workers = Array.from({ length: Math.max(1, Math.min(size, items.length)) }, async () => {
    while (next < items.length) {
      const item = items[next++]
      await fn(item)
    }
  })
  await Promise.all(workers)
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

export async function loadPlayers(deps: LoadDeps): Promise<LoadSummary> {
  const { client, store, options } = deps
  const log = deps.log ?? (() => {})
  const dryRun = options.dryRun === true
  const startMs = toMs(deps.now())
  const today = new Date(startMs).toISOString().slice(0, 10)
  const currentSeason = Number(today.slice(0, 4))

  // 1. Season dates. Failure aborts the run: status cannot be derived without Latest_Completed_Season.
  const currentDates = await getSeasonDates(client, currentSeason)
  const seasonEnd = currentDates.seasonEndDate ?? currentDates.postSeasonEndDate ?? currentDates.regularSeasonEndDate
  if (!seasonEnd) throw new Error(`Season ${currentSeason} has no end date`)
  let latestCompleted = currentSeason
  if (today <= isoDay(seasonEnd)) {
    latestCompleted = currentSeason - 1
    await getSeasonDates(client, latestCompleted)
  }
  const window = candidateWindow(latestCompleted, currentSeason)
  const windowStart = `${window[0]}-01-01`
  const windowEnd = `${currentSeason}-12-31`

  // 2. Teams, for the sport id of every team id.
  const teamRows: TeamRow[] = []
  const teamSportIds = new Map<number, number>()
  for (const sportId of AFFILIATED_SPORT_IDS) {
    for (const raw of await listTeams(client, sportId, currentSeason)) {
      const row = normalizeTeam(raw.sport ? raw : { ...raw, sport: { id: sportId } })
      teamRows.push(row)
      teamSportIds.set(row.id, row.sport_id)
    }
  }

  // 3. Candidate set.
  const rosters: Array<{ season: number; sportId: number; playerIds: number[] }> = []
  for (const season of window) {
    for (const sportId of AFFILIATED_SPORT_IDS) {
      const people = await listRosterPlayers(client, sportId, season)
      rosters.push({ season, sportId, playerIds: people.map((p) => p.id) })
    }
  }
  const freeAgents = await listFreeAgents(client, currentSeason)
  const freeAgentById = new Map<number, RawFreeAgent>()
  for (const fa of freeAgents) freeAgentById.set(fa.player.id, fa)

  const rawTransactions: RawTransaction[] = []
  for (let year = window[0]; year <= currentSeason; year++) {
    rawTransactions.push(...(await listTransactions(client, `${year}-01-01`, `${year}-12-31`)))
  }
  const windowTransactions = rawTransactions.filter((t) => {
    const day = isoDay(t.date)
    return t.person !== undefined && day >= windowStart && day <= windowEnd
  })

  const sportOf = (teamId: number | undefined): number | undefined =>
    teamId === undefined ? undefined : teamSportIds.get(teamId)
  const candidateTransactions: CandidateTransaction[] = windowTransactions.map((t) => ({
    playerId: t.person!.id,
    typeCode: t.typeCode,
    date: t.date,
    toTeamSportId: sportOf(t.toTeam?.id),
    fromTeamSportId: sportOf(t.fromTeam?.id),
  }))
  const transactionsByPlayer = new Map<number, StatusTransaction[]>()
  for (const t of windowTransactions) {
    const list = transactionsByPlayer.get(t.person!.id) ?? []
    list.push({
      typeCode: t.typeCode,
      date: t.date,
      toTeamSportId: sportOf(t.toTeam?.id) ?? sportOf(t.fromTeam?.id),
    })
    transactionsByPlayer.set(t.person!.id, list)
  }

  const { ids: allCandidateIds, rosterSeasonsById } = buildCandidates({
    rosters,
    freeAgentIds: freeAgents.map((f) => f.player.id),
    transactions: candidateTransactions,
  })
  log(`Candidates found: ${allCandidateIds.length}`)

  let selected = allCandidateIds
  if (options.playerIds && options.playerIds.length > 0) {
    selected = [...new Set(options.playerIds)].sort((a, b) => a - b)
  }
  if (options.limit !== undefined) selected = selected.slice(0, Math.max(0, options.limit))

  // Checkpoint. Dry runs write nothing, so they neither read nor save it.
  const optionsHash = computeOptionsHash({
    limit: options.limit,
    playerIds: options.playerIds ? [...new Set(options.playerIds)].sort((a, b) => a - b) : undefined,
    latestCompletedSeason: latestCompleted,
    currentSeason,
  })
  const tracker =
    !dryRun && deps.checkpoint ? await openCheckpoint(deps.checkpoint, optionsHash, options.resume === true) : null
  if (tracker?.mismatch) log('Checkpoint options differ from this run. Ignoring the checkpoint.')
  const todo = tracker ? selected.filter((id) => !tracker.skip.has(id)) : selected
  const skippedResumed = selected.length - todo.length

  if (!dryRun) await store.upsertTeams(teamRows)

  // 4. Per-player work.
  const playersByStatus: Record<PlayerStatus, number> = { signed: 0, free_agent: 0, unaffiliated: 0 }
  const failures: LoadFailure[] = []
  let playersWritten = 0
  let linesWritten = 0
  const plan = buildRequestPlan()

  async function processPlayer(id: number): Promise<void> {
    let row: PlayerRow
    let lines: LevelSeasonLine[]
    try {
      const people = await getPeople(client, [id])
      const raw = people.find((p) => p.id === id)
      if (!raw) throw new Error(`Person ${id} not found`)
      const profile = normalizePerson(raw, teamSportIds)

      lines = []
      for (const { group, sportId } of plan) {
        const splits = await getYearByYear(client, id, group, sportId)
        lines.push(...normalizeSplits(id, group, sportId, splits))
      }

      const lastGameSeason = lines.length > 0 ? Math.max(...lines.map((l) => l.season)) : null
      const fa = freeAgentById.get(id) ?? null
      const faNewTeamId = fa?.newTeam?.id
      const faNewSport = sportOf(faNewTeamId)
      const result = deriveStatus({
        lastGameSeason,
        rosterSeasons: rosterSeasonsById.get(id) ?? [],
        latestCompletedSeason: latestCompleted,
        currentTeamSportId: profile.currentTeamSportId,
        freeAgent: fa
          ? { dateSigned: fa.dateSigned ?? null, newTeamSportId: isAffiliated(faNewSport) ? faNewSport : null }
          : null,
        transactions: transactionsByPlayer.get(id) ?? [],
      })

      // Requirement 6.4: a signed free agent's current team is the new team.
      let teamId = profile.currentTeamId
      if (fa?.dateSigned && result.status === 'signed' && faNewTeamId !== undefined && isAffiliated(faNewSport)) {
        teamId = faNewTeamId
      }

      row = {
        id: profile.id,
        full_name: profile.fullName,
        first_name: profile.firstName,
        last_name: profile.lastName,
        jersey_number: profile.jerseyNumber,
        birth_date: profile.birthDate,
        birth_city: profile.birthCity,
        birth_state: profile.birthState,
        birth_country: profile.birthCountry,
        height: profile.height,
        weight: profile.weight,
        bats: profile.bats,
        throws: profile.throws,
        primary_position_code: profile.primaryPositionCode,
        primary_position: profile.primaryPosition,
        mlb_debut_date: profile.mlbDebutDate,
        draft_year: profile.draftYear,
        team_id: teamId,
        source_active: profile.sourceActive,
        status: result.status,
        is_active: result.isActive,
        last_game_season: lastGameSeason,
        reference_season: result.referenceSeason,
        status_reason: result.reason,
      }
    } catch (e) {
      // Any failed request means nothing is written for this player.
      failures.push({ playerId: id, error: errorMessage(e) })
      return
    }

    try {
      if (!dryRun) await store.upsertPlayer(row, lines)
    } catch (e) {
      failures.push({ playerId: id, error: errorMessage(e) })
      return
    }
    playersWritten++
    linesWritten += lines.length
    playersByStatus[row.status]++
    if (tracker) await tracker.markCompleted(id)
  }

  try {
    await mapPool(todo, options.concurrency ?? DEFAULT_CONCURRENCY, processPlayer)
  } finally {
    if (tracker) await tracker.flush()
  }

  // 5. Re-evaluate stored players outside the candidate set. Rows are never deleted.
  let markedInactive = 0
  if (!dryRun) {
    const candidateSet = new Set(allCandidateIds)
    const byReason = new Map<string, number[]>()
    for (const stored of await store.listStoredPlayers()) {
      if (!stored.isActive || candidateSet.has(stored.id)) continue
      const result = deriveStatus({
        lastGameSeason: stored.lastGameSeason,
        rosterSeasons: stored.referenceSeason !== null ? [stored.referenceSeason] : [],
        latestCompletedSeason: latestCompleted,
        currentTeamSportId: null,
        freeAgent: null,
        transactions: transactionsByPlayer.get(stored.id) ?? [],
      })
      if (result.isActive) continue
      const ids = byReason.get(result.reason) ?? []
      ids.push(stored.id)
      byReason.set(result.reason, ids)
    }
    for (const [reason, ids] of byReason) {
      await store.setInactive(ids, reason)
      markedInactive += ids.length
    }
  }

  return {
    candidates: selected.length,
    skippedResumed,
    playersWritten,
    linesWritten,
    playersByStatus,
    markedInactive,
    failures: failures.sort((a, b) => a.playerId - b.playerId),
    elapsedMs: toMs(deps.now()) - startMs,
    dryRun,
  }
}
