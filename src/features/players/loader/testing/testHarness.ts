/**
 * Shared test helpers for the orchestrator (`loadPlayers`) tests.
 *
 * - `createFakeMlbClient(world)`: an `MlbClient` that serves canned responses for the endpoints
 *   the loader calls, from a plain `FakeWorld` description. Supports failure injection.
 * - `createInMemoryPlayerStore()`: a `PlayerStore` that keeps rows in maps keyed by primary key
 *   (upsert semantics, never deletes) and exposes `snapshot()` for comparisons.
 * - `createInMemoryCheckpointStorage()`: a `CheckpointStorage` held in memory.
 * - `FIXED_NOW`: a fixed clock value for `LoadDeps.now`.
 *
 * Not imported by production code.
 */
import type { CheckpointData, CheckpointStorage } from '../checkpoint.ts'
import type { PlayerStore, StoredPlayer } from '../playerStore.ts'
import type { MlbClient } from '../mlbClient.ts'
import type {
  LevelSeasonLine,
  PlayerRow,
  RawFreeAgent,
  RawPerson,
  RawSplit,
  RawTeam,
  RawTransaction,
  TeamRow,
} from '../types.ts'

/** 2026-03-01T00:00:00Z. With the default fake seasons, the latest completed season is 2025. */
export const FIXED_NOW = Date.UTC(2026, 2, 1)

export interface FakeWorld {
  /** Teams keyed by sport id. Defaults to none. */
  teams?: Record<number, RawTeam[]>
  /** Roster list entries keyed by `${sportId}:${season}`. */
  rosters?: Record<string, RawPerson[]>
  /** Profiles by player id. */
  people?: Record<number, RawPerson>
  /** Splits keyed by `${playerId}:${group}:${sportId}`. Missing keys give no splits. */
  splits?: Record<string, RawSplit[]>
  freeAgents?: RawFreeAgent[]
  transactions?: RawTransaction[]
  /** Season ids that have dates. Defaults to 2024..2027. Dates make a season end on Oct 31. */
  seasons?: number[]
}

export interface FakeClientHandle {
  client: MlbClient
  /** Every request made, as `path?query` strings in call order. */
  requests: string[]
  /** Makes any request whose `path?query` string contains `substring` throw. */
  failOn(substring: string): void
}

function key(path: string, query?: Record<string, string | number>): string {
  const q = query
    ? Object.entries(query)
        .map(([k, v]) => `${k}=${v}`)
        .join('&')
    : ''
  return q ? `${path}?${q}` : path
}

/** Fake `MlbClient` that routes by path to the canned `world`. */
export function createFakeMlbClient(world: FakeWorld): FakeClientHandle {
  const requests: string[] = []
  const failing: string[] = []
  const seasons = world.seasons ?? [2024, 2025, 2026, 2027]

  async function getJson<T>(path: string, query: Record<string, string | number> = {}): Promise<T> {
    const full = key(path, query)
    requests.push(full)
    if (failing.some((s) => full.includes(s))) throw new Error(`injected failure: ${full}`)

    let body: unknown
    if (path === '/api/v1/seasons') {
      const season = Number(query.season)
      body = {
        seasons: seasons.includes(season)
          ? [{ seasonId: String(season), seasonEndDate: `${season}-10-31` }]
          : [],
      }
    } else if (path === '/api/v1/teams') {
      body = { teams: world.teams?.[Number(query.sportId)] ?? [] }
    } else if (/^\/api\/v1\/sports\/\d+\/players$/.test(path)) {
      const sportId = path.split('/')[4]
      body = { people: world.rosters?.[`${sportId}:${query.season}`] ?? [] }
    } else if (path === '/api/v1/people') {
      const ids = String(query.personIds).split(',').map(Number)
      body = { people: ids.flatMap((id) => (world.people?.[id] ? [world.people[id]] : [])) }
    } else if (/^\/api\/v1\/people\/\d+\/stats$/.test(path)) {
      const id = path.split('/')[4]
      const splits = world.splits?.[`${id}:${query.group}:${query.sportId}`] ?? []
      body = { stats: splits.length > 0 ? [{ splits }] : [] }
    } else if (path === '/api/v1/people/freeAgents') {
      body = { freeAgents: world.freeAgents ?? [] }
    } else if (path === '/api/v1/transactions') {
      const start = String(query.startDate)
      const end = String(query.endDate)
      body = {
        transactions: (world.transactions ?? []).filter((t) => t.date >= start && t.date <= end),
      }
    } else {
      throw new Error(`FakeMlbClient: unhandled path ${path}`)
    }
    // Deep copy so the loader can never mutate the canned world.
    return JSON.parse(JSON.stringify(body)) as T
  }

  return { client: { getJson }, requests, failOn: (s) => void failing.push(s) }
}

export interface StoredLine {
  player_id: number
  season: number
  sport_id: number
  stat_group: string
  team_id: number | null
  stats: Record<string, unknown>
  team_splits: LevelSeasonLine['teamSplits']
}

export interface StoreSnapshot {
  teams: TeamRow[]
  players: PlayerRow[]
  lines: StoredLine[]
}

export interface InMemoryPlayerStore extends PlayerStore {
  /** Deep-copied rows, each table sorted by primary key. */
  snapshot(): StoreSnapshot
  /** Number of calls to `upsertPlayer`. */
  readonly upsertPlayerCalls: number
  /** Players whose `upsertPlayer` throws. */
  failPlayers: Set<number>
}

/** In-memory `PlayerStore` with upsert-by-primary-key semantics. Rows are never deleted. */
export function createInMemoryPlayerStore(): InMemoryPlayerStore {
  const teams = new Map<number, TeamRow>()
  const players = new Map<number, PlayerRow>()
  const lines = new Map<string, StoredLine>()
  let upsertPlayerCalls = 0
  const failPlayers = new Set<number>()

  const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T

  return {
    failPlayers,
    get upsertPlayerCalls() {
      return upsertPlayerCalls
    },
    async upsertTeams(rows) {
      for (const r of rows) teams.set(r.id, copy(r))
    },
    async upsertPlayer(row, newLines) {
      upsertPlayerCalls++
      if (failPlayers.has(row.id)) throw new Error(`injected store failure: ${row.id}`)
      players.set(row.id, copy(row))
      for (const l of newLines) {
        lines.set(`${l.playerId}|${l.season}|${l.sportId}|${l.statGroup}`, {
          player_id: l.playerId,
          season: l.season,
          sport_id: l.sportId,
          stat_group: l.statGroup,
          team_id: l.teamId,
          stats: copy(l.stats),
          team_splits: copy(l.teamSplits),
        })
      }
    },
    async listStoredPlayers(): Promise<StoredPlayer[]> {
      return [...players.values()].map((p) => ({
        id: p.id,
        lastGameSeason: p.last_game_season,
        referenceSeason: p.reference_season,
        status: p.status,
        isActive: p.is_active,
      }))
    },
    async setInactive(ids, reason) {
      for (const id of ids) {
        const p = players.get(id)
        if (p) players.set(id, { ...p, is_active: false, status_reason: reason })
      }
    },
    snapshot() {
      return {
        teams: [...teams.values()].sort((a, b) => a.id - b.id).map(copy),
        players: [...players.values()].sort((a, b) => a.id - b.id).map(copy),
        lines: [...lines.entries()]
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
          .map(([, v]) => copy(v)),
      }
    },
  }
}

export interface InMemoryCheckpointStorage extends CheckpointStorage {
  /** Current stored data, or null. */
  readonly data: CheckpointData | null
}

/** `CheckpointStorage` held in memory. Optionally seeded. */
export function createInMemoryCheckpointStorage(initial: CheckpointData | null = null): InMemoryCheckpointStorage {
  let data = initial
  return {
    get data() {
      return data
    },
    async read() {
      return data ? JSON.parse(JSON.stringify(data)) : null
    },
    async write(next) {
      data = JSON.parse(JSON.stringify(next))
    },
  }
}

/** Convenience builders for canned data. */
export function person(id: number, extra: Partial<RawPerson> = {}): RawPerson {
  return { id, fullName: `Player ${id}`, active: true, ...extra }
}

export function split(season: number, sportId: number, stat: Record<string, unknown>, teamId?: number): RawSplit {
  return {
    season: String(season),
    stat,
    sport: { id: sportId },
    ...(teamId !== undefined ? { team: { id: teamId } } : {}),
  }
}
