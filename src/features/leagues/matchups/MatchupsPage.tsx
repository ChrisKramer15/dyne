import { useMemo, useState } from 'react'
import '../../../App.css'
import { useAuth } from '../../../auth/authContext'
import NotFoundView from '../../../routing/NotFoundView'
import LeagueBottomNav from '../../../shared/LeagueBottomNav'
import { LEAGUE_TYPE_ACCENT } from '../leaguesData'
import { useMyLeagues } from '../useMyLeagues'
import MatchupCard from './MatchupCard'
import MatchupDetail from './MatchupDetail'
import { splitMyMatchup } from './matchupHelpers'
import type { Matchup, PlayerLine } from './matchupsData'
import { MATCHUPS_FAILURE_MESSAGE } from './matchupService'
import PlayerStatBreakdown from './PlayerStatBreakdown'
import type { ScoringMap } from './scoreCalculator'
import { useMatchups } from './useMatchups'
import WeekSelector from './WeekSelector'

/**
 * Default baseball roster slot order. The repo has no per-league roster or scoring data
 * available to this page yet (the matchup service is a stub), so these constants stand in
 * until the service exposes the league's `roster` and `scoring` settings.
 */
const DEFAULT_SLOT_ORDER: string[] = [
  'C', '1B', '2B', '3B', 'SS', 'OF', 'OF', 'OF', 'UTIL', 'SP', 'SP', 'RP', 'RP',
]

/** Default points per stat, using the same keys as League.scoring. */
const DEFAULT_SCORING: ScoringMap = {
  h_runs: 1,
  h_hits: 1,
  h_homeRuns: 4,
  h_rbi: 1,
  h_walks: 1,
  h_stolenBases: 2,
  h_strikeouts: -0.5,
  p_inningsPitched: 3,
  p_wins: 5,
  p_saves: 5,
  p_strikeouts: 1,
  p_earnedRuns: -2,
  p_hitsAllowed: -1,
  p_walks: -1,
}

/** The signed-in user's team id, found by owner across every matchup of the week. */
function findViewerTeamId(matchups: readonly Matchup[], userId: string | null | undefined): string | null {
  if (!userId) return null
  for (const matchup of matchups) {
    for (const team of matchup.teams ?? []) {
      if (team.userId === userId) return team.id
    }
  }
  return null
}

function findPlayer(matchup: Matchup, playerId: string): PlayerLine | null {
  for (const roster of matchup.rosters ?? []) {
    const player = roster.players.find((p) => p.playerId === playerId)
    if (player) return player
  }
  return null
}

/** A league's weekly matchups: the user's matchup, the rest of the scoreboard and a roster detail view. */
export default function MatchupsPage({ leagueId }: { leagueId: string }) {
  const auth = useAuth()
  const userId = auth.status === 'authenticated' ? auth.userId : null
  // The league's accent comes from its type, as on the Leagues and home pages; until it loads the CSS fallback applies.
  const myLeagues = useMyLeagues(undefined).state
  const league = myLeagues.status === 'ready' ? myLeagues.leagues.find((l) => l.id === leagueId) : undefined
  const accentClass = league ? ` accent-${LEAGUE_TYPE_ACCENT[league.leagueType]}` : ''
  const { state, season, matchups, selectedWeek, setSelectedWeek, staleNotice, failureReason, retry } =
    useMatchups(leagueId)

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null)

  const viewerTeamId = useMemo(() => findViewerTeamId(matchups, userId), [matchups, userId])
  const { mine, others } = useMemo(() => splitMyMatchup(matchups, viewerTeamId), [matchups, viewerTeamId])

  // A selection that is no longer in the week's list falls back to My_Matchup.
  const selectedOther = selectedId ? others.find((m) => m.id === selectedId && !m.bye) : undefined
  const shown = selectedOther ?? mine
  const selectedPlayer = shown && selectedPlayerId ? findPlayer(shown, selectedPlayerId) : null

  if (failureReason === 'not_found') return <NotFoundView />

  const selectMatchup = (id: string | null) => {
    setSelectedId(id)
    setSelectedPlayerId(null)
  }
  const changeWeek = (week: number) => {
    selectMatchup(null)
    setSelectedWeek(week)
  }

  let content
  if (state === 'loading') {
    content = (
      <p className="loading" role="status">
        Loading…
      </p>
    )
  } else if (state === 'error') {
    content = (
      <div role="alert" className="conversation-error">
        <p>{MATCHUPS_FAILURE_MESSAGE}</p>
        <button type="button" onClick={retry}>
          Retry
        </button>
      </div>
    )
  } else if (!season) {
    content = (
      <p className="empty-state">The season has not started yet, so there are no matchups.</p>
    )
  } else {
    content = (
      <>
        <WeekSelector season={season} selectedWeek={selectedWeek} onChange={changeWeek} />
        {staleNotice && (
          <p className="stale-notice" role="status">
            Matchup data may be out of date.
          </p>
        )}

        {matchups.length === 0 ? (
          <p className="empty-state">No matchups are scheduled for Week {selectedWeek}.</p>
        ) : (
          <>
            <section className="dash-section" aria-label="My matchup">
              <h2>My matchup</h2>
              {mine ? (
                <MatchupCard matchup={mine} viewerTeamId={viewerTeamId} variant="mine" />
              ) : viewerTeamId === null ? (
                <p className="empty-state">You have no team in this league.</p>
              ) : (
                <p className="empty-state">You have no matchup in Week {selectedWeek}.</p>
              )}
            </section>

            <section className="dash-section" aria-label="Scoreboard">
              <h2>Scoreboard</h2>
              {others.length === 0 ? (
                <p className="empty-state">No other matchups this week.</p>
              ) : (
                <ul className="scoreboard-list">
                  {others.map((matchup) => (
                    <li key={matchup.id}>
                      {matchup.bye ? (
                        <MatchupCard matchup={matchup} viewerTeamId={viewerTeamId} variant="other" />
                      ) : (
                        <button
                          type="button"
                          className="scoreboard-select"
                          aria-pressed={selectedOther?.id === matchup.id}
                          onClick={() => selectMatchup(matchup.id)}
                        >
                          <MatchupCard matchup={matchup} viewerTeamId={viewerTeamId} variant="other" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {shown && (
              <section className="dash-section" aria-label="Matchup roster details">
                {selectedOther && (
                  <button type="button" className="matchup-return" onClick={() => selectMatchup(null)}>
                    {mine ? 'Back to my matchup' : 'Close matchup'}
                  </button>
                )}
                <MatchupDetail
                  matchup={shown}
                  isMine={shown === mine}
                  slotOrder={DEFAULT_SLOT_ORDER}
                  scoring={DEFAULT_SCORING}
                  onSelectPlayer={setSelectedPlayerId}
                />
                {selectedPlayer && <PlayerStatBreakdown player={selectedPlayer} scoring={DEFAULT_SCORING} />}
              </section>
            )}
          </>
        )}
      </>
    )
  }

  return (
    <div className={`app-shell${accentClass}`}>
      <main className="home-main">
        <header className="home-header">
          <h1 className="wordmark page-title" tabIndex={-1}>
            Matchups
          </h1>
        </header>
        {content}
      </main>
      <LeagueBottomNav leagueId={leagueId} />
    </div>
  )
}
