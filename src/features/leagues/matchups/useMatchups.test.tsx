import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MatchupService } from './matchupService'
import type { LoadMatchupsResult, Matchup, SeasonInfo } from './matchupsData'
import { MATCHUPS_POLL_INTERVAL_MS, useMatchups } from './useMatchups'

const season: SeasonInfo = { currentWeek: 3, firstWeek: 1, lastWeek: 10 }

function matchup(id: string, status: Matchup['status']): Matchup {
  const team = (n: string) => ({ id: n, name: n, ownerDisplayName: n, userId: n })
  return {
    id,
    week: 3,
    status,
    startTime: null,
    teams: [team(`${id}a`), team(`${id}b`)],
    scores: [0, 0],
    rosters: [
      { teamId: `${id}a`, players: [] },
      { teamId: `${id}b`, players: [] },
    ],
  }
}

const okResult = (status: Matchup['status']): LoadMatchupsResult => ({
  ok: true,
  season,
  matchups: [matchup('m1', status)],
})
const errResult: LoadMatchupsResult = { ok: false, reason: 'error', message: 'boom' }

function setVisibility(value: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value })
  document.dispatchEvent(new Event('visibilitychange'))
}

function setup(responses: LoadMatchupsResult[], initialEntry = '/leagues/l1/matchups?week=3') {
  let i = 0
  const loadMatchups = vi.fn(async () => responses[Math.min(i++, responses.length - 1)])
  const service: MatchupService = { loadMatchups }
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={[initialEntry]}>{children}</MemoryRouter>
  )
  const hook = renderHook(() => useMatchups('l1', { service }), { wrapper })
  return { loadMatchups, ...hook }
}

const flush = () => act(async () => {})
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

describe('useMatchups', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    setVisibility('visible')
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('loads data and resolves the week to the season current week', async () => {
    const { result, loadMatchups } = setup([okResult('final')], '/leagues/l1/matchups')
    expect(result.current.state).toBe('loading')
    await flush()
    expect(result.current.state).toBe('ready')
    expect(result.current.matchups).toHaveLength(1)
    expect(result.current.selectedWeek).toBe(3)
    expect(loadMatchups).toHaveBeenCalledWith('l1', 1)
    expect(loadMatchups).toHaveBeenLastCalledWith('l1', 3)
  })

  it('does not poll when no matchup is live', async () => {
    const { loadMatchups } = setup([okResult('final')])
    await flush()
    const calls = loadMatchups.mock.calls.length
    await advance(MATCHUPS_POLL_INTERVAL_MS * 3)
    expect(loadMatchups.mock.calls.length).toBe(calls)
  })

  it('polls every 30s while a matchup is live', async () => {
    const { loadMatchups } = setup([okResult('live')])
    await flush()
    const calls = loadMatchups.mock.calls.length
    await advance(MATCHUPS_POLL_INTERVAL_MS - 1)
    expect(loadMatchups.mock.calls.length).toBe(calls)
    await advance(1)
    expect(loadMatchups.mock.calls.length).toBe(calls + 1)
    await advance(MATCHUPS_POLL_INTERVAL_MS)
    expect(loadMatchups.mock.calls.length).toBe(calls + 2)
  })

  it('stops polling once no matchup is live', async () => {
    const { loadMatchups, result } = setup([okResult('live'), okResult('final')])
    await flush()
    await advance(MATCHUPS_POLL_INTERVAL_MS)
    expect(result.current.matchups[0].status).toBe('final')
    const calls = loadMatchups.mock.calls.length
    await advance(MATCHUPS_POLL_INTERVAL_MS * 3)
    expect(loadMatchups.mock.calls.length).toBe(calls)
  })

  it('pauses polling while hidden and refreshes immediately when visible again', async () => {
    const { loadMatchups } = setup([okResult('live')])
    await flush()
    act(() => setVisibility('hidden'))
    const calls = loadMatchups.mock.calls.length
    await advance(MATCHUPS_POLL_INTERVAL_MS * 3)
    expect(loadMatchups.mock.calls.length).toBe(calls)

    act(() => setVisibility('visible'))
    await flush()
    expect(loadMatchups.mock.calls.length).toBe(calls + 1)

    await advance(MATCHUPS_POLL_INTERVAL_MS)
    expect(loadMatchups.mock.calls.length).toBe(calls + 2)
  })

  it('keeps stale data and sets staleNotice when a background refresh fails, then clears it', async () => {
    const { result } = setup([okResult('live'), errResult, okResult('live')])
    await flush()
    await advance(MATCHUPS_POLL_INTERVAL_MS)
    expect(result.current.state).toBe('ready')
    expect(result.current.matchups).toHaveLength(1)
    expect(result.current.staleNotice).toBe(true)

    await advance(MATCHUPS_POLL_INTERVAL_MS)
    expect(result.current.staleNotice).toBe(false)
  })

  it('enters error state when the first load fails, and retry recovers', async () => {
    const { result } = setup([errResult, okResult('final')])
    await flush()
    expect(result.current.state).toBe('error')
    expect(result.current.failureReason).toBe('error')
    expect(result.current.staleNotice).toBe(false)

    act(() => result.current.retry())
    expect(result.current.state).toBe('loading')
    await flush()
    expect(result.current.state).toBe('ready')
    expect(result.current.failureReason).toBeNull()
  })

  it('reports not_found as the failure reason', async () => {
    const { result } = setup([{ ok: false, reason: 'not_found', message: 'nope' }])
    await flush()
    expect(result.current.state).toBe('error')
    expect(result.current.failureReason).toBe('not_found')
  })

  it('treats no_schedule as ready with no matchups', async () => {
    const { result } = setup([{ ok: false, reason: 'no_schedule', message: 'none' }])
    await flush()
    expect(result.current.state).toBe('ready')
    expect(result.current.matchups).toEqual([])
  })

  it('clamps setSelectedWeek to the season range and refetches', async () => {
    const { result, loadMatchups } = setup([okResult('final')], '/leagues/l1/matchups?week=2')
    await flush()
    expect(result.current.selectedWeek).toBe(2)
    act(() => result.current.setSelectedWeek(99))
    await flush()
    expect(result.current.selectedWeek).toBe(10)
    expect(loadMatchups).toHaveBeenLastCalledWith('l1', 10)
  })
})
