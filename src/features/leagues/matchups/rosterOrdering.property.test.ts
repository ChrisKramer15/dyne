import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { benchOf, sortedStarters } from './matchupHelpers'
import type { PlayerLine } from './matchupsData'

const SLOTS = ['C', '1B', '2B', '3B', 'SS', 'OF', 'UTIL', 'SP', 'RP', 'BN']

const slotOrderArb = fc.shuffledSubarray(SLOTS, { minLength: 0, maxLength: SLOTS.length })

const playersArb = fc
  .array(fc.record({ slot: fc.constantFrom(...SLOTS), isBench: fc.boolean() }), { maxLength: 25 })
  .map((items): PlayerLine[] =>
    items.map((item, i) => ({
      playerId: `p${i}`,
      name: `Player ${i}`,
      mlbTeamAbbr: 'NYY',
      slot: item.slot,
      isBench: item.isBench,
      stats: {},
      gameStatus: null,
    })),
  )

describe('roster ordering properties', () => {
  // Feature: league-matchups-page, Property 12: Starters render in roster slot order, Bench stays separate
  it('orders starters by slot order and keeps bench players separate', () => {
    // **Validates: Requirements 4.1, 4.3**
    fc.assert(
      fc.property(playersArb, slotOrderArb, (players, slotOrder) => {
        const roster = { players }
        const starters = sortedStarters(roster, slotOrder)
        const bench = benchOf(roster)

        const rank = (slot: string) => {
          const i = slotOrder.indexOf(slot)
          return i === -1 ? slotOrder.length : i
        }

        // Starters are exactly the non-bench players, none from the bench.
        expect(starters.every((p) => !p.isBench)).toBe(true)
        expect(bench.every((p) => p.isBench)).toBe(true)
        expect(starters.length + bench.length).toBe(players.length)
        const ids = [...starters, ...bench].map((p) => p.playerId).sort()
        expect(ids).toEqual(players.map((p) => p.playerId).sort())

        // Starters follow slot order; ties keep original relative order.
        const original = new Map(players.map((p, i) => [p.playerId, i]))
        for (let i = 1; i < starters.length; i++) {
          const a = starters[i - 1]
          const b = starters[i]
          const diff = rank(a.slot) - rank(b.slot)
          expect(diff).toBeLessThanOrEqual(0)
          if (diff === 0) expect(original.get(a.playerId)!).toBeLessThan(original.get(b.playerId)!)
        }

        // Bench keeps original order.
        const benchIdx = bench.map((p) => original.get(p.playerId)!)
        expect(benchIdx).toEqual([...benchIdx].sort((x, y) => x - y))
      }),
      { numRuns: 100 },
    )
  })
})
