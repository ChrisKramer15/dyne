import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { clampWeek, stepWeek } from './matchupHelpers'

const seasonArb = fc
  .tuple(fc.integer({ min: 1, max: 20 }), fc.integer({ min: 0, max: 30 }))
  .map(([firstWeek, span]) => ({ firstWeek, lastWeek: firstWeek + span }))

const inSeasonArb = seasonArb.chain((season) =>
  fc.record({
    season: fc.constant(season),
    week: fc.integer({ min: season.firstWeek, max: season.lastWeek }),
  }),
)

describe('week navigation properties', () => {
  // Feature: league-matchups-page, Property 7: Week navigation stays within season bounds
  it('stepping from an in-season week stays within bounds and moves by one except at boundaries', () => {
    // **Validates: Requirements 6.2, 6.3, 6.4, 6.5**
    fc.assert(
      fc.property(inSeasonArb, fc.constantFrom<1 | -1>(1, -1), ({ season, week }, direction) => {
        const next = stepWeek(week, direction, season)
        expect(next).toBeGreaterThanOrEqual(season.firstWeek)
        expect(next).toBeLessThanOrEqual(season.lastWeek)

        const target = week + direction
        if (target < season.firstWeek || target > season.lastWeek) {
          expect(next).toBe(week)
        } else {
          expect(next).toBe(target)
        }
      }),
      { numRuns: 100 },
    )
  })

  // Feature: league-matchups-page, Property 7: Week navigation stays within season bounds
  it('clampWeek maps any integer into the season range and is identity inside it', () => {
    // **Validates: Requirements 6.2, 6.3, 6.4, 6.5**
    fc.assert(
      fc.property(seasonArb, fc.integer({ min: -1000, max: 1000 }), (season, week) => {
        const clamped = clampWeek(week, season)
        expect(clamped).toBeGreaterThanOrEqual(season.firstWeek)
        expect(clamped).toBeLessThanOrEqual(season.lastWeek)
        if (week >= season.firstWeek && week <= season.lastWeek) {
          expect(clamped).toBe(week)
        }
      }),
      { numRuns: 100 },
    )
  })
})
