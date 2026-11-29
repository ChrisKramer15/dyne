import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { clampWeek, resolveSelectedWeek } from './matchupHelpers'
import { getDefaultMatchupService, type MatchupService } from './matchupService'
import type { Matchup, SeasonInfo } from './matchupsData'

export const MATCHUPS_POLL_INTERVAL_MS = 30_000

export type MatchupsState = 'loading' | 'ready' | 'error'
export type MatchupsFailureReason = 'not_found' | 'error' | null

export interface UseMatchupsOptions {
  service?: MatchupService
}

export interface UseMatchupsResult {
  state: MatchupsState
  season: SeasonInfo | null
  matchups: Matchup[]
  selectedWeek: number
  setSelectedWeek: (week: number) => void
  /** True when a background refresh failed and the shown data may be out of date. */
  staleNotice: boolean
  /** Why the first load failed; 'not_found' means the page should render NotFoundView. */
  failureReason: MatchupsFailureReason
  retry: () => void
}

/** Week to request before the season range is known. */
function provisionalWeek(param: string | null): number {
  return param !== null && /^\d+$/.test(param) && Number.isSafeInteger(Number(param)) && Number(param) > 0
    ? Number(param)
    : 1
}

export function useMatchups(leagueId: string, options: UseMatchupsOptions = {}): UseMatchupsResult {
  const service = useMemo(() => options.service ?? getDefaultMatchupService(), [options.service])
  const [searchParams, setSearchParams] = useSearchParams()
  const weekParam = searchParams.get('week')

  const [state, setState] = useState<MatchupsState>('loading')
  const [season, setSeason] = useState<SeasonInfo | null>(null)
  const [matchups, setMatchups] = useState<Matchup[]>([])
  const [staleNotice, setStaleNotice] = useState(false)
  const [failureReason, setFailureReason] = useState<MatchupsFailureReason>(null)

  const selectedWeek = season ? resolveSelectedWeek(weekParam, season) : provisionalWeek(weekParam)

  const hasDataRef = useRef(false)
  const requestIdRef = useRef(0)
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const load = useCallback(
    async (week: number) => {
      const requestId = ++requestIdRef.current
      const result = await service.loadMatchups(leagueId, week)
      if (!mountedRef.current || requestId !== requestIdRef.current) return

      if (result.ok) {
        hasDataRef.current = true
        setSeason(result.season)
        setMatchups(result.matchups)
        setStaleNotice(false)
        setFailureReason(null)
        setState('ready')
      } else if (result.reason === 'no_schedule') {
        hasDataRef.current = true
        setMatchups([])
        setStaleNotice(false)
        setFailureReason(null)
        setState('ready')
      } else if (hasDataRef.current && result.reason === 'error') {
        // Background or week-change failure: keep the last good data.
        setStaleNotice(true)
      } else {
        setFailureReason(result.reason === 'not_found' ? 'not_found' : 'error')
        setState('error')
      }
    },
    [leagueId, service],
  )

  // A different league starts from scratch.
  useEffect(() => {
    hasDataRef.current = false
    setSeason(null)
    setMatchups([])
    setStaleNotice(false)
    setFailureReason(null)
    setState('loading')
  }, [leagueId, service])

  // Fetch on mount and whenever the selected week changes; previous data stays visible meanwhile.
  useEffect(() => {
    void load(selectedWeek)
  }, [load, selectedWeek])

  // Keep the URL's week parameter equal to the resolved week.
  useEffect(() => {
    if (!season || weekParam === String(selectedWeek)) return
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.set('week', String(selectedWeek))
        return next
      },
      { replace: true },
    )
  }, [season, selectedWeek, weekParam, setSearchParams])

  const setSelectedWeek = useCallback(
    (week: number) => {
      if (!Number.isInteger(week)) return
      const next = season ? clampWeek(week, season) : week
      setSearchParams((prev) => {
        const params = new URLSearchParams(prev)
        params.set('week', String(next))
        return params
      })
    },
    [season, setSearchParams],
  )

  const refreshRef = useRef<() => void>(() => {})
  refreshRef.current = () => {
    void load(selectedWeek)
  }

  const isLive = matchups.some((m) => m.status === 'live')

  // Poll only while something is live; pause while hidden and refresh immediately on return.
  useEffect(() => {
    if (!isLive) return
    let timer: ReturnType<typeof setInterval> | null = null
    const stop = () => {
      if (timer !== null) {
        clearInterval(timer)
        timer = null
      }
    }
    const start = () => {
      stop()
      timer = setInterval(() => refreshRef.current(), MATCHUPS_POLL_INTERVAL_MS)
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        stop()
      } else {
        refreshRef.current()
        start()
      }
    }
    if (document.visibilityState !== 'hidden') start()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      stop()
    }
  }, [isLive])

  const retry = useCallback(() => {
    if (!hasDataRef.current) setState('loading')
    void load(selectedWeek)
  }, [load, selectedWeek])

  return {
    state,
    season,
    matchups,
    selectedWeek,
    setSelectedWeek,
    staleNotice,
    failureReason,
    retry,
  }
}
