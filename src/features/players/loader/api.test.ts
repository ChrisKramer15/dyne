import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  getPeople,
  getSeasonDates,
  getYearByYear,
  listFreeAgents,
  listRosterPlayers,
  listTeams,
  listTransactions,
} from './api.ts'
import type { MlbClient } from './mlbClient.ts'

function fixture(name: string): unknown {
  const dir = join(process.cwd(), 'src/features/players/loader/__fixtures__')
  return JSON.parse(readFileSync(join(dir, name), 'utf8'))
}

/** Records the request, builds the URL like the real client, and replies with a canned body. */
function fakeClient(body: unknown) {
  const urls: string[] = []
  const client: MlbClient = {
    async getJson<T>(path: string, query?: Record<string, string | number>) {
      const url = new URL(`https://statsapi.mlb.com${path}`)
      for (const [k, v] of Object.entries(query ?? {})) url.searchParams.set(k, String(v))
      urls.push(url.pathname + url.search)
      return body as T
    },
  }
  return { client, urls }
}

describe('api wrappers', () => {
  it('listFreeAgents requests /people/freeAgents?season and reads freeAgents', async () => {
    const body = fixture('free-agents-2025-sample.json') as { freeAgents: unknown[] }
    const { client, urls } = fakeClient(body)
    const out = await listFreeAgents(client, 2025)
    expect(urls).toEqual(['/api/v1/people/freeAgents?season=2025'])
    expect(out).toHaveLength(body.freeAgents.length)
    expect(out.length).toBeGreaterThan(0)
  })

  it('listTransactions requests /transactions with dates and reads transactions', async () => {
    const body = fixture('transactions-2025-11-sample.json') as { transactions: unknown[] }
    const { client, urls } = fakeClient(body)
    const out = await listTransactions(client, '2025-11-01', '2025-11-30')
    expect(urls).toEqual(['/api/v1/transactions?startDate=2025-11-01&endDate=2025-11-30'])
    expect(out).toHaveLength(body.transactions.length)
    expect(out.length).toBeGreaterThan(0)
  })

  it('listTeams requests /teams with sportId and season and reads teams', async () => {
    const body = fixture('team-winter-league.json') as { teams: Array<{ id: number }> }
    const { client, urls } = fakeClient(body)
    const out = await listTeams(client, 17, 2026)
    expect(urls).toEqual(['/api/v1/teams?sportId=17&season=2026'])
    expect(out.map((t) => t.id)).toEqual(body.teams.map((t) => t.id))
  })

  it('listRosterPlayers requests /sports/{id}/players?season and reads people', async () => {
    const body = fixture('roster-2026-sport1-no-stats-sample.json') as { people: unknown[] }
    const { client, urls } = fakeClient(body)
    const out = await listRosterPlayers(client, 1, 2026)
    expect(urls).toEqual(['/api/v1/sports/1/players?season=2026'])
    expect(out).toHaveLength(body.people.length)
  })

  it('getPeople joins ids, hydrates currentTeam, and skips the call for no ids', async () => {
    const { client, urls } = fakeClient({ people: [] })
    expect(await getPeople(client, [])).toEqual([])
    expect(urls).toEqual([])
    await getPeople(client, [1, 2, 3])
    const params = new URL(`https://x${urls[0]}`).searchParams
    expect(urls[0].startsWith('/api/v1/people?')).toBe(true)
    expect(params.get('personIds')).toBe('1,2,3')
    expect(params.get('hydrate')).toBe('currentTeam')
  })

  it('getYearByYear requests per-player stats and flattens splits', async () => {
    const body = fixture('trout-hitting-sport1.json') as { stats?: Array<{ splits?: unknown[] }> }
    const { client, urls } = fakeClient(body)
    const out = await getYearByYear(client, 545361, 'hitting', 1)
    expect(urls).toEqual(['/api/v1/people/545361/stats?stats=yearByYear&group=hitting&sportId=1'])
    const expected = (body.stats ?? []).flatMap((s) => s.splits ?? [])
    expect(out).toHaveLength(expected.length)
    expect(out.length).toBeGreaterThan(0)
  })

  it('getYearByYear returns [] when stats are missing', async () => {
    const { client } = fakeClient({})
    expect(await getYearByYear(client, 1, 'pitching', 11)).toEqual([])
  })

  it('getSeasonDates requests sportId 1 and returns the matching season', async () => {
    const { client, urls } = fakeClient(fixture('seasons-sport1-2026.json'))
    const out = await getSeasonDates(client, 2026)
    expect(urls).toEqual(['/api/v1/seasons?sportId=1&season=2026'])
    expect(out.seasonId).toBe('2026')
  })

  it('getSeasonDates throws when the season is absent', async () => {
    const { client } = fakeClient(fixture('seasons-sport1-2026.json'))
    await expect(getSeasonDates(client, 1999)).rejects.toThrow(/1999/)
  })
})
