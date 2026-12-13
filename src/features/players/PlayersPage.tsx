import '../../App.css'
import LeagueBottomNav from '../../shared/LeagueBottomNav'

/** Intentionally blank: all player data has been removed. */
export default function PlayersPage({ leagueId }: { leagueId: string }) {
  return (
    <div className="app-shell">
      <main className="home-main" />
      <LeagueBottomNav leagueId={leagueId} />
    </div>
  )
}
