import { describe, expect, it } from 'vitest'
import { createSqlEmitterStore, partFileName } from './sqlEmitter.ts'
import type { LevelSeasonLine, PlayerRow, TeamRow } from './types.ts'

const team = (id: number, parent: number | null = null): TeamRow => ({
  id,
  sport_id: 1,
  name: `Team ${id}`,
  abbreviation: 'TM',
  league_name: null,
  division_name: null,
  parent_org_id: parent,
})

const player = (id: number, teamId: number | null = null): PlayerRow => ({
  id,
  full_name: `Player ${id}`,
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
  last_game_season: null,
  reference_season: null,
  status_reason: null,
})

const line = (playerId: number, season: number, teamId: number | null): LevelSeasonLine => ({
  playerId,
  season,
  sportId: 1,
  statGroup: 'hitting',
  teamId,
  stats: { hr: 1 },
  teamSplits: null,
})

const statementStarts = (sql: string) => sql.split('\n').filter((l) => /^(begin;|commit;|insert into )/.test(l))

describe('sqlEmitter', () => {
  it('orders statements: begin, full teams, minimal teams, players, lines, commit', async () => {
    const store = createSqlEmitterStore()
    await store.upsertTeams([team(1)])
    await store.upsertPlayer(player(10, 2), [line(10, 2024, 3)])
    const starts = statementStarts(store.toSql())
    expect(starts).toHaveLength(6)
    expect(starts[0]).toBe('begin;')
    expect(starts[1]).toMatch(/^insert into public\.mlb_teams \(id, sport_id, name, abbreviation/)
    expect(starts[2]).toMatch(/^insert into public\.mlb_teams \(id, sport_id, name\)/)
    expect(starts[3]).toMatch(/^insert into public\.mlb_players /)
    expect(starts[4]).toMatch(/^insert into public\.mlb_player_season_stats /)
    expect(starts[5]).toBe('commit;')
  })

  it('uses the four conflict clauses', async () => {
    const store = createSqlEmitterStore()
    await store.upsertTeams([team(1)])
    await store.upsertPlayer(player(10, null), [line(10, 2024, 3)])
    const sql = store.toSql()
    expect(sql).toMatch(/on conflict \(id\) do update set sport_id = excluded\.sport_id, name = excluded\.name, abbreviation/)
    expect(sql).toContain('on conflict (id) do nothing;')
    expect(sql).toMatch(/on conflict \(id\) do update set full_name = excluded\.full_name/)
    expect(sql).toMatch(/on conflict \(player_id, season, sport_id, stat_group\) do update set team_id = excluded\.team_id/)
  })

  it('splits more than 500 rows into chunks of 500', async () => {
    const store = createSqlEmitterStore()
    await store.upsertTeams(Array.from({ length: 1001 }, (_, i) => team(i + 1)))
    const teamInserts = statementStarts(store.toSql()).filter((s) => s.startsWith('insert into public.mlb_teams'))
    expect(teamInserts).toHaveLength(3)
    const sql = store.toSql()
    const rowCounts = sql
      .split('insert into ')
      .slice(1)
      .map((s) => s.split('\n').filter((l) => l.startsWith('  (')).length)
    expect(rowCounts).toEqual([500, 500, 1])
  })

  it('setInactive emits nothing', async () => {
    const store = createSqlEmitterStore()
    await store.upsertPlayer(player(10), [])
    const before = store.toSql()
    await store.setInactive([10], 'x')
    expect(store.toSql()).toBe(before)
  })

  it('toSqlParts splits into self-contained transactions: teams and players first, lines after, under the limit', async () => {
    const store = createSqlEmitterStore()
    await store.upsertTeams([team(1)])
    for (let id = 10; id < 40; id++) {
      await store.upsertPlayer(player(id, 1), [line(id, 2023, 1), line(id, 2024, 1)])
    }
    const max = 3000
    const parts = store.toSqlParts(max)
    expect(parts.length).toBeGreaterThan(2)
    for (const p of parts) {
      expect(new TextEncoder().encode(p).length).toBeLessThanOrEqual(max)
      expect(p.startsWith('begin;\n')).toBe(true)
      expect(p.endsWith('commit;\n')).toBe(true)
    }
    const kinds = parts.map((p) => (p.includes('into public.mlb_player_season_stats') ? 'lines' : 'base'))
    expect(kinds[0]).toBe('base')
    expect(kinds.indexOf('lines')).toBeGreaterThan(0)
    expect(kinds.slice(kinds.indexOf('lines')).every((k) => k === 'lines')).toBe(true)
    // Same statements, nothing lost: row count over all parts equals the single script.
    const rows = (sql: string) => (sql.match(/^ {2}\(/gm) ?? []).length
    expect(parts.reduce((n, p) => n + rows(p), 0)).toBe(rows(store.toSql()))
  })

  it('partFileName numbers parts next to the base name', () => {
    expect(partFileName('load-200.sql', 2)).toBe('load-200-part2.sql')
    expect(partFileName('out', 1)).toBe('out-part1.sql')
  })
})
