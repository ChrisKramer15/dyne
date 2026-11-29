import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { SERVICE_TIMEOUT_MS } from '../../../auth/authService'
import { MATCHUPS_FAILURE_MESSAGE, createMatchupService } from './matchupService'

function fakeClient(opts: {
  userId?: string | null
  member?: unknown
  memberError?: unknown
  hang?: 'session' | 'query'
}) {
  const never = new Promise<never>(() => {})
  return {
    auth: {
      getSession: () =>
        opts.hang === 'session'
          ? never
          : Promise.resolve({ data: { session: opts.userId === null ? null : { user: { id: opts.userId ?? 'u1' } } } }),
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: () =>
              opts.hang === 'query'
                ? never
                : Promise.resolve({ data: opts.member ?? null, error: opts.memberError ?? null }),
          }),
        }),
      }),
    }),
  } as unknown as SupabaseClient
}

const failure = { ok: false, reason: 'error', message: MATCHUPS_FAILURE_MESSAGE }

describe('createMatchupService.loadMatchups', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('returns a failure when there is no session', async () => {
    expect(await createMatchupService(fakeClient({ userId: null })).loadMatchups('l1', 1)).toEqual(failure)
  })

  it('returns not_found for a non-member', async () => {
    const res = await createMatchupService(fakeClient({})).loadMatchups('l1', 1)
    expect(res).toMatchObject({ ok: false, reason: 'not_found' })
  })

  it('returns a failure when the membership query errors', async () => {
    const res = await createMatchupService(fakeClient({ memberError: { message: 'x' } })).loadMatchups('l1', 1)
    expect(res).toEqual(failure)
  })

  it('returns no_schedule for a member until schedule tables exist', async () => {
    const res = await createMatchupService(fakeClient({ member: { user_id: 'u1' } })).loadMatchups('l1', 1)
    expect(res).toMatchObject({ ok: false, reason: 'no_schedule' })
  })

  it.each(['session', 'query'] as const)('treats a timeout on the %s call as a failure', async (hang) => {
    vi.useFakeTimers()
    const pending = createMatchupService(fakeClient({ member: { user_id: 'u1' }, hang })).loadMatchups('l1', 1)
    await vi.advanceTimersByTimeAsync(SERVICE_TIMEOUT_MS + 1)
    expect(await pending).toEqual(failure)
  })
})
