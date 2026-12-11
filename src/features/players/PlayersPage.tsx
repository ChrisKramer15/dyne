import { useEffect, useState } from 'react'
import '../../App.css'
import LeagueBottomNav from '../../shared/LeagueBottomNav'
import Modal from '../../shared/Modal'
import { Pager } from '../../shared/Pager'
import {
  EMPTY_FILTERS,
  LEVELS,
  POSITIONS,
  getDefaultPlayerLoader,
  type Player,
  type PlayerFilters,
  type PlayerLoader,
} from './playerLoader'

export const PLAYERS_PER_PAGE = 25
/** How long typing must pause before the name search runs. */
export const SEARCH_DEBOUNCE_MS = 300

/** Identifies a page of results, so stale results are never shown for a different page or filter. */
type Loaded =
  | { key: string; status: 'error'; message: string }
  | { key: string; status: 'ready'; players: readonly Player[]; total: number }

const dash = '—'

function fullName(p: Player): string {
  return `${p.firstName} ${p.lastName}`
}

function initials(p: Player): string {
  return (p.firstName.charAt(0) + p.lastName.charAt(0)).toUpperCase()
}

function birthplace(p: Player): string {
  return [p.birthCity, p.birthStateProvince, p.birthCountry].filter(Boolean).join(', ') || dash
}

function PlayerDetails({ player: p }: { player: Player }) {
  const rows: [string, string][] = [
    ['Organization', p.currentOrg ?? dash],
    ['Status', p.status ?? dash],
    ['Active', p.active ? 'Yes' : 'No'],
    ['Bats / Throws', `${p.bats ?? dash} / ${p.throws ?? dash}`],
    ['Height', p.height ?? dash],
    ['Weight', p.weight === null ? dash : `${p.weight} lbs`],
    ['Born', p.birthDate ?? dash],
    ['Birthplace', birthplace(p)],
    ['MLB debut', p.mlbDebutDate ?? dash],
    ['Last season seen', p.lastSeasonSeen === null ? dash : String(p.lastSeasonSeen)],
    ['Last level seen', p.lastLevelSeen ?? dash],
  ]
  return (
    <section className="modal-section">
      <div className="player-initials" aria-hidden="true">
        {initials(p)}
      </div>
      <dl className="player-details">
        {rows.map(([label, value]) => (
          <div key={label} className="player-detail">
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

export default function PlayersPage({
  leagueId,
  loader,
}: {
  leagueId: string
  loader?: PlayerLoader
}) {
  const [page, setPage] = useState(0)
  const [filters, setFilters] = useState<PlayerFilters>(EMPTY_FILTERS)
  const [nameInput, setNameInput] = useState('')
  const [orgs, setOrgs] = useState<readonly string[]>([])
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [selected, setSelected] = useState<Player | null>(null)

  // Organization options. If this fails the filter just offers "All organizations".
  useEffect(() => {
    let cancelled = false
    void (loader ?? getDefaultPlayerLoader()).loadOrgs().then((res) => {
      if (!cancelled && res.ok) setOrgs(res.orgs)
    })
    return () => {
      cancelled = true
    }
  }, [loader])

  // Apply the name search once typing pauses.
  useEffect(() => {
    const trimmed = nameInput.trim()
    if (trimmed === filters.name) return
    const id = setTimeout(() => {
      setFilters((f) => ({ ...f, name: trimmed }))
      setPage(0)
    }, SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(id)
  }, [nameInput, filters.name])

  const key = JSON.stringify([page, filters])

  useEffect(() => {
    let cancelled = false
    void (loader ?? getDefaultPlayerLoader()).loadPage(page, PLAYERS_PER_PAGE, filters).then((res) => {
      if (cancelled) return
      setLoaded(
        res.ok
          ? { key, status: 'ready', players: res.players, total: res.total }
          : { key, status: 'error', message: res.reason },
      )
    })
    return () => {
      cancelled = true
    }
  }, [loader, page, filters, key])

  function setSelectFilter(field: 'org' | 'level' | 'position', value: string) {
    setFilters((f) => ({ ...f, [field]: value }))
    setPage(0)
  }

  function clearFilters() {
    setNameInput('')
    setFilters(EMPTY_FILTERS)
    setPage(0)
  }

  const filtering = nameInput.trim() !== '' || filters.org !== '' || filters.level !== '' || filters.position !== ''

  // Loading until a result arrives for the page and filters being shown.
  const state = loaded !== null && loaded.key === key ? loaded : ({ status: 'loading' } as const)
  const pageCount = state.status === 'ready' ? Math.max(1, Math.ceil(state.total / PLAYERS_PER_PAGE)) : 1

  return (
    <div className="app-shell">
      <main className="home-main">
        <header className="home-header">
          <h1 className="wordmark page-title" tabIndex={-1}>
            Players
          </h1>
        </header>
        <form className="player-filters" role="search" aria-label="Filter players" onSubmit={(e) => e.preventDefault()}>
          <label className="player-filter player-filter-name">
            <span>Search by name</span>
            <input
              type="search"
              value={nameInput}
              placeholder="e.g. Mike Trout"
              autoComplete="off"
              onChange={(e) => setNameInput(e.target.value)}
            />
          </label>
          <label className="player-filter">
            <span>Organization</span>
            <select value={filters.org} onChange={(e) => setSelectFilter('org', e.target.value)}>
              <option value="">All organizations</option>
              {orgs.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          </label>
          <label className="player-filter">
            <span>Level</span>
            <select value={filters.level} onChange={(e) => setSelectFilter('level', e.target.value)}>
              <option value="">All levels</option>
              {LEVELS.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label className="player-filter">
            <span>Position</span>
            <select value={filters.position} onChange={(e) => setSelectFilter('position', e.target.value)}>
              <option value="">All positions</option>
              {POSITIONS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>
          {filtering && (
            <button type="button" className="player-filter-clear" onClick={clearFilters}>
              Clear filters
            </button>
          )}
        </form>
        {state.status === 'ready' && (
          <p className="player-count" role="status">
            {state.total.toLocaleString()} {state.total === 1 ? 'player' : 'players'}
          </p>
        )}
        {state.status === 'loading' && <p role="status">Loading players…</p>}
        {state.status === 'error' && <p role="alert">{state.message}</p>}
        {state.status === 'ready' &&
          (state.players.length > 0 ? (
            <table className="player-table">
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Pos</th>
                  <th scope="col">Age</th>
                  <th scope="col">Team</th>
                </tr>
              </thead>
              <tbody>
                {state.players.map((p) => (
                  <tr key={p.id}>
                    <th scope="row">
                      <button type="button" className="player-name-btn" onClick={() => setSelected(p)}>
                        {fullName(p)}
                      </button>
                    </th>
                    <td>{p.position ?? dash}</td>
                    <td>{p.age ?? dash}</td>
                    <td>{p.currentTeam ?? dash}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="empty-state">{filtering ? 'No players match your filters.' : 'No players found.'}</p>
          ))}
        <Pager label="Players pages" page={page} pageCount={pageCount} onPageChange={setPage} />
      </main>
      <LeagueBottomNav leagueId={leagueId} />
      {selected && (
        <Modal title={fullName(selected)} onClose={() => setSelected(null)}>
          <PlayerDetails player={selected} />
        </Modal>
      )}
    </div>
  )
}
