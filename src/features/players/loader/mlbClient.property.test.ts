import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { createMlbClient, MlbHttpError } from './mlbClient.ts'

const RUNS = { numRuns: 100 }

type Outcome =
  | { kind: 'network' }
  | { kind: 'status'; status: number }
  | { kind: 'ok' }

const retryableStatusArb = fc.oneof(fc.constant(429), fc.integer({ min: 500, max: 599 }))
const nonRetryableStatusArb = fc.oneof(
  fc.integer({ min: 400, max: 428 }),
  fc.integer({ min: 430, max: 499 }),
)

const outcomeArb: fc.Arbitrary<Outcome> = fc.oneof(
  fc.constant<Outcome>({ kind: 'network' }),
  retryableStatusArb.map<Outcome>((status) => ({ kind: 'status', status })),
  nonRetryableStatusArb.map<Outcome>((status) => ({ kind: 'status', status })),
  fc.constant<Outcome>({ kind: 'ok' }),
)

function isRetryable(outcome: Outcome): boolean {
  if (outcome.kind === 'network') return true
  if (outcome.kind === 'status') return outcome.status === 429 || (outcome.status >= 500 && outcome.status <= 599)
  return false
}

const flushMicrotasks = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

describe('mlbClient properties', () => {
  // Feature: mlb-player-data-loader, Property 15: Concurrency and spacing bounds
  // **Validates: Requirements 8.1, 8.2**
  it('Property 15: in-flight requests never exceed maxConcurrency and starts are minDelayMs apart', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 30 }),
        fc.integer({ min: 1, max: 6 }),
        fc.integer({ min: 0, max: 200 }),
        fc.array(fc.integer({ min: 0, max: 500 }), { minLength: 1, maxLength: 10 }),
        async (requestCount, maxConcurrency, minDelayMs, durations) => {
          // Virtual clock: sleep registers a timer that the driver fires in time order.
          let clock = 0
          const timers: Array<{ at: number; resolve: () => void }> = []
          const sleep = (ms: number) =>
            new Promise<void>((resolve) => {
              timers.push({ at: clock + ms, resolve })
            })

          let inFlight = 0
          let maxInFlight = 0
          const startTimes: number[] = []
          let fetchIndex = 0
          const fakeFetch = (async () => {
            const duration = durations[fetchIndex++ % durations.length]
            startTimes.push(clock)
            inFlight++
            maxInFlight = Math.max(maxInFlight, inFlight)
            await sleep(duration)
            inFlight--
            return new Response(JSON.stringify({ ok: true }), { status: 200 })
          }) as typeof fetch

          const client = createMlbClient({
            fetch: fakeFetch,
            sleep,
            now: () => clock,
            random: () => 0,
            maxConcurrency,
            minDelayMs,
            maxAttempts: 1,
          })

          let settled = false
          const all = Promise.all(
            Array.from({ length: requestCount }, (_, i) => client.getJson(`/api/v1/test/${i}`)),
          ).then(() => {
            settled = true
          })

          while (!settled) {
            await flushMicrotasks()
            if (settled) break
            if (timers.length === 0) continue
            timers.sort((a, b) => a.at - b.at)
            const next = timers.shift()!
            clock = Math.max(clock, next.at)
            next.resolve()
          }
          await all

          expect(startTimes).toHaveLength(requestCount)
          expect(maxInFlight).toBeLessThanOrEqual(maxConcurrency)
          for (let i = 1; i < startTimes.length; i++) {
            expect(startTimes[i] - startTimes[i - 1]).toBeGreaterThanOrEqual(minDelayMs)
          }
        },
      ),
      // Each run drives a virtual clock with real macrotask flushes, so use fewer runs.
      { numRuns: 25 },
    )
  })

  // Feature: mlb-player-data-loader, Property 14: Retry policy
  // **Validates: Requirements 8.3, 8.4**
  it('Property 14: retries only network errors, 429 and 5xx, never exceeding maxAttempts', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(outcomeArb, { minLength: 1, maxLength: 12 }),
        fc.integer({ min: 1, max: 8 }),
        fc.double({ min: 0, max: 1, noNaN: true, maxExcluded: true }),
        async (outcomes, maxAttempts, jitter) => {
          let calls = 0
          const fakeFetch = (async () => {
            // Past the scripted sequence, keep failing with a retryable error.
            const outcome: Outcome = outcomes[calls] ?? { kind: 'status', status: 503 }
            calls++
            if (outcome.kind === 'network') throw new TypeError('network down')
            if (outcome.kind === 'ok') return new Response(JSON.stringify({ ok: true }), { status: 200 })
            return new Response('', { status: outcome.status })
          }) as typeof fetch

          const client = createMlbClient({
            fetch: fakeFetch,
            sleep: async () => {},
            now: () => 0,
            random: () => jitter,
            minDelayMs: 0,
            maxAttempts,
          })

          // Expected behavior derived from the policy.
          let expectedCalls = 0
          let expectedResult: 'ok' | 'http' | 'network' = 'network'
          let expectedStatus: number | undefined
          for (let i = 0; i < maxAttempts; i++) {
            const outcome: Outcome = outcomes[i] ?? { kind: 'status', status: 503 }
            expectedCalls++
            if (outcome.kind === 'ok') {
              expectedResult = 'ok'
              expectedStatus = undefined
              break
            }
            expectedResult = outcome.kind === 'network' ? 'network' : 'http'
            expectedStatus = outcome.kind === 'status' ? outcome.status : undefined
            if (!isRetryable(outcome)) break
          }

          let result: 'ok' | 'http' | 'network'
          let status: number | undefined
          try {
            await client.getJson('/api/v1/test')
            result = 'ok'
          } catch (error) {
            if (error instanceof MlbHttpError) {
              result = 'http'
              status = error.status
            } else {
              result = 'network'
            }
          }

          expect(calls).toBeLessThanOrEqual(maxAttempts)
          expect(calls).toBe(expectedCalls)
          expect(result).toBe(expectedResult)
          expect(status).toBe(expectedStatus)
        },
      ),
      RUNS,
    )
  })
})
