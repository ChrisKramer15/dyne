import type { SupabaseClient } from '@supabase/supabase-js'
import { withTimeout } from '../../../auth/authService'
import type { LoadMatchupsResult } from './matchupsData'

export interface MatchupService {
  /** Matchups for one league/week, scoped to the signed-in user's leagues. Never rejects. */
  loadMatchups(leagueId: string, week: number): Promise<LoadMatchupsResult>
}

export const MATCHUPS_FAILURE_MESSAGE = 'Matchups could not be loaded.'
const NOT_FOUND_MESSAGE = 'League not found.'

const NO_SCHEDULE_MESSAGE = 'The season has not started yet.'

const failure = (): LoadMatchupsResult => ({ ok: false, reason: 'error', message: MATCHUPS_FAILURE_MESSAGE })

export function createMatchupService(client: SupabaseClient): MatchupService {
  return {
    async loadMatchups(leagueId) {
      try {
        const { data: session } = await withTimeout(client.auth.getSession())
        const userId = session.session?.user.id
        if (!userId) return failure()

        // Membership check; non-members and unknown leagues are indistinguishable.
        const { data, error } = await withTimeout(
          Promise.resolve(
            client
              .from('league_members')
              .select('user_id')
              .eq('league_id', leagueId)
              .eq('user_id', userId)
              .maybeSingle(),
          ),
        )
        if (error) return failure()
        if (!data) return { ok: false, reason: 'not_found', message: NOT_FOUND_MESSAGE }

        // Stub: no schedule/team tables yet, so every member sees the "season not started" state.
        return { ok: false, reason: 'no_schedule', message: NO_SCHEDULE_MESSAGE }
      } catch {
        return failure()
      }
    },
  }
}

let instance: MatchupService | null = null

/** App-wide service; the Supabase client is imported on first use so importing needs no env vars. */
export function getDefaultMatchupService(): MatchupService {
  instance ??= {
    async loadMatchups(leagueId, week) {
      try {
        const { supabase } = await import('../../../supabase')
        return await createMatchupService(supabase).loadMatchups(leagueId, week)
      } catch {
        return failure()
      }
    },
  }
  return instance
}
