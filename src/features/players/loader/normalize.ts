import { isAffiliated } from './levels.ts'
import type { SportId, StatGroup } from './levels.ts'
import type {
  LevelSeasonLine,
  PlayerProfile,
  RawPerson,
  RawSplit,
  RawTeam,
  TeamRow,
  TeamSplit,
} from './types.ts'

/**
 * Converts the splits of one `yearByYear` response (one group, one level) into
 * at most one line per season.
 *
 * - A split with no team is the Combined_Row. It becomes `stats`, and the team
 *   splits become `teamSplits`.
 * - A single split becomes `stats` and `teamSplits` is null.
 * - Several team splits and no Combined_Row (not seen in the API): the last
 *   split becomes `stats` and all team splits are kept in `teamSplits`.
 * - `teamId` is the team of the last team-bearing split in response order.
 * - Splits whose `sport.id` differs from `sportId` are dropped. A split with no
 *   `sport` is kept, because the request was already limited to `sportId`.
 * - Stat objects are passed through by reference, unchanged.
 */
export function normalizeSplits(
  playerId: number,
  group: StatGroup,
  sportId: SportId,
  splits: RawSplit[],
): LevelSeasonLine[] {
  const bySeason = new Map<number, RawSplit[]>()
  for (const split of splits ?? []) {
    if (split.sport?.id !== undefined && split.sport.id !== sportId) continue
    const season = Number.parseInt(split.season, 10)
    if (!Number.isFinite(season)) continue
    const list = bySeason.get(season)
    if (list) list.push(split)
    else bySeason.set(season, [split])
  }

  const lines: LevelSeasonLine[] = []
  for (const season of [...bySeason.keys()].sort((a, b) => a - b)) {
    const rows = bySeason.get(season)!
    const teamRows = rows.filter((r) => r.team?.id !== undefined)
    const combined = rows.filter((r) => r.team?.id === undefined)
    const lastTeamRow = teamRows[teamRows.length - 1]
    const teamId = lastTeamRow?.team?.id ?? null

    let stats: Record<string, unknown>
    let teamSplits: TeamSplit[] | null
    if (combined.length > 0) {
      stats = combined[combined.length - 1].stat
      teamSplits =
        teamRows.length > 0 ? teamRows.map((r) => ({ teamId: r.team?.id ?? null, stats: r.stat })) : null
    } else if (teamRows.length === 1) {
      stats = teamRows[0].stat
      teamSplits = null
    } else {
      stats = lastTeamRow.stat
      teamSplits = teamRows.map((r) => ({ teamId: r.team?.id ?? null, stats: r.stat }))
    }

    lines.push({ playerId, season, sportId, statGroup: group, teamId, stats, teamSplits })
  }
  return lines
}

/**
 * Maps a raw person to a profile. Absent fields become null.
 *
 * `currentTeam` in the API response has no sport id. Pass `teamSportIds`
 * (team id to sport id, built from the teams reference list) to apply
 * Requirement 3.4: a current team that is not affiliated gives a null team id.
 * Without the map the raw team id is kept and `currentTeamSportId` is null.
 */
export function normalizePerson(
  raw: RawPerson,
  teamSportIds?: ReadonlyMap<number, number>,
): PlayerProfile {
  const rawTeamId = raw.currentTeam?.id ?? null
  let currentTeamId: number | null = rawTeamId
  let currentTeamSportId: number | null = null
  if (rawTeamId !== null && teamSportIds) {
    const sport = teamSportIds.get(rawTeamId)
    if (isAffiliated(sport)) currentTeamSportId = sport
    else currentTeamId = null
  }

  return {
    id: raw.id,
    fullName: raw.fullName,
    firstName: raw.firstName ?? null,
    lastName: raw.lastName ?? null,
    jerseyNumber: raw.primaryNumber ?? null,
    birthDate: raw.birthDate ?? null,
    birthCity: raw.birthCity ?? null,
    birthState: raw.birthStateProvince ?? null,
    birthCountry: raw.birthCountry ?? null,
    height: raw.height ?? null,
    weight: raw.weight ?? null,
    bats: raw.batSide?.code ?? null,
    throws: raw.pitchHand?.code ?? null,
    primaryPositionCode: raw.primaryPosition?.code ?? null,
    primaryPosition: raw.primaryPosition?.abbreviation ?? null,
    mlbDebutDate: raw.mlbDebutDate ?? null,
    draftYear: raw.draftYear ?? null,
    currentTeamId,
    currentTeamSportId,
    sourceActive: raw.active ?? null,
  }
}

/** Maps a raw team to a `mlb_teams` row. A missing sport id becomes 0. */
export function normalizeTeam(raw: RawTeam): TeamRow {
  return {
    id: raw.id,
    sport_id: raw.sport?.id ?? 0,
    name: raw.name,
    abbreviation: raw.abbreviation ?? null,
    league_name: raw.league?.name ?? null,
    division_name: raw.division?.name ?? null,
    parent_org_id: raw.parentOrgId ?? null,
  }
}
