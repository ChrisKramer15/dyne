import { describe, it, expect, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createPlayerService, escapeLike, searchTerms, type PlayerQuery } from './playerService'

/** A chainable stand-in for a PostgREST query that records every call and resolves to `result`. */
function fakeClient(result: { data: unknown; error: unknown; count?: number | null }) {
  const calls: [string, unknown[]][] = []
  const builder: Record<string, unknown> = {
    then: (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve),
  }
  for (const m of ['select', 'ilike', 'eq', 'gt', 'gte', 'lt', 'lte', 'not', 'in', 'order', 'range']) {
    builder[m] = (...args: unknown[]) => {
      calls.push([m, args])
      return builder
    }
  }
  const from = vi.fn((table: string) => {
    calls.push(['from', [table]])
    return builder
  })
  return { client: { from } as unknown as SupabaseClient, calls }
}

const base: PlayerQuery = { view: 'hitting', filters: {}, sort: null }
const orderCalls = (calls: [string, unknown[]][]) =>
  calls.filter(([m]) => m === 'order').map(([, a]) => [a[0], (a[1] as { ascending: boolean }).ascending])

describe('escapeLike / searchTerms', () => {
  it('escapes LIKE wildcards and backslashes', () => {
    expect(escapeLike('50%_off\\')).toBe('50\\%\\_off\\\\')
  })
  it('splits on whitespace, drops empties and caps the number of words', () => {
    expect(searchTerms('  aaron   judge ')).toEqual(['aaron', 'judge'])
    expect(searchTerms('   ')).toEqual([])
    expect(searchTerms('a b c d e f g')).toHaveLength(5)
  })
})

describe('searchPlayers', () => {
  it('queries the player table view, maps rows and pages with range()', async () => {
    const row = { id: 7, full_name: 'Aaron Judge', hit_hr: 53 }
    const { client, calls } = fakeClient({ data: [row], error: null, count: 4600 })
    const res = await createPlayerService(client).searchPlayers(base, 2, 50)
    expect(calls[0]).toEqual(['from', ['mlb_player_table']])
    expect(res).toMatchObject({ ok: true, total: 4600 })
    if (res.ok) expect(res.rows[0]).toEqual({ id: 7, fullName: 'Aaron Judge', cells: row })
    expect(calls).toContainEqual(['range', [100, 149]])
  })

  it('selects only the columns of the current view', async () => {
    const { client, calls } = fakeClient({ data: [], error: null, count: 0 })
    await createPlayerService(client).searchPlayers(base, 0, 50)
    const select = calls.find(([m]) => m === 'select')?.[1][0] as string
    expect(select).toContain('hit_hr')
    expect(select).not.toContain('pit_era')
  })

  it('lists only players with that kind of stat line in the hitting and pitching views', async () => {
    const h = fakeClient({ data: [], error: null, count: 0 })
    await createPlayerService(h.client).searchPlayers(base, 0, 50)
    expect(h.calls).toContainEqual(['not', ['hit_sport_id', 'is', null]])
    const p = fakeClient({ data: [], error: null, count: 0 })
    await createPlayerService(p.client).searchPlayers({ ...base, view: 'pitching' }, 0, 50)
    expect(p.calls).toContainEqual(['not', ['pit_sport_id', 'is', null]])
    const a = fakeClient({ data: [], error: null, count: 0 })
    await createPlayerService(a.client).searchPlayers({ ...base, view: 'all' }, 0, 50)
    expect(a.calls.some(([m]) => m === 'not')).toBe(false)
  })

  it('applies text, select and number filters', async () => {
    const { client, calls } = fakeClient({ data: [], error: null, count: 0 })
    await createPlayerService(client).searchPlayers(
      {
        ...base,
        filters: { full_name: 'aaron ju_dge', position: 'RF', org_name: '147', hit_hr: '>=30', hit_avg: '.25..0.3' },
      },
      0,
      50,
    )
    expect(calls).toContainEqual(['ilike', ['full_name', '%aaron%']])
    expect(calls).toContainEqual(['ilike', ['full_name', '%ju\\_dge%']])
    expect(calls).toContainEqual(['eq', ['position', 'RF']])
    // The organization column filters on its id column.
    expect(calls).toContainEqual(['eq', ['org_id', '147']])
    expect(calls).toContainEqual(['gte', ['hit_hr', 30]])
    expect(calls).toContainEqual(['gte', ['hit_avg', 0.25]])
    expect(calls).toContainEqual(['lte', ['hit_avg', 0.3]])
  })

  it('ignores an invalid number filter and filters for columns not in the view', async () => {
    const { client, calls } = fakeClient({ data: [], error: null, count: 0 })
    await createPlayerService(client).searchPlayers(
      { ...base, filters: { hit_hr: 'lots', pit_era: '<3', not_a_column: 'x' } },
      0,
      50,
    )
    expect(calls.some(([m]) => ['gt', 'gte', 'lt', 'lte', 'ilike', 'eq'].includes(m))).toBe(false)
  })

  it('sorts by name by default, with an id tiebreak', async () => {
    const { client, calls } = fakeClient({ data: [], error: null, count: 0 })
    await createPlayerService(client).searchPlayers(base, 0, 50)
    expect(orderCalls(calls)).toEqual([['last_name', true], ['first_name', true], ['id', true]])
  })

  it('sorts by the chosen column, nulls last, then by name', async () => {
    const { client, calls } = fakeClient({ data: [], error: null, count: 0 })
    await createPlayerService(client).searchPlayers({ ...base, sort: { key: 'hit_hr', direction: 'desc' } }, 0, 50)
    expect(orderCalls(calls)).toEqual([['hit_hr', false], ['last_name', true], ['first_name', true], ['id', true]])
    expect(calls).toContainEqual(['order', ['hit_hr', { ascending: false, nullsFirst: false }]])
  })

  it('sorts the name column by last name then first name', async () => {
    const { client, calls } = fakeClient({ data: [], error: null, count: 0 })
    await createPlayerService(client).searchPlayers({ ...base, sort: { key: 'full_name', direction: 'desc' } }, 0, 50)
    expect(orderCalls(calls)).toEqual([['last_name', false], ['first_name', false], ['id', true]])
  })

  it('ignores a sort on a column that is not in the view', async () => {
    const { client, calls } = fakeClient({ data: [], error: null, count: 0 })
    await createPlayerService(client).searchPlayers({ ...base, sort: { key: 'pit_era', direction: 'asc' } }, 0, 50)
    expect(orderCalls(calls)).toEqual([['last_name', true], ['first_name', true], ['id', true]])
  })

  it('reports a failure on a query error', async () => {
    const { client } = fakeClient({ data: null, error: { message: 'boom' } })
    expect(await createPlayerService(client).searchPlayers(base, 0, 50)).toMatchObject({ ok: false })
  })
})

describe('loadStats', () => {
  it('skips the query for no players', async () => {
    const { client, calls } = fakeClient({ data: [], error: null })
    expect(await createPlayerService(client).loadStats([])).toEqual({ ok: true, lines: [] })
    expect(calls).toHaveLength(0)
  })

  it('keeps only string and number stats', async () => {
    const row = {
      player_id: 1,
      season: 2026,
      sport_id: 11,
      stat_group: 'hitting',
      team_id: 512,
      stats: { avg: '.300', homeRuns: 5, nested: { a: 1 }, flag: true, missing: null },
    }
    const { client } = fakeClient({ data: [row], error: null })
    const res = await createPlayerService(client).loadStats([1])
    expect(res).toMatchObject({ ok: true })
    if (res.ok) expect(res.lines[0].stats).toEqual({ avg: '.300', homeRuns: 5 })
  })
})
