import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'
import { playerPoints, teamScore } from './scoreCalculator'

const STATS = ['h', 'hr', 'rbi', 'r', 'sb', 'k', 'bb', 'ip']

const scoringArb = fc.dictionary(fc.constantFrom(...STATS), fc.double({ min: -10, max: 10, noNaN: true }))
const statsArb = fc.dictionary(fc.constantFrom(...STATS), fc.integer({ min: 0, max: 20 }))
const playerArb = fc.record({ stats: statsArb, isBench: fc.boolean() })

// Feature: league-matchups-page, Property 3: Point calculation is idempotent
describe('point calculation property: idempotence', () => {
  it('repeated calls with identical inputs return identical results and do not mutate inputs', () => {
    // **Validates: Requirements 11.7**
    fc.assert(
      fc.property(fc.array(playerArb, { maxLength: 15 }), scoringArb, (players, scoring) => {
        const roster = { players } as Parameters<typeof teamScore>[0]
        const before = JSON.stringify({ players, scoring })

        const p1 = players.map((p) => playerPoints(p, scoring))
        const p2 = players.map((p) => playerPoints(p, scoring))
        expect(p2).toEqual(p1)

        const t1 = teamScore(roster, scoring)
        const t2 = teamScore(roster, scoring)
        expect(t2).toBe(t1)

        expect(JSON.stringify({ players, scoring })).toBe(before)
      }),
      { numRuns: 100 },
    )
  })
})
