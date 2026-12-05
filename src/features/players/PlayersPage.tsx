import '../../App.css'
import LeagueBottomNav from '../../shared/LeagueBottomNav'

export default function PlayersPage({ leagueId }: { leagueId: string }) {
  return (
    <div className="app-shell">
      <main className="home-main">
        <header className="home-header">
          <h1 className="wordmark page-title" tabIndex={-1}>
            Players
          </h1>
        </header>
      </main>
      <LeagueBottomNav leagueId={leagueId} />
    </div>
  )
}
