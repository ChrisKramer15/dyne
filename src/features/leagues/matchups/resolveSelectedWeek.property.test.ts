import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { resolveSelectedWeek } from './matchupHelpers'

const seasonArb = fc
  .tuple(fc.integer({ min: 1, max: 20 }), fc.integer({ min: 0, max: 30 }))
  .chain(([firstWeek, span]) =>
    fc.record({
      firstWeek: fc.constant(firstWeek),
      lastWeek: fc.constant(firstWeek + span),
      currentWeek: fc.integer({ min: firstWeek, max: firstWeek + span }),
    }),
  )

// Params that are not a whole number: text, decimals, signs, blanks, null, undefined.
const invalidParamArb = fc.oneof(
  fc.constant(null),
  fc.constant(undefined),
  fc.constant(''),
  fc.string().filter((s) => !/^\d+$/.test(s)),
  fc.integer({ min: 0, max: 99 }).map((n) => `${n}.5`),
  fc.integer({ min: 1, max: 99 }).map((n) => `-${n}`),
)

describe('resolveSelectedWeek properties', () => {
  // Feature: league-matchups-page, Property 8: Selected_Week resolution from the query parameter
  it('returns the parsed week when the param is a whole number inside the season range', () => {
    // **Validates: Requirements 6.9, 6.10**
    fc.assert(
      fc.property(
        seasonArb.chain((season) =>
          fc.record({
            season: fc.constant(season),
            week: fc.integer({ min: season.firstWeek, max: season.lastWeek }),
          }),
        ),
        ({ season, week }) => {
          expect(resolveSelectedWeek(String(week), season)).toBe(week)
        },
      ),
      { numRuns: 100 },
    )
  })

  // Feature: league-matchups-page, Property 8: Selected_Week resolution from the query parameter
  it('falls back to currentWeek for out-of-range whole numbers', () => {
    // **Validates: Requirements 6.9, 6.10**
    fc.assert(
      fc.property(
        seasonArb,
        fc.integer({ min: 1, max: 1000 }),
        fc.boolean(),
        (season, offset, above) => {
          const week = above ? season.lastWeek + offset : season.firstWeek - offset
          if (week < 0) return // a negative sign is covered by the invalid-param property
          expect(resolveSelectedWeek(String(week), season)).toBe(season.currentWeek)
        },
      ),
      { numRuns: 100 },
    )
  })

  // Feature: league-matchups-page, Property 8: Selected_Week resolution from the query parameter
  it('falls back to currentWeek for missing or non-whole-number params', () => {
    // **Validates: Requirements 6.9, 6.10**
    fc.assert(
      fc.property(seasonArb, invalidParamArb, (season, param) => {
        expect(resolveSelectedWeek(param, season)).toBe(season.currentWeek)
      }),
      { numRuns: 100 },
    )
  })
})
