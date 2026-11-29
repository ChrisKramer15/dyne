import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { matchupOutcome } from './matchupHelpers'

const RUNS = { numRuns: 100 }
const scoreArb = fc.double({ min: 0, max: 1000, noNaN: true, noDefaultInfinity: true })
const scoresArb = fc.tuple(scoreArb, scoreArb)

describe('matchupOutcome', () => {
  // Feature: league-matchups-page, Property 6: Final matchup winner/tie marking is consistent with scores
  // **Validates: Requirements 3.6, 3.7**
  it('marks the higher-scoring team as winner, or a tie when scores are equal, for final matchups', () => {
    fc.assert(
      fc.property(scoresArb, ([a, b]) => {
        const outcome = matchupOutcome({ status: 'final', scores: [a, b] })
        if (a > b) expect(outcome).toEqual({ kind: 'winner', winnerIndex: 0 })
        else if (b > a) expect(outcome).toEqual({ kind: 'winner', winnerIndex: 1 })
        else expect(outcome).toEqual({ kind: 'tie' })
      }),
      RUNS,
    )
  })

  it('has no outcome for live or upcoming matchups', () => {
    fc.assert(
      fc.property(fc.constantFrom('live', 'upcoming' as const), scoresArb, (status, scores) => {
        expect(matchupOutcome({ status: status as 'live' | 'upcoming', scores })).toEqual({ kind: 'none' })
      }),
      RUNS,
    )
  })
})
