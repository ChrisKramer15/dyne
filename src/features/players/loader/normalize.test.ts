import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { AFFILIATED_SPORT_IDS } from './levels.ts'
import type { SportId, StatGroup } from './levels.ts'
import { normalizePerson, normalizeSplits, normalizeTeam } from './normalize.ts'
import type { LevelSeasonLine, RawPerson, RawStatsResponse, RawTeam } from './types.ts'

const FIXTURE_DIR = join(process.cwd(), 'src/features/players/loader/__fixtures__')

function fixture<T>(name: string): T {
  return JSON.parse(readFileSync(join(FIXTURE_DIR, name), 'utf8')) as T
}

/** Normalizes one recorded yearByYear response. An empty `stats` array means no lines. */
function linesFrom(
  file: string,
  playerId: number,
  group: StatGroup,
  sportId: SportId,
): LevelSeasonLine[] {
  const body = fixture<RawStatsResponse>(file)
  const splits = (body.stats ?? []).flatMap((g) => g.splits ?? [])
  return normalizeSplits(playerId, group, sportId, splits)
}

const TROUT = 545361
const ABAD = 699060
const SKENES = 694973
const OHTANI = 660271
const BUMGARNER = 518516
const GUERRA = 806413

describe('normalize fixtures', () => {
  // Requirements 4.4, 4.5
  it('Trout rookie-to-MLB history yields lines at all six levels, first season 2009', () => {
    const all = AFFILIATED_SPORT_IDS.flatMap((sportId) =>
      linesFrom(`trout-hitting-sport${sportId}.json`, TROUT, 'hitting', sportId),
    )
    expect(new Set(all.map((l) => l.sportId))).toEqual(new Set(AFFILIATED_SPORT_IDS))
    expect(new Set(all.map((l) => l.sportId)).size).toBe(6)
    expect(Math.min(...all.map((l) => l.season))).toBe(2009)
    // Every Trout split has a single team, so there is no team split detail.
    expect(all.every((l) => l.teamSplits === null && l.teamId !== null)).toBe(true)
    const mlb = all.filter((l) => l.sportId === 1)
    expect(mlb.map((l) => l.season)).toEqual(Array.from({ length: 16 }, (_, i) => 2011 + i))
  })

  // Requirement 4.4
  it('Abad 2022 DSL yields a combined line plus two team splits', () => {
    const lines = linesFrom('abad-pitching-sport16.json', ABAD, 'pitching', 16)
    expect(lines.map((l) => l.season)).toEqual([2021, 2022, 2023, 2024, 2025, 2026])
    const raw = fixture<RawStatsResponse>('abad-pitching-sport16.json')
    const rawSplits = raw.stats!.flatMap((g) => g.splits ?? [])
    const combinedRaw = rawSplits.find((s) => s.season === '2022' && s.team === undefined)!

    const line2022 = lines.find((l) => l.season === 2022)!
    expect(line2022.stats).toEqual(combinedRaw.stat)
    expect(line2022.teamSplits).toHaveLength(2)
    expect(line2022.teamSplits!.map((t) => t.teamId).sort()).toEqual([611, 612])
    expect(line2022.teamId).toBe(611)

    // Single-team seasons carry no team splits.
    expect(lines.find((l) => l.season === 2021)!.teamSplits).toBeNull()
  })

  // Requirement 4.5
  it('Skenes hitting and Abad hitting yield no lines', () => {
    for (const sportId of AFFILIATED_SPORT_IDS) {
      expect(linesFrom(`skenes-hitting-sport${sportId}.json`, SKENES, 'hitting', sportId)).toEqual([])
    }
    expect(linesFrom('abad-hitting-sport16.json', ABAD, 'hitting', 16)).toEqual([])
  })

  // Requirement 4.4
  it('Ohtani yields both hitting and pitching lines', () => {
    const hitting = linesFrom('ohtani-hitting-sport1.json', OHTANI, 'hitting', 1)
    const pitching = linesFrom('ohtani-pitching-sport1.json', OHTANI, 'pitching', 1)
    expect(hitting.map((l) => l.season)).toEqual([2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026])
    expect(pitching.map((l) => l.season)).toEqual([2018, 2020, 2021, 2022, 2023, 2025, 2026])
    expect(hitting.every((l) => l.statGroup === 'hitting')).toBe(true)
    expect(pitching.every((l) => l.statGroup === 'pitching')).toBe(true)
  })

  // Requirement 4.5
  it('Bumgarner yields hitting lines only for years he batted', () => {
    const lines = linesFrom('bumgarner-hitting-sport1.json', BUMGARNER, 'hitting', 1)
    const seasons = lines.map((l) => l.season)
    expect(seasons).toEqual([2009, 2010, 2011, 2012, 2013, 2014, 2015, 2016, 2017, 2018, 2019, 2021])
    expect(seasons).not.toContain(2020)
    expect(seasons).not.toContain(2022)
  })

  // Requirement 4.4
  it('Guerra yields five 2026 lines, one per minor-league level, and none at MLB', () => {
    const minor = ([11, 12, 13, 14, 16] as const).flatMap((sportId) =>
      linesFrom(`guerra-pitching-sport${sportId}.json`, GUERRA, 'pitching', sportId),
    )
    const lines2026 = minor.filter((l) => l.season === 2026)
    expect(lines2026).toHaveLength(5)
    expect(lines2026.map((l) => l.sportId).sort((a, b) => a - b)).toEqual([11, 12, 13, 14, 16])
    expect(linesFrom('guerra-pitching-sport1.json', GUERRA, 'pitching', 1)).toEqual([])
  })
})

describe('normalizePerson fixtures', () => {
  // Requirement 3.2
  it('stores null for fields missing from the profile', () => {
    const raw = fixture<{ people: RawPerson[] }>('roster-2019-sport1-winter-current-team.json').people[0]
    expect(raw.birthStateProvince).toBeUndefined()
    expect(raw.draftYear).toBeUndefined()

    const profile = normalizePerson(raw)
    expect(profile.id).toBe(642607)
    expect(profile.fullName).toBe('Dario Agrazal')
    expect(profile.birthState).toBeNull()
    expect(profile.draftYear).toBeNull()
    expect(profile.birthCountry).toBe('Panama')
    expect(profile.bats).toBe('R')
    expect(profile.primaryPosition).toBe('P')
  })

  // Requirement 3.4
  it('gives a null team id when the current team is not affiliated', () => {
    const raw = fixture<{ people: RawPerson[] }>('people-winter-current-team.json').people[0]
    const team = normalizeTeam(fixture<{ teams: RawTeam[] }>('team-winter-league.json').teams[0])
    expect(team.sport_id).toBe(17)
    expect(raw.currentTeam?.id).toBe(667)

    const profile = normalizePerson(raw, new Map([[team.id, team.sport_id]]))
    expect(profile.currentTeamId).toBeNull()
    expect(profile.currentTeamSportId).toBeNull()
  })

  // Requirement 3.4
  it('keeps the team id when the current team is affiliated', () => {
    const raw = fixture<{ people: RawPerson[] }>('roster-2019-sport1-winter-current-team.json').people[0]
    expect(raw.currentTeam?.id).toBe(134)
    const profile = normalizePerson(raw, new Map([[134, 1]]))
    expect(profile.currentTeamId).toBe(134)
    expect(profile.currentTeamSportId).toBe(1)
  })
})
