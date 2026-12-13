import type { SupabaseClient } from '@supabase/supabase-js'
import type { LevelSeasonLine, PlayerRow, TeamRow } from './types.ts'

export interface StoredPlayer {
  id: number
  lastGameSeason: number | null
  referenceSeason: number | null
  status: string
  isActive: boolean
}

export interface PlayerStore {
  upsertTeams(rows: TeamRow[]): Promise<void>
  upsertPlayer(row: PlayerRow, lines: LevelSeasonLine[]): Promise<void>
  listStoredPlayers(): Promise<StoredPlayer[]>
  setInactive(ids: number[], reason: string): Promise<void>
}

export interface PlayerStoreOptions {
  batchSize?: number
  maxAttempts?: number
  /** Delay before retry number `attempt` (1-based). Injected so tests do not wait. */
  sleep?: (ms: number) => Promise<void>
}

const DEFAULT_BATCH_SIZE = 500
const DEFAULT_MAX_ATTEMPTS = 3
const PAGE_SIZE = 1000
const FALLBACK_SPORT_ID = 1

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

/** Maps a normalized line to the mlb_player_season_stats columns. */
export function lineToRow(line: LevelSeasonLine) {
  return {
    player_id: line.playerId,
    season: line.season,
    sport_id: line.sportId,
    stat_group: line.statGroup,
    team_id: line.teamId,
    stats: line.stats,
    team_splits: line.teamSplits,
  }
}

/**
 * Writes teams, players and season statistics with the service role client.
 *
 * Write order for one player is: minimal team rows for unknown team ids, the
 * player row, then the statistics lines in chunks. The foreign keys force the
 * player row to exist before its lines, so a failure part way through can leave
 * the player row and some chunks behind. Requirement 7.10 forbids deleting rows,
 * so no rollback is attempted. Instead every write is an idempotent upsert on
 * the table primary key and a failed player throws. The caller records the
 * failure and does not checkpoint the id, so the next run rewrites the player in
 * full and repairs any partial state.
 */
export function createPlayerStore(client: SupabaseClient, opts: PlayerStoreOptions = {}): PlayerStore {
  const batchSize = Math.max(1, opts.batchSize ?? DEFAULT_BATCH_SIZE)
  const maxAttempts = Math.max(1, opts.maxAttempts ?? DEFAULT_MAX_ATTEMPTS)
  const sleep = opts.sleep ?? defaultSleep

  async function withRetry(label: string, op: () => PromiseLike<{ error: { message: string } | null }>) {
    let lastMessage = ''
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const { error } = await op()
        if (!error) return
        lastMessage = error.message
      } catch (e) {
        lastMessage = e instanceof Error ? e.message : String(e)
      }
      if (attempt < maxAttempts) await sleep(250 * 2 ** (attempt - 1))
    }
    throw new Error(`${label} failed after ${maxAttempts} attempts: ${lastMessage}`)
  }

  async function upsertTeams(rows: TeamRow[]) {
    for (const part of chunk(rows, batchSize)) {
      await withRetry('upsert mlb_teams', () =>
        client.from('mlb_teams').upsert(
          part.map((r) => ({ ...r, updated_at: new Date().toISOString() })),
          { onConflict: 'id' },
        ),
      )
    }
  }

  /**
   * Inserts minimal rows for team ids that may not exist yet. Existing rows are
   * left untouched (ignoreDuplicates), so real reference data is never
   * overwritten by a placeholder. The sport id comes from the line that uses the
   * team. A player team without a line uses the sport of the player's newest
   * line, falling back to MLB, because the player row carries no sport id.
   */
  async function ensureTeams(row: PlayerRow, lines: LevelSeasonLine[]) {
    const sportByTeam = new Map<number, number>()
    for (const l of lines) {
      if (l.teamId !== null && !sportByTeam.has(l.teamId)) sportByTeam.set(l.teamId, l.sportId)
    }
    if (row.team_id !== null && !sportByTeam.has(row.team_id)) {
      const newest = [...lines].sort((a, b) => b.season - a.season)[0]
      sportByTeam.set(row.team_id, newest?.sportId ?? FALLBACK_SPORT_ID)
    }
    const minimal = [...sportByTeam].map(([id, sport_id]) => ({ id, sport_id, name: `Team ${id}` }))
    for (const part of chunk(minimal, batchSize)) {
      await withRetry('insert minimal mlb_teams', () =>
        client.from('mlb_teams').upsert(part, { onConflict: 'id', ignoreDuplicates: true }),
      )
    }
  }

  async function upsertPlayer(row: PlayerRow, lines: LevelSeasonLine[]) {
    await ensureTeams(row, lines)
    const now = new Date().toISOString()
    await withRetry(`upsert mlb_players ${row.id}`, () =>
      client
        .from('mlb_players')
        .upsert({ ...row, status_updated_at: now, updated_at: now }, { onConflict: 'id' }),
    )
    for (const part of chunk(lines, batchSize)) {
      await withRetry(`upsert mlb_player_season_stats for player ${row.id}`, () =>
        client
          .from('mlb_player_season_stats')
          .upsert(
            part.map((l) => ({ ...lineToRow(l), updated_at: now })),
            { onConflict: 'player_id,season,sport_id,stat_group' },
          ),
      )
    }
  }

  async function listStoredPlayers(): Promise<StoredPlayer[]> {
    const out: StoredPlayer[] = []
    for (let from = 0; ; from += PAGE_SIZE) {
      const holder: { rows: Array<Record<string, unknown>> } = { rows: [] }
      await withRetry('select mlb_players', async () => {
        const res = await client
          .from('mlb_players')
          .select('id,last_game_season,reference_season,status,is_active')
          .order('id')
          .range(from, from + PAGE_SIZE - 1)
        holder.rows = (res.data as Array<Record<string, unknown>> | null) ?? []
        return res
      })
      const page = holder.rows
      for (const r of page) {
        out.push({
          id: r.id as number,
          lastGameSeason: (r.last_game_season as number | null) ?? null,
          referenceSeason: (r.reference_season as number | null) ?? null,
          status: r.status as string,
          isActive: r.is_active as boolean,
        })
      }
      if (page.length < PAGE_SIZE) return out
    }
  }

  async function setInactive(ids: number[], reason: string) {
    const now = new Date().toISOString()
    for (const part of chunk(ids, batchSize)) {
      await withRetry('update mlb_players inactive', () =>
        client
          .from('mlb_players')
          .update({ is_active: false, status_reason: reason, status_updated_at: now, updated_at: now })
          .in('id', part),
      )
    }
  }

  return { upsertTeams, upsertPlayer, listStoredPlayers, setInactive }
}
