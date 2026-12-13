import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { buildCandidates, candidateWindow, type CandidateRoster, type CandidateTransaction } from './candidates.ts'
import { INACTIVITY_THRESHOLD, isAffiliated } from './levels.ts'

const RUNS = { numRuns: 100 }

// Small id range so duplicates across sources are common.
const idArb = fc.integer({ min: 1, max: 40 })
const sportIdArb = fc.constantFrom(1, 11, 12, 13, 14, 16, 21, 22, 51, 586)
const optionalSportIdArb = fc.option(sportIdArb, { nil: undefined })

const rosterArb: fc.Arbitrary<CandidateRoster> = fc.record({
  season: fc.integer({ min: 2018, max: 2025 }),
  sportId: sportIdArb,
  playerIds: fc.array(idArb, { maxLength: 15 }),
})

const transactionArb: fc.Arbitrary<CandidateTransaction> = fc.record({
  playerId: idArb,
  typeCode: fc.constantFrom('DFA', 'REL', 'SFA', 'TR', 'SGN', 'ASG'),
  date: fc.constant('2024-01-01'),
  toTeamSportId: optionalSportIdArb,
  fromTeamSportId: optionalSportIdArb,
})

describe('candidates properties', () => {
  // Feature: mlb-player-data-loader, Property 12: Candidate set is deduplicated and complete
  // **Validates: Requirements 2.1, 2.3, 2.4, 2.5**
  it('Property 12: ids are unique and exactly cover affiliated rosters, free agents and qualifying transactions', () => {
    fc.assert(
      fc.property(
        fc.array(rosterArb, { maxLength: 8 }),
        fc.array(idArb, { maxLength: 15 }),
        fc.array(transactionArb, { maxLength: 15 }),
        (rosters, freeAgentIds, transactions) => {
          const { ids } = buildCandidates({ rosters, freeAgentIds, transactions })

          expect(new Set(ids).size).toBe(ids.length)

          const expected = new Set<number>()
          for (const r of rosters) {
            if (isAffiliated(r.sportId)) r.playerIds.forEach((id) => expected.add(id))
          }
          freeAgentIds.forEach((id) => expected.add(id))
          for (const t of transactions) {
            if (
              ['DFA', 'REL', 'SFA'].includes(t.typeCode) &&
              (isAffiliated(t.toTeamSportId) || isAffiliated(t.fromTeamSportId))
            ) {
              expected.add(t.playerId)
            }
          }

          expect([...ids].sort((a, b) => a - b)).toEqual([...expected].sort((a, b) => a - b))
        },
      ),
      RUNS,
    )
  })

  // Feature: mlb-player-data-loader, Property 13: Candidate window
  // **Validates: Requirements 2.2**
  it('Property 13: window runs from latest - 2 through current, ascending with no gaps', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1900, max: 2100 }),
        fc.integer({ min: 0, max: 5 }),
        (latest, extra) => {
          const current = latest + extra
          const window = candidateWindow(latest, current)

          expect(INACTIVITY_THRESHOLD).toBe(3)
          expect(window[0]).toBe(latest - 2)
          expect(window[window.length - 1]).toBe(current)
          expect(window).toHaveLength(current - latest + 3)
          window.forEach((season, i) => expect(season).toBe(latest - 2 + i))
        },
      ),
      RUNS,
    )
  })

  // Feature: mlb-player-data-loader, Property 5: Non-affiliated levels are excluded
  // **Validates: Requirements 1.1, 1.2, 1.3**
  it('Property 5: isAffiliated accepts only sport ids 1, 11, 12, 13, 14, 16', () => {
    const allowed = new Set([1, 11, 12, 13, 14, 16])
    fc.assert(
      fc.property(fc.oneof(fc.integer({ min: -10, max: 700 }), fc.constantFrom(1, 11, 12, 13, 14, 16)), (sportId) => {
        expect(isAffiliated(sportId)).toBe(allowed.has(sportId))
      }),
      RUNS,
    )
    expect(isAffiliated(undefined)).toBe(false)
  })

  // Feature: mlb-player-data-loader, Property 5: Non-affiliated levels are excluded
  // **Validates: Requirements 1.1, 1.2, 1.3**
  it('Property 5: candidates come only from affiliated rosters, so non-affiliated-only players never appear', () => {
    const nonAffiliatedSportIdArb = fc.constantFrom(17, 21, 22, 51, 586)
    const affiliatedRosterArb = rosterArb.filter((r) => isAffiliated(r.sportId))
    const nonAffiliatedRosterArb = fc.record({
      season: fc.integer({ min: 2018, max: 2025 }),
      sportId: nonAffiliatedSportIdArb,
      playerIds: fc.array(idArb, { maxLength: 15 }),
    })

    fc.assert(
      fc.property(
        fc.array(affiliatedRosterArb, { maxLength: 6 }),
        fc.array(nonAffiliatedRosterArb, { maxLength: 6 }),
        (affiliated, nonAffiliated) => {
          // No free agents or transactions, so rosters are the only source.
          const { ids, rosterSeasonsById } = buildCandidates({
            rosters: [...affiliated, ...nonAffiliated],
            freeAgentIds: [],
            transactions: [],
          })

          const affiliatedIds = new Set(affiliated.flatMap((r) => r.playerIds))
          expect(new Set(ids)).toEqual(affiliatedIds)
          expect(new Set(rosterSeasonsById.keys())).toEqual(affiliatedIds)

          const onlyNonAffiliated = nonAffiliated.flatMap((r) => r.playerIds).filter((id) => !affiliatedIds.has(id))
          for (const id of onlyNonAffiliated) {
            expect(ids).not.toContain(id)
            expect(rosterSeasonsById.has(id)).toBe(false)
          }
        },
      ),
      RUNS,
    )
  })
})
