import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { parseMatchupRow } from './matchupSerializer'
import type { MatchupRow } from './matchupsData'

const badScoreArb: fc.Arbitrary<unknown> = fc.oneof(
  fc.constant(undefined),
  fc.constant(null),
  fc.constant(Number.NaN),
  fc.constant(Number.POSITIVE_INFINITY),
  fc.constant(Number.NEGATIVE_INFINITY),
  fc.string({ maxLength: 12 }).filter((s) => s.trim() === '' || !Number.isFinite(Number(s))),
  fc.boolean(),
  fc.constant({}),
  fc.constant([]),
)

const goodScoreArb = fc.double({ min: -1_000_000, max: 1_000_000, noNaN: true, noDefaultInfinity: true })

const scoreArb: fc.Arbitrary<unknown> = fc.oneof(badScoreArb, goodScoreArb)

const isBad = (v: unknown) => !(typeof v === 'number' && Number.isFinite(v))

function rowWith(home: unknown, away: unknown, omitHome: boolean, omitAway: boolean): MatchupRow {
  const row: Record<string, unknown> = {
    id: 'm1',
    league_id: 'l1',
    week: 1,
    status: 'upcoming',
    start_time: null,
    home_team_id: 'h',
    away_team_id: 'a',
    home_roster: [],
    away_roster: [],
  }
  if (!omitHome) row.home_score = home
  if (!omitAway) row.away_score = away
  return row as unknown as MatchupRow
}

describe('score coercion properties', () => {
  // Feature: league-matchups-page, Property 5: Missing or non-numeric scores parse as zero
  it('missing, null, or non-finite scores parse as 0 and never throw or yield NaN', () => {
    // **Validates: Requirements 11.2**
    fc.assert(
      fc.property(scoreArb, scoreArb, fc.boolean(), fc.boolean(), (home, away, omitHome, omitAway) => {
        const parsed = parseMatchupRow(rowWith(home, away, omitHome, omitAway), new Map())
        const [h, a] = parsed.scores
        expect(Number.isNaN(h)).toBe(false)
        expect(Number.isNaN(a)).toBe(false)
        if (omitHome || isBad(home)) expect(h).toBe(0)
        else expect(h).toBe(home)
        if (omitAway || isBad(away)) expect(a).toBe(0)
        else expect(a).toBe(away)
      }),
    )
  })
})
