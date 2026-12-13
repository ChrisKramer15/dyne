import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { completedSeasonsSince, deriveStatus } from './status.ts'

const RUNS = { numRuns: 100 }

const seasonArb = fc.integer({ min: 1800, max: 2200 })

describe('status properties', () => {
  // Feature: mlb-player-data-loader, Property 6: Completed-seasons count
  // **Validates: Requirements 5.1**
  it('Property 6: completedSeasonsSince is latest - reference when reference <= latest, else 0', () => {
    fc.assert(
      fc.property(seasonArb, seasonArb, (reference, latest) => {
        const result = completedSeasonsSince(reference, latest)
        if (reference <= latest) {
          expect(result).toBe(latest - reference)
        } else {
          expect(result).toBe(0)
        }
      }),
      RUNS,
    )
  })

  // Feature: mlb-player-data-loader, Property 7: Inactivity threshold boundary
  // **Validates: Requirements 5.2, 5.3, 5.9**
  it('Property 7: with no retirement, isActive is true exactly when latest - reference < 3', () => {
    fc.assert(
      fc.property(seasonArb, seasonArb, fc.boolean(), (reference, latest, useLastGame) => {
        const result = deriveStatus({
          lastGameSeason: useLastGame ? reference : null,
          rosterSeasons: useLastGame ? [] : [reference],
          latestCompletedSeason: latest,
          currentTeamSportId: null,
          freeAgent: null,
          transactions: [],
        })
        expect(result.isActive).toBe(latest - reference < 3)
      }),
      RUNS,
    )
  })

  // Feature: mlb-player-data-loader, Property 8: Retirement overrides
  // **Validates: Requirements 5.4**
  it('Property 8: a RET transaction after the last game season makes isActive false', () => {
    const otherTx = fc.record({
      typeCode: fc.constantFrom('DFA', 'REL', 'SFA', 'SGN', 'ASG', 'TR', 'RET'),
      date: fc.constantFrom('2000-05-01', '2015-06-15', '2024-09-30'),
    })
    fc.assert(
      fc.property(
        fc.integer({ min: 1900, max: 2100 }),
        fc.integer({ min: 1, max: 50 }),
        fc.integer({ min: 1800, max: 2200 }),
        fc.array(fc.integer({ min: 1800, max: 2200 }), { maxLength: 4 }),
        fc.array(otherTx, { maxLength: 4 }),
        fc.integer({ min: 1, max: 12 }),
        fc.integer({ min: 1, max: 28 }),
        (lastGame, gap, latest, rosterSeasons, others, month, day) => {
          const retDate = `${lastGame + gap}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
          const result = deriveStatus({
            lastGameSeason: lastGame,
            rosterSeasons,
            latestCompletedSeason: latest,
            currentTeamSportId: null,
            freeAgent: null,
            transactions: [...others, { typeCode: 'RET', date: retDate }],
          })
          expect(result.isActive).toBe(false)
        },
      ),
      RUNS,
    )
  })

  // Feature: mlb-player-data-loader, Property 9: Activity ignores the source flag
  // **Validates: Requirements 2.6**
  it('Property 9: inputs differing only in the API active flag give equal results', () => {
    const txArb = fc.record({
      typeCode: fc.constantFrom('DFA', 'REL', 'SFA', 'SGN', 'ASG', 'TR', 'RET'),
      date: fc.constantFrom('2000-05-01', '2015-06-15', '2024-09-30'),
    })
    fc.assert(
      fc.property(
        fc.option(seasonArb, { nil: null }),
        fc.array(seasonArb, { maxLength: 4 }),
        seasonArb,
        fc.option(fc.constantFrom(1, 11, 12, 13, 14, 16), { nil: null }),
        fc.array(txArb, { maxLength: 4 }),
        fc.boolean(),
        fc.boolean(),
        (lastGameSeason, rosterSeasons, latest, sportId, transactions, flagA, flagB) => {
          const base = {
            lastGameSeason,
            rosterSeasons,
            latestCompletedSeason: latest,
            currentTeamSportId: sportId,
            freeAgent: null,
            transactions,
          }
          // The API flag is not part of StatusInput; extra properties must have no effect.
          const a = deriveStatus({ ...base, active: flagA } as typeof base)
          const b = deriveStatus({ ...base, active: flagB } as typeof base)
          expect(a).toEqual(b)
        },
      ),
      RUNS,
    )
  })

  // Feature: mlb-player-data-loader, Property 10: Status is deterministic
  // **Validates: Requirements 5.10**
  it('Property 10: deriveStatus is repeatable and independent of transaction order', () => {
    const txArb = fc.record({
      typeCode: fc.constantFrom('DFA', 'REL', 'SFA', 'SGN', 'ASG', 'TR', 'CLW', 'SC', 'RET', 'OTH'),
      // Few distinct days so same-day ties are common.
      date: fc.constantFrom('2020-05-01', '2020-05-01T10:00:00', '2021-06-15', '2024-09-30'),
      toTeamSportId: fc.option(fc.constantFrom(1, 11, 12, 13, 14, 16, 21), { nil: undefined }),
    })
    const freeAgentArb = fc.option(
      fc.record({
        dateSigned: fc.option(fc.constantFrom('2021-01-01', '2024-02-02'), { nil: null }),
        newTeamSportId: fc.option(fc.constantFrom(1, 11, 21), { nil: null }),
      }),
      { nil: null },
    )
    fc.assert(
      fc.property(
        fc.option(seasonArb, { nil: null }),
        fc.array(seasonArb, { maxLength: 4 }),
        seasonArb,
        fc.option(fc.constantFrom(1, 11, 12, 13, 14, 16, 21), { nil: null }),
        freeAgentArb,
        fc.array(txArb, { maxLength: 8 }),
        fc.array(fc.nat(), { minLength: 8, maxLength: 8 }),
        (lastGameSeason, rosterSeasons, latest, currentTeamSportId, freeAgent, transactions, keys) => {
          const input = {
            lastGameSeason,
            rosterSeasons,
            latestCompletedSeason: latest,
            currentTeamSportId,
            freeAgent,
            transactions,
          }
          const first = deriveStatus(input)
          expect(deriveStatus(input)).toEqual(first)

          const permuted = transactions
            .map((t, i) => ({ t, k: keys[i], i }))
            .sort((a, b) => a.k - b.k || a.i - b.i)
            .map((x) => x.t)
          expect(deriveStatus({ ...input, transactions: permuted })).toEqual(first)
          expect(deriveStatus({ ...input, transactions: [...transactions].reverse() })).toEqual(first)
        },
      ),
      RUNS,
    )
  })

  // Feature: mlb-player-data-loader, Property 11: Free agent supersedes stale team
  // **Validates: Requirements 6.2, 6.3, 6.7**
  it('Property 11: an unresolved free agency yields free_agent regardless of current team', () => {
    const txArb = fc.record({
      typeCode: fc.constantFrom('DFA', 'REL', 'SFA', 'SGN', 'ASG', 'TR', 'CLW', 'SC', 'RET', 'OTH'),
      date: fc.constantFrom('2020-05-01', '2021-06-15', '2024-09-30'),
      toTeamSportId: fc.option(fc.constantFrom(1, 11, 12, 13, 14, 16, 21), { nil: undefined }),
    })
    fc.assert(
      fc.property(
        fc.option(seasonArb, { nil: null }),
        fc.array(seasonArb, { maxLength: 4 }),
        seasonArb,
        fc.option(fc.constantFrom(1, 11, 12, 13, 14, 16, 21), { nil: null }),
        fc.option(fc.constantFrom(1, 11, 21), { nil: null }),
        fc.array(txArb, { maxLength: 6 }),
        (lastGameSeason, rosterSeasons, latest, currentTeamSportId, newTeamSportId, transactions) => {
          const result = deriveStatus({
            lastGameSeason,
            rosterSeasons,
            latestCompletedSeason: latest,
            currentTeamSportId,
            freeAgent: { dateSigned: null, newTeamSportId },
            transactions,
          })
          expect(result.status).toBe('free_agent')
        },
      ),
      RUNS,
    )
  })
})
