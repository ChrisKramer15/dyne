import type { SupabaseClient } from '@supabase/supabase-js'
import { withTimeout } from '../../auth/authService'

export interface Player {
  id: number
  firstName: string
  lastName: string
  position: string | null
  age: number | null
  currentTeam: string | null
  currentOrg: string | null
  bats: string | null
  throws: string | null
  birthDate: string | null
  birthCity: string | null
  birthStateProvince: string | null
  birthCountry: string | null
  height: string | null
  weight: number | null
  active: boolean
  mlbDebutDate: string | null
  status: string | null
  lastSeasonSeen: number | null
  lastLevelSeen: string | null
  headshotUrl: string | null
}

/** Empty string means "any". */
export interface PlayerFilters {
  name: string
  org: string
  level: string
  position: string
}

export const EMPTY_FILTERS: PlayerFilters = { name: '', org: '', level: '', position: '' }

/** Highest level first. Matches mlb_players.last_level_seen. */
export const LEVELS = ['MLB', 'AAA', 'AA', 'High-A', 'Single-A', 'Rookie'] as const

/** Matches mlb_players.position. */
export const POSITIONS = ['P', 'C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF', 'OF', 'IF', 'DH', 'TWP', 'UT', 'X'] as const

export type LoadPlayersResult =
  | { ok: true; players: Player[]; total: number }
  | { ok: false; reason: string }

export type LoadOrgsResult = { ok: true; orgs: string[] } | { ok: false; reason: string }

export interface PlayerLoader {
  /** One page of players matching the filters, ordered by name (zero-based page). Never rejects. */
  loadPage(page: number, perPage: number, filters: PlayerFilters): Promise<LoadPlayersResult>
  /** Every organization that has at least one player, sorted. Never rejects. */
  loadOrgs(): Promise<LoadOrgsResult>
}

export const PLAYERS_LOAD_FAILURE_MESSAGE = 'Players could not be loaded.'

interface PlayerRow {
  id: number
  first_name: string
  last_name: string
  position: string | null
  age: number | null
  current_team: string | null
  current_org: string | null
  bats: string | null
  throws: string | null
  birth_date: string | null
  birth_city: string | null
  birth_state_province: string | null
  birth_country: string | null
  height: string | null
  weight: number | null
  active: boolean
  mlb_debut_date: string | null
  status: string | null
  last_season_seen: number | null
  last_level_seen: string | null
  headshot_url: string | null
}

function toPlayer(r: PlayerRow): Player {
  return {
    id: r.id,
    firstName: r.first_name,
    lastName: r.last_name,
    position: r.position,
    age: r.age,
    currentTeam: r.current_team,
    currentOrg: r.current_org,
    bats: r.bats,
    throws: r.throws,
    birthDate: r.birth_date,
    birthCity: r.birth_city,
    birthStateProvince: r.birth_state_province,
    birthCountry: r.birth_country,
    height: r.height,
    weight: r.weight,
    active: r.active,
    mlbDebutDate: r.mlb_debut_date,
    status: r.status,
    lastSeasonSeen: r.last_season_seen,
    lastLevelSeen: r.last_level_seen,
    headshotUrl: r.headshot_url,
  }
}

/**
 * Words to search for in a name. Characters that are special inside a PostgREST
 * or() filter or an ilike pattern are dropped, so user input cannot change the
 * shape of the filter.
 */
export function nameTokens(name: string): string[] {
  return name
    .replace(/[,()"\\*%_]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 0)
}

export function createPlayerLoader(client: SupabaseClient): PlayerLoader {
  return {
    async loadPage(page, perPage, filters) {
      try {
        const from = page * perPage
        let query = client.from('mlb_player_table').select('*', { count: 'exact' })
        // Every word must match the first or last name, so "mike trout" and "trout mike" both work.
        for (const t of nameTokens(filters.name)) {
          query = query.or(`first_name.ilike.*${t}*,last_name.ilike.*${t}*`)
        }
        if (filters.org) query = query.eq('current_org', filters.org)
        if (filters.level) query = query.eq('last_level_seen', filters.level)
        if (filters.position) query = query.eq('position', filters.position)
        const { data, error, count } = await withTimeout(
          Promise.resolve(
            query
              .order('last_name')
              .order('first_name')
              .order('id')
              .range(from, from + perPage - 1),
          ),
        )
        if (error) return { ok: false, reason: PLAYERS_LOAD_FAILURE_MESSAGE }
        const players = ((data ?? []) as PlayerRow[]).map(toPlayer)
        return { ok: true, players, total: count ?? players.length }
      } catch {
        return { ok: false, reason: PLAYERS_LOAD_FAILURE_MESSAGE }
      }
    },
    async loadOrgs() {
      try {
        const { data, error } = await withTimeout(
          Promise.resolve(client.from('mlb_player_orgs').select('org').order('org').limit(1000)),
        )
        if (error) return { ok: false, reason: PLAYERS_LOAD_FAILURE_MESSAGE }
        return { ok: true, orgs: ((data ?? []) as { org: string }[]).map((r) => r.org) }
      } catch {
        return { ok: false, reason: PLAYERS_LOAD_FAILURE_MESSAGE }
      }
    },
  }
}

let instance: PlayerLoader | null = null

/** App-wide loader; the Supabase client is imported on first use so importing needs no env vars. */
export function getDefaultPlayerLoader(): PlayerLoader {
  instance ??= {
    async loadPage(page, perPage, filters) {
      try {
        const { supabase } = await import('../../supabase')
        return await createPlayerLoader(supabase).loadPage(page, perPage, filters)
      } catch {
        return { ok: false, reason: PLAYERS_LOAD_FAILURE_MESSAGE }
      }
    },
    async loadOrgs() {
      try {
        const { supabase } = await import('../../supabase')
        return await createPlayerLoader(supabase).loadOrgs()
      } catch {
        return { ok: false, reason: PLAYERS_LOAD_FAILURE_MESSAGE }
      }
    },
  }
  return instance
}
