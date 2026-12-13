import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createPlayerStore } from './playerStore.ts'
import type { LevelSeasonLine, PlayerRow, TeamRow } from './types.ts'

interface Call {
  table: string
  rows: Array<Record<string, unknown>>
  options: { onConflict?: string; ignoreDuplicates?: boolean } | undefined
}

/** Fake client recording upserts. `failures` maps a 0-based call index to a number of times it fails. */
function fakeClient(failOn: (call: Call, attempt: number) => boolean = () => false) {
  const calls: Call[] = []
  const attempts = new Map<string, number>()
  const client = {
    from(table: string) {
      return {
        upsert(
          input: Record<string, unknown> | Array<Record<string, unknown>>,
          options?: Call['options'],
        ) {
          const rows = Array.isArray(input) ? input : [input]
          const call: Call = { table, rows, options }
          const key = `${table}:${JSON.stringify(rows.map((r) => r.id ?? r.season))}`
          const attempt = (attempts.get(key) ?? 0) + 1
          attempts.set(key, attempt)
          calls.push(call)
          return Promise.resolve({ error: failOn(call, attempt) ? { message: 'boom' } : null })
        },
      }
    },
  } as unknown as SupabaseClient
  return { client, calls }
}

const noSleep = () => Promise.resolve()

function team(id: number): TeamRow {
  return {
    id,
    sport_id: 1,
    name: `T${id}`,
    abbreviation: null,
    league_name: null,
    division_name: null,
    parent_org_id: null,
  }
}

function player(id: number, teamId: number | null): PlayerRow {
  return {
    id,
    full_name: 'P',
    first_name: null,
    last_name: null,
    jersey_number: null,
    birth_date: null,
    birth_city: null,
    birth_state: null,
    birth_country: null,
    height: null,
    weight: null,
    bats: null,
    throws: null,
    primary_position_code: null,
    primary_position: null,
    mlb_debut_date: null,
    draft_year: null,
    team_id: teamId,
    source_active: null,
    status: 'signed',
    is_active: true,
    last_game_season: 2025,
    reference_season: 2025,
    status_reason: null,
  }
}

function line(season: number, teamId: number | null, sportId: 1 | 11 = 1): LevelSeasonLine {
  return {
    playerId: 7,
    season,
    sportId,
    statGroup: 'hitting',
    teamId,
    stats: { gamesPlayed: 1 },
    teamSplits: null,
  }
}

describe('createPlayerStore', () => {
  it('writes teams, then players, then stats', async () => {
    const { client, calls } = fakeClient()
    const store = createPlayerStore(client, { sleep: noSleep })
    await store.upsertTeams([team(1)])
    await store.upsertPlayer(player(7, 1), [line(2024, 1), line(2025, 1)])
    expect(calls.map((c) => c.table)).toEqual([
      'mlb_teams',
      'mlb_teams',
      'mlb_players',
      'mlb_player_season_stats',
    ])
  })

  it('chunks stat lines at batchSize', async () => {
    const { client, calls } = fakeClient()
    const store = createPlayerStore(client, { batchSize: 2, sleep: noSleep })
    await store.upsertPlayer(player(7, 1), [1, 2, 3, 4, 5].map((s) => line(2020 + s, 1)))
    const stats = calls.filter((c) => c.table === 'mlb_player_season_stats')
    expect(stats.map((c) => c.rows.length)).toEqual([2, 2, 1])
  })

  it('chunks team rows at batchSize', async () => {
    const { client, calls } = fakeClient()
    const store = createPlayerStore(client, { batchSize: 2, sleep: noSleep })
    await store.upsertTeams([team(1), team(2), team(3)])
    expect(calls.map((c) => c.rows.length)).toEqual([2, 1])
  })

  it('retries a failed chunk and succeeds', async () => {
    const { client, calls } = fakeClient((c, attempt) => c.table === 'mlb_player_season_stats' && attempt < 3)
    const store = createPlayerStore(client, { sleep: noSleep })
    await store.upsertPlayer(player(7, 1), [line(2025, 1)])
    expect(calls.filter((c) => c.table === 'mlb_player_season_stats')).toHaveLength(3)
  })

  it('throws after maxAttempts and writes no later chunks', async () => {
    const { client, calls } = fakeClient((c) => c.table === 'mlb_players')
    const store = createPlayerStore(client, { maxAttempts: 2, sleep: noSleep })
    await expect(store.upsertPlayer(player(7, 1), [line(2025, 1)])).rejects.toThrow(/after 2 attempts/)
    expect(calls.filter((c) => c.table === 'mlb_players')).toHaveLength(2)
    expect(calls.some((c) => c.table === 'mlb_player_season_stats')).toBe(false)
  })

  it('uses the table primary key as the conflict target', async () => {
    const { client, calls } = fakeClient()
    const store = createPlayerStore(client, { sleep: noSleep })
    await store.upsertTeams([team(1)])
    await store.upsertPlayer(player(7, 1), [line(2025, 1)])
    const key = (table: string, ignore?: boolean) =>
      calls.find((c) => c.table === table && c.options?.ignoreDuplicates === ignore)?.options?.onConflict
    expect(key('mlb_teams', undefined)).toBe('id')
    expect(key('mlb_players')).toBe('id')
    expect(key('mlb_player_season_stats')).toBe('player_id,season,sport_id,stat_group')
  })

  it('creates minimal team rows with ignoreDuplicates for team ids used by lines and the player', async () => {
    const { client, calls } = fakeClient()
    const store = createPlayerStore(client, { sleep: noSleep })
    await store.upsertPlayer(player(7, 9), [line(2025, 5, 11), line(2024, 5, 11), line(2023, null)])
    const minimal = calls[0]
    expect(minimal.table).toBe('mlb_teams')
    expect(minimal.options).toEqual({ onConflict: 'id', ignoreDuplicates: true })
    expect(minimal.rows).toEqual([
      { id: 5, sport_id: 11, name: 'Team 5' },
      { id: 9, sport_id: 11, name: 'Team 9' },
    ])
  })
})
