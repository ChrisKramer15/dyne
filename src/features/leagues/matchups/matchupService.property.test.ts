import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createMatchupService } from './matchupService'

// Feature: league-matchups-page, Property 15: The Matchup_Service never rejects
// **Validates: Requirements 10.4**

type Behavior =
  | { kind: 'throw' }
  | { kind: 'reject' }
  | { kind: 'value'; value: unknown }

const behaviorArb = (valueArb: fc.Arbitrary<unknown>): fc.Arbitrary<Behavior> =>
  fc.oneof(
    fc.constant<Behavior>({ kind: 'throw' }),
    fc.constant<Behavior>({ kind: 'reject' }),
    valueArb.map<Behavior>((value) => ({ kind: 'value', value })),
  )

const anyValue = fc.anything()
const sessionValue = fc.oneof(
  anyValue,
  fc.record({
    data: fc.oneof(
      anyValue,
      fc.record({ session: fc.oneof(fc.constant(null), fc.record({ user: anyValue })) }),
      fc.record({ session: fc.record({ user: fc.record({ id: fc.string() }) }) }),
    ),
  }),
)
const queryValue = fc.oneof(
  anyValue,
  fc.record({ data: anyValue, error: anyValue }),
  fc.record({ data: fc.constant(null), error: fc.constant(null) }),
  fc.record({ data: fc.record({ user_id: fc.string() }), error: fc.constant(null) }),
)

function run<T>(b: Behavior): T {
  if (b.kind === 'throw') throw new Error('boom')
  if (b.kind === 'reject') return Promise.reject(new Error('rejected')) as T
  return Promise.resolve(b.value) as T
}

function makeClient(session: Behavior, query: Behavior, throwAt: 'from' | 'maybeSingle'): SupabaseClient {
  const chain = {
    select: () => chain,
    eq: () => chain,
    maybeSingle: () => {
      if (throwAt === 'maybeSingle' && query.kind === 'throw') throw new Error('boom')
      return run(query)
    },
  }
  return {
    auth: { getSession: () => run(session) },
    from: () => {
      if (throwAt === 'from' && query.kind === 'throw') throw new Error('boom')
      return chain
    },
  } as unknown as SupabaseClient
}

describe('Property 15: The Matchup_Service never rejects', () => {
  it('always resolves to a well-formed result regardless of client behavior', async () => {
    await fc.assert(
      fc.asyncProperty(
        behaviorArb(sessionValue),
        behaviorArb(queryValue),
        fc.constantFrom<'from' | 'maybeSingle'>('from', 'maybeSingle'),
        fc.string(),
        fc.integer(),
        async (session, query, throwAt, leagueId, week) => {
          const service = createMatchupService(makeClient(session, query, throwAt))
          const result = await service.loadMatchups(leagueId, week)
          expect(typeof result.ok).toBe('boolean')
          if (!result.ok) {
            expect(['error', 'not_found', 'no_schedule']).toContain(result.reason)
            expect(typeof result.message).toBe('string')
          }
        },
      ),
      { numRuns: 100 },
    )
  })

  it('resolves to an error result when the client itself is malformed', async () => {
    await fc.assert(
      fc.asyncProperty(fc.anything(), async (junk) => {
        const service = createMatchupService(junk as unknown as SupabaseClient)
        const result = await service.loadMatchups('l', 1)
        expect(result.ok).toBe(false)
      }),
      { numRuns: 50 },
    )
  })
})
