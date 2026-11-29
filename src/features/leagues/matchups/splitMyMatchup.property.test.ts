import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { splitMyMatchup } from './matchupHelpers'
import type { Matchup, Team } from './matchupsData'

const RUNS = { numRuns: 100 }
const TEAM_IDS = ['t1', 't2', 't3', 't4', 't5', 't6']

const teamOf = (id: string): Team => ({ id, name: id, ownerDisplayName: id, userId: id })
const rosterOf = (teamId: string) => ({ teamId, players: [] })

const matchupArb = (index: number): fc.Arbitrary<Matchup> =>
  fc
    .record({
      a: fc.constantFrom(...TEAM_IDS),
      b: fc.constantFrom(...TEAM_IDS),
      isBye: fc.boolean(),
      status: fc.constantFrom('live', 'upcoming', 'final' as const),
    })
    .map(({ a, b, isBye, status }) => ({
      id: `m${index}`,
      week: 1,
      status: status as Matchup['status'],
      startTime: null,
      teams: [teamOf(a), teamOf(b)] as [Team, Team],
      scores: [0, 0] as [number, number],
      rosters: [rosterOf(a), rosterOf(b)] as Matchup['rosters'],
      ...(isBye ? { bye: { teamId: a } } : {}),
    }))

const matchupsArb = fc
  .integer({ min: 0, max: 8 })
  .chain((n) => fc.tuple(...Array.from({ length: n }, (_, i) => matchupArb(i))))

const viewerArb = fc.option(fc.constantFrom(...TEAM_IDS, 'unknown'), { nil: undefined })

describe('splitMyMatchup', () => {
  // Feature: league-matchups-page, Property 11: My_Matchup selection partitions the week's matchups
  // **Validates: Requirements 3.2, 3.8, 5.1**
  it('partitions matchups into mine (non-bye, involving viewer) and the rest in original order', () => {
    fc.assert(
      fc.property(matchupsArb, viewerArb, (matchups, viewer) => {
        const { mine, others } = splitMyMatchup(matchups, viewer)
        const involves = (m: Matchup) => !m.bye && !!viewer && m.teams.some((t) => t.id === viewer)

        if (mine) {
          expect(involves(mine)).toBe(true)
          expect(matchups).toContain(mine)
          expect(others).not.toContain(mine)
          expect(others.length).toBe(matchups.length - 1)
          expect(others).toEqual(matchups.filter((m) => m !== mine))
        } else {
          expect(matchups.some(involves)).toBe(false)
          expect(others).toEqual(matchups)
        }
        // Never selects a bye entry.
        expect(mine?.bye).toBeUndefined()
      }),
      RUNS,
    )
  })

  it('returns no My_Matchup when the viewer team is absent', () => {
    fc.assert(
      fc.property(matchupsArb, fc.constantFrom(null, undefined, ''), (matchups, viewer) => {
        const { mine, others } = splitMyMatchup(matchups, viewer)
        expect(mine).toBeUndefined()
        expect(others).toEqual(matchups)
      }),
      RUNS,
    )
  })
})
