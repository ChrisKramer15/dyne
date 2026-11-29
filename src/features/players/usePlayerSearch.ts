import { useEffect, useState } from 'react'
import { PLAYERS_PER_PAGE, type MlbTeam, type PlayerRow, type StatLine } from './playerData'
import { getDefaultPlayerService, type PlayerQuery, type PlayerService } from './playerService'

export type PlayerSearch =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; rows: readonly PlayerRow[]; total: number }

/**
 * Loads one page of the player table. The previous page stays on screen while
 * the next one loads, so typing in a filter doesn't flash.
 */
export function usePlayerSearch(service: PlayerService | undefined, query: PlayerQuery, page: number): PlayerSearch {
  const [state, setState] = useState<PlayerSearch>({ status: 'loading' })
  useEffect(() => {
    let cancelled = false
    void (service ?? getDefaultPlayerService()).searchPlayers(query, page, PLAYERS_PER_PAGE).then((res) => {
      if (cancelled) return
      setState(res.ok ? { status: 'ready', rows: res.rows, total: res.total } : { status: 'error', message: res.reason })
    })
    return () => {
      cancelled = true
    }
  }, [service, query, page])
  return state
}

export type TeamsState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; teams: readonly MlbTeam[] }

/** Loads every team once; the organization filter and team names come from it. */
export function useTeams(service: PlayerService | undefined): TeamsState {
  const [state, setState] = useState<TeamsState>({ status: 'loading' })
  useEffect(() => {
    let cancelled = false
    void (service ?? getDefaultPlayerService()).loadTeams().then((res) => {
      if (!cancelled) setState(res.ok ? { status: 'ready', teams: res.teams } : { status: 'error' })
    })
    return () => {
      cancelled = true
    }
  }, [service])
  return state
}

export type PlayerStatsState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; lines: readonly StatLine[] }

/** Loads one player's complete stat lines, for the expanded row. */
export function usePlayerStats(service: PlayerService | undefined, playerId: number): PlayerStatsState {
  const [state, setState] = useState<PlayerStatsState>({ status: 'loading' })
  useEffect(() => {
    let cancelled = false
    void (service ?? getDefaultPlayerService()).loadStats([playerId]).then((res) => {
      if (!cancelled) setState(res.ok ? { status: 'ready', lines: res.lines } : { status: 'error', message: res.reason })
    })
    return () => {
      cancelled = true
    }
  }, [service, playerId])
  return state
}
