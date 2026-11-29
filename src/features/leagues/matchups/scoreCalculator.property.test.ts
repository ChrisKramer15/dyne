import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'
import { formatPoints, playerPoints, statPoints, teamScore } from './scoreCalculator'
import type { PlayerLine } from './matchupsData'

const STATS = ['h', 'hr', 'rbi', 'r', 'sb', 'k', 'bb', 'ip']

// Integer counts and weights keep arithmetic exact so sums can be compared with toBe.
const scoringArb = fc.dictionary(fc.constantFrom(...STATS), fc.integer({ min: -10, max: 10 }))
const statsArb = fc.dictionary(fc.constantFrom(...STATS), fc.integer({ min: 0, max: 20 }))

const playerArb: fc.Arbitrary<PlayerLine> = fc.record({
  playerId: fc.string(),
  name: fc.string(),
  mlbTeamAbbr: fc.string(),
  slot: fc.string(),
  isBench: fc.boolean(),
  stats: statsArb,
  gameStatus: fc.constantFrom('upcoming', 'in_progress', 'finished', null),
})

// Feature: league-matchups-page, Property 1: Team score equals the sum of starter points
describe('scoreCalculator property: team score equals the sum of starter points', () => {
  it('teamScore equals the sum of count * scoring[stat] over starters, ignoring bench', () => {
    // **Validates: Requirements 4.4, 4.5, 11.5, 11.6**
    fc.assert(
      fc.property(fc.array(playerArb, { maxLength: 15 }), scoringArb, (players, scoring) => {
        let expected = 0
        for (const p of players) {
          if (p.isBench) continue
          for (const [stat, count] of Object.entries(p.stats)) {
            expected += count * (scoring[stat] ?? 0)
          }
        }
        expect(teamScore({ players }, scoring)).toBe(expected)
        expect(teamScore({ players }, scoring)).toBe(
          players.filter((p) => !p.isBench).reduce((s, p) => s + playerPoints(p, scoring), 0),
        )
        expect(formatPoints(teamScore({ players }, scoring))).toMatch(/^-?\d+\.\d{2}$/)
      }),
      { numRuns: 100 },
    )
  })

  it('statPoints treats a stat missing from scoring as zero', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 100 }), (count) => {
        expect(statPoints('unknown_stat', count, {})).toBe(0)
      }),
    )
  })
})
