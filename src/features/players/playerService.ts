import type { SupabaseClient } from '@supabase/supabase-js'
import { withTimeout } from '../../auth/authService'
import { columnsFor, parseNumberFilter, statPresenceKey, type StatView } from './playerColumns'
import type { Cell, MlbTeam, PlayerRow, StatGroup, StatLine, StatValue } from './playerData'

export type Result<T> = ({ ok: true } & T) | { ok: false; reason: string }

export interface SortState {
  /** Key of one of the table's columns. */
  key: string
  direction: 'asc' | 'desc'
}

export interface PlayerQuery {
  view: StatView
  /** Filter text by column key; empty or missing means no filter on that column. */
  filters: Readonly<Record<string, string>>
  /** Null sorts by name. */
  sort: SortState | null
}

export interface PlayerService {
  /** Every team at every level, for the organization filter and team names. */
  loadTeams(): Promise<Result<{ teams: MlbTeam[] }>>
  /** One page (zero-based) of the player table, plus the total match count. */
  searchPlayers(query: PlayerQuery, page: number, pageSize: number): Promise<Result<{ rows: PlayerRow[]; total: number }>>
  /** Complete stat lines for the given players. */
  loadStats(playerIds: readonly number[]): Promise<Result<{ lines: StatLine[] }>>
}

export const PLAYERS_LOAD_FAILURE = 'Players could not be loaded.'
export const STATS_LOAD_FAILURE = 'Stats could not be loaded.'

const TABLE = 'mlb_player_table'
const MAX_TERMS = 5
const TEAM_COLUMNS = 'id, name, abbreviation, sport_id, sport_name, parent_org_id'

interface TeamRow {
  id: number
  name: string
  abbreviation: string | null
  sport_id: number
  sport_name: string | null
  parent_org_id: number | null
}

interface StatRow {
  player_id: number
  season: number
  sport_id: number
  stat_group: StatGroup
  team_id: number | null
  stats: Record<string, unknown> | null
}

export function toTeam(r: TeamRow): MlbTeam {
  return {
    id: r.id,
    name: r.name,
    abbreviation: r.abbreviation,
    sportId: r.sport_id,
    sportName: r.sport_name,
    parentOrgId: r.parent_org_id,
  }
}

/** Keeps only string and number stats; the jsonb column could hold anything. */
function toStatLine(r: StatRow): StatLine {
  const stats: Record<string, StatValue> = {}
  for (const [k, v] of Object.entries(r.stats ?? {})) {
    if (typeof v === 'string' || typeof v === 'number') stats[k] = v
  }
  return { playerId: r.player_id, season: r.season, sportId: r.sport_id, group: r.stat_group, teamId: r.team_id, stats }
}

/** Escapes LIKE wildcards so user text is matched literally. */
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, '\\$&')
}

/** The words of a search box: whitespace separated, empty ones dropped, capped. */
export function searchTerms(query: string): string[] {
  return query.trim().split(/\s+/).filter(Boolean).slice(0, MAX_TERMS)
}

/**
 * Only keys from the column definitions ever reach the query, so user input
 * can choose a column to sort or filter by but never name an arbitrary one.
 */
export function createPlayerService(client: SupabaseClient): PlayerService {
  return {
    async loadTeams() {
      try {
        const { data, error } = await withTimeout(
          Promise.resolve(client.from('mlb_teams').select(TEAM_COLUMNS).order('name')),
        )
        if (error) return { ok: false, reason: PLAYERS_LOAD_FAILURE }
        return { ok: true, teams: ((data ?? []) as unknown as TeamRow[]).map(toTeam) }
      } catch {
        return { ok: false, reason: PLAYERS_LOAD_FAILURE }
      }
    },

    async searchPlayers(query, page, pageSize) {
      try {
        const columns = columnsFor(query.view)
        const selected = new Set(['id', 'full_name', 'last_name', 'first_name', ...columns.map((c) => c.key)])
        let q = client.from(TABLE).select([...selected].join(', '), { count: 'exact' })

        // Hitting and pitching views list only players who have that kind of stat line.
        const presence = statPresenceKey(query.view)
        if (presence) q = q.not(presence, 'is', null)

        for (const col of columns) {
          const text = query.filters[col.key]?.trim()
          if (!text) continue
          const target = col.filterKey ?? col.key
          if (col.kind === 'text') {
            for (const term of searchTerms(text)) q = q.ilike(target, `%${escapeLike(term)}%`)
          } else if (col.kind === 'select') {
            q = q.eq(target, text)
          } else {
            // An invalid number filter is ignored; the UI flags it.
            for (const c of parseNumberFilter(text) ?? []) {
              if (c.op === 'eq') q = q.eq(target, c.value)
              else if (c.op === 'gt') q = q.gt(target, c.value)
              else if (c.op === 'gte') q = q.gte(target, c.value)
              else if (c.op === 'lt') q = q.lt(target, c.value)
              else q = q.lte(target, c.value)
            }
          }
        }

        const sortCol = query.sort ? columns.find((c) => c.key === query.sort?.key) : undefined
        const ascending = query.sort?.direction !== 'desc'
        const orderKeys = sortCol ? (sortCol.sortKeys ?? [sortCol.key]) : ['last_name', 'first_name']
        // Nulls last in both directions, so players without a value never lead the table.
        for (const key of orderKeys) q = q.order(key, { ascending, nullsFirst: false })
        for (const key of ['last_name', 'first_name', 'id']) {
          if (!orderKeys.includes(key)) q = q.order(key, { ascending: true })
        }

        const from = page * pageSize
        const { data, error, count } = await withTimeout(Promise.resolve(q.range(from, from + pageSize - 1)))
        if (error) return { ok: false, reason: PLAYERS_LOAD_FAILURE }
        const rows = ((data ?? []) as unknown as Record<string, Cell>[]).map<PlayerRow>((r) => ({
          id: Number(r.id),
          fullName: String(r.full_name),
          cells: r,
        }))
        return { ok: true, rows, total: count ?? rows.length }
      } catch {
        return { ok: false, reason: PLAYERS_LOAD_FAILURE }
      }
    },

    async loadStats(playerIds) {
      if (playerIds.length === 0) return { ok: true, lines: [] }
      try {
        const { data, error } = await withTimeout(
          Promise.resolve(
            client
              .from('mlb_player_season_stats')
              .select('player_id, season, sport_id, stat_group, team_id, stats')
              .in('player_id', [...playerIds]),
          ),
        )
        if (error) return { ok: false, reason: STATS_LOAD_FAILURE }
        return { ok: true, lines: ((data ?? []) as unknown as StatRow[]).map(toStatLine) }
      } catch {
        return { ok: false, reason: STATS_LOAD_FAILURE }
      }
    },
  }
}

let instance: PlayerService | null = null

/** App-wide service; the Supabase client is imported on first use so importing needs no env vars. */
export function getDefaultPlayerService(): PlayerService {
  instance ??= {
    async loadTeams() {
      try {
        const { supabase } = await import('../../supabase')
        return await createPlayerService(supabase).loadTeams()
      } catch {
        return { ok: false, reason: PLAYERS_LOAD_FAILURE }
      }
    },
    async searchPlayers(query, page, pageSize) {
      try {
        const { supabase } = await import('../../supabase')
        return await createPlayerService(supabase).searchPlayers(query, page, pageSize)
      } catch {
        return { ok: false, reason: PLAYERS_LOAD_FAILURE }
      }
    },
    async loadStats(playerIds) {
      try {
        const { supabase } = await import('../../supabase')
        return await createPlayerService(supabase).loadStats(playerIds)
      } catch {
        return { ok: false, reason: STATS_LOAD_FAILURE }
      }
    },
  }
  return instance
}
