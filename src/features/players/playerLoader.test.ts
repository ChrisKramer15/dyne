import { describe, it, expect } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { EMPTY_FILTERS, createPlayerLoader, nameTokens } from './playerLoader'

/** Records every builder call and resolves like a Supabase query. */
function fakeClient(result: { data: unknown[]; count?: number; error?: unknown }) {
  const calls: [string, ...unknown[]][] = []
  const tables: string[] = []
  const builder: Record<string, unknown> = {}
  for (const m of ['select', 'or', 'eq', 'order', 'range', 'limit']) {
    builder[m] = (...args: unknown[]) => {
      calls.push([m, ...args])
      return builder
    }
  }
  builder.then = (resolve: (v: unknown) => void) =>
    resolve({ data: result.data, count: result.count ?? null, error: result.error ?? null })
  const client = {
    from(name: string) {
      tables.push(name)
      return builder
    },
  } as unknown as SupabaseClient
  return { client, calls, tables }
}

describe('nameTokens', () => {
  it('splits on whitespace', () => {
    expect(nameTokens('  Mike   Trout ')).toEqual(['Mike', 'Trout'])
  })

  it('drops characters that are special in filters and LIKE patterns', () => {
    expect(nameTokens('a,b(c)"d\\e*f%g_h')).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'])
  })

  it('keeps apostrophes, periods and hyphens', () => {
    expect(nameTokens("O'Brien A.J. Smith-Jones")).toEqual(["O'Brien", 'A.J.', 'Smith-Jones'])
  })

  it('returns nothing for blank input', () => {
    expect(nameTokens('  , ')).toEqual([])
  })
})

describe('createPlayerLoader.loadPage', () => {
  it('applies no filters by default', async () => {
    const { client, calls } = fakeClient({ data: [], count: 0 })
    const res = await createPlayerLoader(client).loadPage(0, 25, EMPTY_FILTERS)
    expect(res).toEqual({ ok: true, players: [], total: 0 })
    expect(calls.some(([m]) => m === 'or' || m === 'eq')).toBe(false)
    expect(calls).toContainEqual(['range', 0, 24])
  })

  it('requires every name word to match the first or last name', async () => {
    const { client, calls } = fakeClient({ data: [], count: 0 })
    await createPlayerLoader(client).loadPage(0, 25, { ...EMPTY_FILTERS, name: 'mike trout' })
    const ors = calls.filter(([m]) => m === 'or').map(([, f]) => f)
    expect(ors).toEqual([
      'first_name.ilike.*mike*,last_name.ilike.*mike*',
      'first_name.ilike.*trout*,last_name.ilike.*trout*',
    ])
  })

  it('filters by organization, level and position', async () => {
    const { client, calls } = fakeClient({ data: [], count: 0 })
    await createPlayerLoader(client).loadPage(2, 25, {
      name: '',
      org: 'Toledo Mud Hens',
      level: 'AAA',
      position: 'SS',
    })
    expect(calls).toContainEqual(['eq', 'current_org', 'Toledo Mud Hens'])
    expect(calls).toContainEqual(['eq', 'last_level_seen', 'AAA'])
    expect(calls).toContainEqual(['eq', 'position', 'SS'])
    expect(calls).toContainEqual(['range', 50, 74])
  })

  it('reports a failed query', async () => {
    const { client } = fakeClient({ data: [], error: { message: 'boom' } })
    const res = await createPlayerLoader(client).loadPage(0, 25, EMPTY_FILTERS)
    expect(res).toEqual({ ok: false, reason: 'Players could not be loaded.' })
  })
})

describe('createPlayerLoader.loadOrgs', () => {
  it('returns the organization names from the orgs view', async () => {
    const { client, tables } = fakeClient({ data: [{ org: 'FA' }, { org: 'Toledo Mud Hens' }] })
    const res = await createPlayerLoader(client).loadOrgs()
    expect(res).toEqual({ ok: true, orgs: ['FA', 'Toledo Mud Hens'] })
    expect(tables).toEqual(['mlb_player_orgs'])
  })

  it('reports a failed query', async () => {
    const { client } = fakeClient({ data: [], error: { message: 'boom' } })
    expect(await createPlayerLoader(client).loadOrgs()).toEqual({
      ok: false,
      reason: 'Players could not be loaded.',
    })
  })
})
