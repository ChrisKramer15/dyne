import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { parseMatchupRow, serializeMatchup } from './matchupSerializer'
import type { Matchup, PlayerLine, Roster, Team } from './matchupsData'

const idArb = fc.stringMatching(/^[a-z0-9-]{1,12}$/)
const textArb = fc.string({ maxLength: 20 })
const finiteArb = fc.double({ min: -1_000_000, max: 1_000_000, noNaN: true, noDefaultInfinity: true })

const playerLineArb: fc.Arbitrary<PlayerLine> = fc.record({
  playerId: idArb,
  name: textArb,
  mlbTeamAbbr: textArb,
  slot: textArb,
  isBench: fc.boolean(),
  stats: fc.dictionary(fc.stringMatching(/^[A-Za-z0-9_]{1,6}$/), finiteArb, { maxKeys: 6 }),
  gameStatus: fc.constantFrom('upcoming', 'in_progress', 'finished', null),
})

const teamArb = (id: string): fc.Arbitrary<Team> =>
  fc.record({
    id: fc.constant(id),
    name: textArb,
    ownerDisplayName: textArb,
    userId: fc.option(idArb, { nil: null }),
  })

const rosterArb = (teamId: string): fc.Arbitrary<Roster> =>
  fc.record({
    teamId: fc.constant(teamId),
    players: fc.array(playerLineArb, { maxLength: 6 }),
  })

const matchupArb: fc.Arbitrary<Matchup> = fc
  .tuple(idArb, idArb)
  .filter(([a, b]) => a !== b)
  .chain(([homeId, awayId]) =>
    fc.record({
      id: idArb,
      week: fc.integer({ min: 1, max: 30 }),
      status: fc.constantFrom('live', 'upcoming', 'final'),
      startTime: fc.option(
        fc.date({ min: new Date('2000-01-01'), max: new Date('2100-01-01'), noInvalidDate: true }).map((d) => d.toISOString()),
        { nil: null },
      ),
      teams: fc.tuple(teamArb(homeId), teamArb(awayId)),
      scores: fc.tuple(finiteArb, finiteArb),
      rosters: fc.tuple(rosterArb(homeId), rosterArb(awayId)),
    }),
  )

describe('matchupSerializer properties', () => {
  // Feature: league-matchups-page, Property 4: Matchup serialization round-trip
  it('parseMatchupRow(serializeMatchup(m)) equals m', () => {
    // **Validates: Requirements 11.1, 11.8, 11.9**
    fc.assert(
      fc.property(matchupArb, (matchup) => {
        const teamsById = new Map(matchup.teams.map((t) => [t.id, t]))
        const parsed = parseMatchupRow(serializeMatchup(matchup), teamsById)
        expect(parsed).toEqual(matchup)
      }),
      { numRuns: 100 },
    )
  })
})
