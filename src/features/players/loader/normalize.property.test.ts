import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { AFFILIATED_SPORT_IDS } from './levels.ts'
import { normalizeSplits } from './normalize.ts'
import type { RawSplit } from './types.ts'

const RUNS = { numRuns: 100 }

const sportIdArb = fc.constantFrom(...AFFILIATED_SPORT_IDS)
const groupArb = fc.constantFrom('hitting' as const, 'pitching' as const)

/** A split for one season. A missing team models the Combined_Row. */
const splitArb = (sportId: number): fc.Arbitrary<RawSplit> =>
  fc.record({
    season: fc.integer({ min: 2000, max: 2030 }).map(String),
    stat: fc.dictionary(fc.string({ minLength: 1, maxLength: 6 }), fc.integer()),
    team: fc.option(fc.record({ id: fc.integer({ min: 1, max: 5000 }) }), { nil: undefined }),
    sport: fc.constant({ id: sportId }),
  })

describe('normalizeSplits properties', () => {
  // Feature: mlb-player-data-loader, Property 1: One line per player, season, level and group
  // **Validates: Requirements 4.3, 4.4**
  it('Property 1: one line per distinct (season, sportId, statGroup), count equals distinct input pairs', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 900000 }),
        groupArb,
        sportIdArb,
        fc.array(splitArb(0), { maxLength: 30 }),
        fc.array(fc.integer({ min: 0, max: 20 }), { maxLength: 30 }),
        (playerId, group, sportId, rawSplits, otherSportNoise) => {
          const matching = rawSplits.map((s) => ({ ...s, sport: { id: sportId } }))
          // Splits from a different level must be dropped and must not add lines.
          const other = otherSportNoise.map((n, i) => ({
            ...rawSplits[i % Math.max(rawSplits.length, 1)],
            season: String(2000 + n),
            stat: {},
            sport: { id: sportId === 1 ? 11 : 1 },
          })).filter((s) => s.season !== undefined)
          const input = [...matching, ...(rawSplits.length > 0 ? other : [])]

          const lines = normalizeSplits(playerId, group, sportId, input)

          const keys = lines.map((l) => `${l.season}|${l.sportId}|${l.statGroup}`)
          expect(new Set(keys).size).toBe(keys.length)

          const distinctInput = new Set(matching.map((s) => `${Number(s.season)}|${sportId}`))
          expect(lines.length).toBe(distinctInput.size)
          for (const l of lines) {
            expect(l.playerId).toBe(playerId)
            expect(l.sportId).toBe(sportId)
            expect(l.statGroup).toBe(group)
          }
        },
      ),
      RUNS,
    )
  })

  // Feature: mlb-player-data-loader, Property 2: Combined row wins, team rows are preserved
  // **Validates: Requirements 4.6, 4.7**
  it('Property 2: Combined_Row becomes stats and team rows are kept in teamSplits', () => {
    const statArb = fc.dictionary(fc.string({ minLength: 1, maxLength: 6 }), fc.integer())
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 900000 }),
        groupArb,
        sportIdArb,
        fc.integer({ min: 2000, max: 2030 }),
        statArb,
        fc.array(fc.record({ id: fc.integer({ min: 1, max: 5000 }), stat: statArb }), {
          minLength: 1,
          maxLength: 5,
        }),
        fc.nat(),
        (playerId, group, sportId, season, combinedStat, teams, insertAt) => {
          const teamSplits: RawSplit[] = teams.map((t) => ({
            season: String(season),
            stat: t.stat,
            team: { id: t.id },
            sport: { id: sportId },
          }))
          const combined: RawSplit = { season: String(season), stat: combinedStat, sport: { id: sportId } }
          // The Combined_Row may appear anywhere in response order.
          const input = [...teamSplits]
          input.splice(insertAt % (input.length + 1), 0, combined)

          const lines = normalizeSplits(playerId, group, sportId, input)
          expect(lines).toHaveLength(1)
          expect(lines[0].stats).toEqual(combinedStat)
          expect(lines[0].teamSplits).toEqual(teams.map((t) => ({ teamId: t.id, stats: t.stat })))
        },
      ),
      RUNS,
    )
  })

  // Feature: mlb-player-data-loader, Property 2: Combined row wins, team rows are preserved
  // **Validates: Requirements 4.6, 4.7**
  it('Property 2: a season with exactly one split has null teamSplits and stats equal to that split', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 900000 }),
        groupArb,
        sportIdArb,
        splitArb(0),
        (playerId, group, sportId, raw) => {
          const split = { ...raw, sport: { id: sportId } }
          const lines = normalizeSplits(playerId, group, sportId, [split])
          expect(lines).toHaveLength(1)
          expect(lines[0].teamSplits).toBeNull()
          expect(lines[0].stats).toEqual(split.stat)
        },
      ),
      RUNS,
    )
  })

  // Feature: mlb-player-data-loader, Property 4: Statistics pass through unchanged
  // **Validates: Requirements 4.9**
  it('Property 4: stats and team split stats are deep-equal to the source objects', () => {
    // Values include strings like "-.--", zeros, nulls and nested data. None may be altered or dropped.
    const statArb = fc.dictionary(
      fc.stringMatching(/^[a-zA-Z][a-zA-Z0-9]{0,8}$/),
      fc.oneof(fc.jsonValue(), fc.constantFrom('.000', '-.--', '.---', '1.000', 0)),
    )
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 900000 }),
        groupArb,
        sportIdArb,
        fc.integer({ min: 2000, max: 2030 }),
        statArb,
        fc.array(fc.record({ id: fc.integer({ min: 1, max: 5000 }), stat: statArb }), { maxLength: 4 }),
        (playerId, group, sportId, season, combinedStat, teams) => {
          const snapshot = structuredClone({ combinedStat, teams })
          const base = { season: String(season), sport: { id: sportId } }
          const input: RawSplit[] = [
            ...teams.map((t) => ({ ...base, stat: t.stat, team: { id: t.id } })),
            { ...base, stat: combinedStat },
          ]

          const lines = normalizeSplits(playerId, group, sportId, input)

          expect(lines).toHaveLength(1)
          expect(lines[0].stats).toEqual(snapshot.combinedStat)
          if (teams.length === 0) {
            expect(lines[0].teamSplits).toBeNull()
          } else {
            expect(lines[0].teamSplits?.map((t) => t.stats)).toEqual(snapshot.teams.map((t) => t.stat))
          }
          // Input must not be mutated either.
          expect({ combinedStat, teams }).toEqual(snapshot)
        },
      ),
      RUNS,
    )
  })

  // Feature: mlb-player-data-loader, Property 3: No invented lines
  // **Validates: Requirements 4.5**
  it('Property 3: every output line matches a (season, sportId) in the input, and empty input yields empty output', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 900000 }),
        groupArb,
        sportIdArb,
        fc.array(splitArb(0), { maxLength: 30 }),
        fc.array(fc.integer({ min: 2000, max: 2030 }), { maxLength: 10 }),
        (playerId, group, sportId, rawSplits, otherSeasons) => {
          const matching = rawSplits.map((s) => ({ ...s, sport: { id: sportId } }))
          const otherSport = sportId === 1 ? 11 : 1
          const noise: RawSplit[] = otherSeasons.map((n) => ({
            season: String(n),
            stat: {},
            sport: { id: otherSport },
          }))
          const input = [...matching, ...noise]

          const lines = normalizeSplits(playerId, group, sportId, input)

          const inputPairs = new Set(
            input.filter((s) => s.sport?.id === sportId).map((s) => `${Number(s.season)}|${sportId}`),
          )
          for (const l of lines) {
            expect(inputPairs.has(`${l.season}|${l.sportId}`)).toBe(true)
          }
          expect(lines.length).toBeLessThanOrEqual(inputPairs.size)

          expect(normalizeSplits(playerId, group, sportId, [])).toEqual([])
        },
      ),
      RUNS,
    )
  })
})
