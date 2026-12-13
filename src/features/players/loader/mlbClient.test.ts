import { describe, expect, it } from 'vitest'
import { createMlbClient, DEFAULT_USER_AGENT, MlbHttpError, parseRetryAfter } from './mlbClient.ts'

type Reply = { status: number; body?: unknown; headers?: Record<string, string> }

function setup(replies: Reply[], extra: Parameters<typeof createMlbClient>[0] = {}) {
  const calls: Array<{ url: string; init?: RequestInit }> = []
  const sleeps: number[] = []
  let i = 0
  const fakeFetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init })
    const r = replies[Math.min(i++, replies.length - 1)]
    return new Response(JSON.stringify(r.body ?? {}), { status: r.status, headers: r.headers })
  }) as unknown as typeof fetch
  const client = createMlbClient({
    fetch: fakeFetch,
    sleep: async (ms) => {
      sleeps.push(ms)
    },
    now: () => 0,
    random: () => 0.5,
    minDelayMs: 0,
    ...extra,
  })
  return { client, calls, sleeps }
}

describe('mlbClient', () => {
  it('honors Retry-After in seconds on 429', async () => {
    const { client, calls, sleeps } = setup([
      { status: 429, headers: { 'Retry-After': '7' } },
      { status: 200, body: { ok: 1 } },
    ])
    await expect(client.getJson('/x')).resolves.toEqual({ ok: 1 })
    expect(calls).toHaveLength(2)
    expect(sleeps).toContain(7000)
  })

  it('caps Retry-After at maxBackoffMs', async () => {
    const { client, sleeps } = setup(
      [{ status: 503, headers: { 'Retry-After': '600' } }, { status: 200 }],
      { maxBackoffMs: 5000 },
    )
    await client.getJson('/x')
    expect(sleeps).toContain(5000)
  })

  it('parses Retry-After HTTP dates and rejects garbage', () => {
    expect(parseRetryAfter('Thu, 01 Jan 1970 00:00:03 GMT', 0)).toBe(3000)
    expect(parseRetryAfter('nonsense', 0)).toBeNull()
    expect(parseRetryAfter(null, 0)).toBeNull()
  })

  it('does not retry a 404', async () => {
    const { client, calls } = setup([{ status: 404 }, { status: 200 }])
    const err = await client.getJson('/missing').catch((e) => e)
    expect(err).toBeInstanceOf(MlbHttpError)
    expect((err as MlbHttpError).status).toBe(404)
    expect(calls).toHaveLength(1)
  })

  it('retries 500 and gives up after maxAttempts', async () => {
    const { client, calls } = setup([{ status: 500 }], { maxAttempts: 3 })
    await expect(client.getJson('/x')).rejects.toBeInstanceOf(MlbHttpError)
    expect(calls).toHaveLength(3)
  })

  it('sends the default User-Agent and a custom one when configured', async () => {
    const a = setup([{ status: 200 }])
    await a.client.getJson('/x')
    expect(((a.calls[0].init?.headers ?? {}) as Record<string, string>)['User-Agent']).toBe(DEFAULT_USER_AGENT)

    const b = setup([{ status: 200 }], { userAgent: 'custom/1.0' })
    await b.client.getJson('/x')
    expect(((b.calls[0].init?.headers ?? {}) as Record<string, string>)['User-Agent']).toBe('custom/1.0')
  })

  it('builds the URL from base, path and query string', async () => {
    const { client, calls } = setup([{ status: 200 }], { baseUrl: 'https://example.test/' })
    await client.getJson('/api/v1/teams', { sportId: 11, season: 2026 })
    expect(calls[0].url).toBe('https://example.test/api/v1/teams?sportId=11&season=2026')
  })
})
