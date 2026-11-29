import { isViewerTeam, matchupOutcome } from './matchupHelpers'
import type { Matchup, MatchupStatus, Team } from './matchupsData'
import { formatPoints } from './scoreCalculator'

const STATUS_LABEL: Record<MatchupStatus, string> = {
  live: 'Live',
  upcoming: 'Upcoming',
  final: 'Final',
}

const PLACEHOLDER_SCORE = '--'

function formatStartTime(iso: string | null): string | null {
  if (!iso) return null
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

interface TeamRowProps {
  team: Team
  score: number
  status: MatchupStatus
  isWinner: boolean
  isTie: boolean
  isOwn: boolean
  showOwner: boolean
}

function TeamRow({ team, score, status, isWinner, isTie, isOwn, showOwner }: TeamRowProps) {
  const className = ['matchup-team', isWinner ? 'winner' : '', isOwn ? 'is-own' : ''].filter(Boolean).join(' ')
  return (
    <div className={className}>
      <div className="matchup-team-info">
        <span className="matchup-team-name">
          {team.name}
          {isOwn && <span className="visually-hidden"> (your team)</span>}
        </span>
        {showOwner && <span className="matchup-team-owner">{team.ownerDisplayName}</span>}
      </div>
      <span className="matchup-team-score">
        {status === 'upcoming' ? PLACEHOLDER_SCORE : formatPoints(score)}
      </span>
      {isWinner && <span className="matchup-winner-label">Winner</span>}
      {isTie && <span className="matchup-tie-label">Tie</span>}
    </div>
  )
}

export interface MatchupCardProps {
  matchup: Matchup
  viewerTeamId: string | null
  variant: 'mine' | 'other'
}

export function MatchupCard({ matchup, viewerTeamId, variant }: MatchupCardProps) {
  const { status } = matchup

  if (matchup.bye) {
    const byeTeamId = matchup.bye.teamId
    const team = matchup.teams?.find((t) => t.id === byeTeamId)
    const isOwn = isViewerTeam(byeTeamId, viewerTeamId)
    return (
      <article
        className={`matchup-card matchup-card-${variant} matchup-card-bye${isOwn ? ' is-own' : ''}`}
        aria-label={`${team?.name ?? 'Team'}: Bye`}
      >
        <div className={`matchup-team${isOwn ? ' is-own' : ''}`}>
          <span className="matchup-team-name">
            {team?.name ?? 'Team'}
            {isOwn && <span className="visually-hidden"> (your team)</span>}
          </span>
          <span className="matchup-bye-label">Bye</span>
        </div>
      </article>
    )
  }

  const outcome = matchupOutcome(matchup)
  const isTie = outcome.kind === 'tie'
  const startTime = status === 'upcoming' ? formatStartTime(matchup.startTime) : null
  const showOwner = variant === 'mine'
  const [teamA, teamB] = matchup.teams
  const ownsEither = isViewerTeam(teamA.id, viewerTeamId) || isViewerTeam(teamB.id, viewerTeamId)

  return (
    <article
      className={`matchup-card matchup-card-${variant}${ownsEither ? ' has-own' : ''}`}
      aria-label={`${teamA.name} vs ${teamB.name}`}
    >
      <div className="matchup-card-header">
        <span className={`status-badge status-${status}`}>{STATUS_LABEL[status]}</span>
        {startTime && (
          <time className="matchup-start-time" dateTime={matchup.startTime ?? undefined}>
            {startTime}
          </time>
        )}
      </div>
      {matchup.teams.map((team, i) => (
        <TeamRow
          key={team.id}
          team={team}
          score={matchup.scores[i]}
          status={status}
          isWinner={outcome.kind === 'winner' && outcome.winnerIndex === i}
          isTie={isTie}
          isOwn={isViewerTeam(team.id, viewerTeamId)}
          showOwner={showOwner}
        />
      ))}
    </article>
  )
}

export default MatchupCard
