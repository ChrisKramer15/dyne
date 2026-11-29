import { Fragment, useEffect, useMemo, useState } from 'react'
import '../../App.css'
import './players.css'
import LeagueBottomNav from '../../shared/LeagueBottomNav'
import { Pager } from '../../shared/Pager'
import {
  columnsFor,
  formatCell,
  parseNumberFilter,
  type ColumnDef,
  type StatView,
} from './playerColumns'
import {
  PLAYERS_PER_PAGE,
  levelLabel,
  orderedStats,
  sortLines,
  type MlbTeam,
  type PlayerRow,
  type StatLine,
} from './playerData'
import type { PlayerQuery, PlayerService, SortState } from './playerService'
import { usePlayerSearch, usePlayerStats, useTeams } from './usePlayerSearch'

const FILTER_DEBOUNCE_MS = 300

const VIEWS: readonly { id: StatView; label: string }[] = [
  { id: 'hitting', label: 'Hitting' },
  { id: 'pitching', label: 'Pitching' },
  { id: 'all', label: 'All players' },
]

type Filters = Readonly<Record<string, string>>

function sameFilters(a: Filters, b: Filters): boolean {
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k])
}

/** Numbers sort high to low on the first click, everything else A to Z. */
function nextSort(current: SortState | null, col: ColumnDef): SortState | null {
  const first = col.kind === 'number' ? 'desc' : 'asc'
  if (!current || current.key !== col.key) return { key: col.key, direction: first }
  if (current.direction === first) return { key: col.key, direction: first === 'asc' ? 'desc' : 'asc' }
  return null
}

function StatDetail({ lines, teamsById }: { lines: readonly StatLine[]; teamsById: ReadonlyMap<number, MlbTeam> }) {
  if (lines.length === 0) return <p className="player-no-stats">No stats recorded.</p>
  return (
    <div className="player-detail">
      {sortLines(lines).map((line) => {
        const team = line.teamId === null ? undefined : teamsById.get(line.teamId)
        return (
          <section key={`${line.season}-${line.sportId}-${line.group}`} className="stat-block">
            <h3 className="stat-block-title">
              {line.season} {levelLabel(line.sportId)} {line.group}
              {team ? <span className="stat-block-team"> · {team.name}</span> : null}
            </h3>
            <dl className="stat-grid">
              {orderedStats(line).map((s) => (
                <div key={s.key} className="stat-cell">
                  <dt>{s.label}</dt>
                  <dd>{s.value}</dd>
                </div>
              ))}
            </dl>
          </section>
        )
      })}
    </div>
  )
}

function ExpandedStats({
  service,
  playerId,
  teamsById,
}: {
  service: PlayerService | undefined
  playerId: number
  teamsById: ReadonlyMap<number, MlbTeam>
}) {
  const stats = usePlayerStats(service, playerId)
  if (stats.status === 'loading') return <p role="status">Loading stats...</p>
  if (stats.status === 'error') return <p role="alert">{stats.message}</p>
  return <StatDetail lines={stats.lines} teamsById={teamsById} />
}

function FilterCell({
  col,
  value,
  onChange,
}: {
  col: ColumnDef
  value: string
  onChange: (value: string) => void
}) {
  const label = `Filter ${col.title}`
  if (col.kind === 'select') {
    return (
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">All</option>
        {(col.options ?? []).map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    )
  }
  const invalid = col.kind === 'number' && parseNumberFilter(value) === null
  return (
    <input
      type="text"
      aria-label={label}
      aria-invalid={invalid || undefined}
      autoComplete="off"
      spellCheck={false}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  )
}

export default function PlayersPage({ leagueId, service }: { leagueId: string; service?: PlayerService }) {
  const [view, setView] = useState<StatView>('hitting')
  const [drafts, setDrafts] = useState<Filters>({})
  const [applied, setApplied] = useState<Filters>({})
  const [sort, setSort] = useState<SortState | null>(null)
  const [page, setPage] = useState(0)
  const [expanded, setExpanded] = useState<ReadonlySet<number>>(new Set())

  // Wait for a pause in typing before querying, and go back to the first page.
  useEffect(() => {
    const t = setTimeout(() => {
      if (sameFilters(drafts, applied)) return
      setApplied(drafts)
      setPage(0)
    }, FILTER_DEBOUNCE_MS)
    return () => clearTimeout(t)
  }, [drafts, applied])

  const query = useMemo<PlayerQuery>(() => ({ view, filters: applied, sort }), [view, applied, sort])
  const result = usePlayerSearch(service, query, page)
  const teams = useTeams(service)

  const teamsById = useMemo(
    () => new Map((teams.status === 'ready' ? teams.teams : []).map((t) => [t.id, t])),
    [teams],
  )
  const orgOptions = useMemo(
    () =>
      (teams.status === 'ready' ? teams.teams : [])
        .filter((t) => t.sportId === 1)
        .map((t) => ({ value: String(t.id), label: t.name }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [teams],
  )
  const columns = useMemo(
    () => columnsFor(view).map((c) => (c.key === 'org_name' ? { ...c, options: orgOptions } : c)),
    [view, orgOptions],
  )

  const filterCount = columns.filter((c) => (drafts[c.key] ?? '').trim() !== '').length
  const pageCount = result.status === 'ready' ? Math.max(1, Math.ceil(result.total / PLAYERS_PER_PAGE)) : 1

  function setFilter(key: string, value: string) {
    setDrafts((d) => {
      const next = { ...d }
      if (value.trim() === '') delete next[key]
      else next[key] = value
      return next
    })
  }

  function changeView(next: StatView) {
    if (next === view) return
    setView(next)
    setPage(0)
    // A sort on a column the new view doesn't show would be invisible.
    if (sort && !columnsFor(next).some((c) => c.key === sort.key)) setSort(null)
  }

  function clearFilters() {
    setDrafts({})
    setApplied({})
    setPage(0)
  }

  function toggleExpanded(id: number) {
    setExpanded((s) => {
      const next = new Set(s)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }

  const renderRow = (row: PlayerRow) => {
    const open = expanded.has(row.id)
    return (
      <Fragment key={row.id}>
        <tr>
          {columns.map((col) =>
            col.key === 'full_name' ? (
              <th key={col.key} scope="row" className="col-name">
                <button
                  type="button"
                  className="row-toggle"
                  aria-expanded={open}
                  aria-label={`${open ? 'Hide' : 'Show'} all stats for ${row.fullName}`}
                  onClick={() => toggleExpanded(row.id)}
                >
                  <span aria-hidden="true">{open ? '-' : '+'}</span>
                </button>
                {row.fullName}
              </th>
            ) : (
              <td key={col.key} className={col.kind === 'number' ? 'num' : undefined}>
                {formatCell(col, row.cells[col.key])}
              </td>
            ),
          )}
        </tr>
        {open && (
          <tr className="detail-row">
            <td colSpan={columns.length}>
              <div className="detail-panel">
                <ExpandedStats service={service} playerId={row.id} teamsById={teamsById} />
              </div>
            </td>
          </tr>
        )}
      </Fragment>
    )
  }

  return (
    <div className="app-shell">
      <main className="home-main players-main">
        <header className="home-header">
          <h1 className="wordmark page-title" tabIndex={-1}>
            Players
          </h1>
        </header>

        <div className="players-toolbar">
          <div className="view-tabs" role="group" aria-label="Stat view">
            {VIEWS.map((v) => (
              <button
                key={v.id}
                type="button"
                className="view-tab"
                aria-pressed={v.id === view}
                onClick={() => changeView(v.id)}
              >
                {v.label}
              </button>
            ))}
          </div>
          {filterCount > 0 && (
            <button type="button" className="player-clear" onClick={clearFilters}>
              Clear filters ({filterCount})
            </button>
          )}
        </div>

        <p className="table-hint">
          Click a column heading to sort. Type in the boxes under the headings to filter. Number columns accept{' '}
          <code>&gt;10</code>, <code>&gt;=10</code>, <code>&lt;5</code>, <code>=3</code> or <code>10..20</code>.
        </p>

        {result.status === 'loading' && <p role="status">Loading players...</p>}
        {result.status === 'error' && <p role="alert">{result.message}</p>}
        {teams.status === 'error' && <p role="alert">Organizations could not be loaded.</p>}
        {result.status === 'ready' && (
          <p className="player-count" role="status">
            {result.total.toLocaleString()} {result.total === 1 ? 'player' : 'players'}
          </p>
        )}

        <Pager label="Players pages" page={page} pageCount={pageCount} onPageChange={setPage} />

        <div className="table-wrap" role="region" aria-label="Players table" tabIndex={0}>
          <table className="player-table">
            <thead>
              <tr>
                {columns.map((col) => {
                  const active = sort?.key === col.key ? sort : null
                  return (
                    <th
                      key={col.key}
                      scope="col"
                      className={`${col.key === 'full_name' ? 'col-name ' : ''}${col.kind === 'number' ? 'num' : ''}`}
                      aria-sort={active ? (active.direction === 'asc' ? 'ascending' : 'descending') : undefined}
                    >
                      <button
                        type="button"
                        className="sort-btn"
                        title={col.title}
                        onClick={() => {
                          setSort(nextSort(sort, col))
                          setPage(0)
                        }}
                      >
                        {col.label}
                        <span className="sort-mark" aria-hidden="true">
                          {active ? (active.direction === 'asc' ? '\u25B2' : '\u25BC') : ''}
                        </span>
                      </button>
                    </th>
                  )
                })}
              </tr>
              <tr className="filter-row">
                {columns.map((col) => (
                  <td key={col.key} className={col.key === 'full_name' ? 'col-name' : undefined}>
                    <FilterCell col={col} value={drafts[col.key] ?? ''} onChange={(v) => setFilter(col.key, v)} />
                  </td>
                ))}
              </tr>
            </thead>
            <tbody>{result.status === 'ready' && result.rows.map(renderRow)}</tbody>
          </table>
          {result.status === 'ready' && result.rows.length === 0 && (
            <p className="empty-state">No players match these filters.</p>
          )}
        </div>

        <Pager label="Players pages" page={page} pageCount={pageCount} onPageChange={setPage} />
      </main>
      <LeagueBottomNav leagueId={leagueId} />
    </div>
  )
}
