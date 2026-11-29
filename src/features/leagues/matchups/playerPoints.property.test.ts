import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'
import { playerPoints } from './scoreCalculator'

const STATS = ['h', 'hr', 'rbi', 'r', 'sb', 'k', 'bb', 'ip']

// Integer counts and weights keep arithmetic exact so sums can be compared with toBe.
const scoringArb = fc.dictionary(fc.constantFrom(...STATS), fc.integer({ min: -10, max: 10 }))
const statsArb = fc.dictionary(fc.constantFrom(...STATS), fc.integer({ min: 0, max: 20 }))

// Feature: league-matchups-page, Property 2: Player points are the weighted sum of stat counts
describe('playerPoints property: weighted sum of stat counts', () => {
  it('equals the sum of count * scoring[stat], with unscored stats worth zero', () => {
    // **Validates: Requirements 11.3, 11.4**
    fc.assert(
      fc.property(statsArb, scoringArb, (stats, scoring) => {
        let expected = 0
        for (const [stat, count] of Object.entries(stats)) {
          expected += count * (stat in scoring ? scoring[stat] : 0)
        }
        expect(playerPoints({ stats }, scoring)).toBe(expected)
      }),
      { numRuns: 100 },
    )
  })
})
