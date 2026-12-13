import type { SportId, StatGroup } from './levels.ts'
import type { MlbClient } from './mlbClient.ts'
import type {
  RawFreeAgent,
  RawPerson,
  RawSplit,
  RawStatsResponse,
  RawTeam,
  RawTransaction,
  SeasonDates,
} from './types.ts'

/** Roster list for one level and season. Entries carry only `currentTeam.id`, not the team's sport. */
export async function listRosterPlayers(client: MlbClient, sportId: number, season: number): Promise<RawPerson[]> {
  const res = await client.getJson<{ people?: RawPerson[] }>(`/api/v1/sports/${sportId}/players`, { season })
  return res.people ?? []
}

/** Profiles with currentTeam hydrated. Callers should keep batches to 100 ids or fewer. */
export async function getPeople(client: MlbClient, ids: number[]): Promise<RawPerson[]> {
  if (ids.length === 0) return []
  const res = await client.getJson<{ people?: RawPerson[] }>('/api/v1/people', {
    personIds: ids.join(','),
    hydrate: 'currentTeam',
  })
  return res.people ?? []
}

/** Regular season yearByYear splits for one group at one level. Missing stats or splits yield []. */
export async function getYearByYear(
  client: MlbClient,
  id: number,
  group: StatGroup,
  sportId: SportId | number,
): Promise<RawSplit[]> {
  const res = await client.getJson<RawStatsResponse>(`/api/v1/people/${id}/stats`, {
    stats: 'yearByYear',
    group,
    sportId,
  })
  return (res.stats ?? []).flatMap((s) => s.splits ?? [])
}

export async function listFreeAgents(client: MlbClient, season: number): Promise<RawFreeAgent[]> {
  const res = await client.getJson<{ freeAgents?: RawFreeAgent[] }>('/api/v1/people/freeAgents', { season })
  return res.freeAgents ?? []
}

/** Dates are YYYY-MM-DD. */
export async function listTransactions(client: MlbClient, startDate: string, endDate: string): Promise<RawTransaction[]> {
  const res = await client.getJson<{ transactions?: RawTransaction[] }>('/api/v1/transactions', { startDate, endDate })
  return res.transactions ?? []
}

export async function listTeams(client: MlbClient, sportId: number, season: number): Promise<RawTeam[]> {
  const res = await client.getJson<{ teams?: RawTeam[] }>('/api/v1/teams', { sportId, season })
  return res.teams ?? []
}

/** Season dates from the MLB level (sportId 1). Throws when the API has no entry for the season. */
export async function getSeasonDates(client: MlbClient, season: number): Promise<SeasonDates> {
  const res = await client.getJson<{ seasons?: SeasonDates[] }>('/api/v1/seasons', { sportId: 1, season })
  const match = (res.seasons ?? []).find((s) => s.seasonId === String(season))
  if (!match) throw new Error(`No season dates returned for ${season}`)
  return match
}
