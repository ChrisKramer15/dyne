export const PLAYERS_PER_PAGE = 50

export type StatGroup = 'hitting' | 'pitching'
export type StatValue = string | number

export interface MlbTeam {
  id: number
  name: string
  abbreviation: string | null
  sportId: number
  sportName: string | null
  /** The MLB club that owns this team; an MLB team points at itself. */
  parentOrgId: number | null
}

/** One player's season line at one level, hitting or pitching. */
export interface StatLine {
  playerId: number
  season: number
  sportId: number
  group: StatGroup
  teamId: number | null
  stats: Readonly<Record<string, StatValue>>
}

export type Cell = string | number | boolean | null

/** One table row: the raw column values of the `mlb_player_table` view, by column key. */
export interface PlayerRow {
  id: number
  fullName: string
  cells: Readonly<Record<string, Cell>>
}

export interface Option {
  value: string
  label: string
}

export const LEVELS: readonly Option[] = [
  { value: '1', label: 'MLB' },
  { value: '11', label: 'Triple-A' },
  { value: '12', label: 'Double-A' },
  { value: '13', label: 'High-A' },
  { value: '14', label: 'Single-A' },
  { value: '16', label: 'Rookie' },
]

export function levelLabel(sportId: number): string {
  return LEVELS.find((l) => Number(l.value) === sportId)?.label ?? `Level ${sportId}`
}

export const POSITIONS: readonly Option[] = [
  { value: 'P', label: 'P' },
  { value: 'C', label: 'C' },
  { value: '1B', label: '1B' },
  { value: '2B', label: '2B' },
  { value: '3B', label: '3B' },
  { value: 'SS', label: 'SS' },
  { value: 'LF', label: 'LF' },
  { value: 'CF', label: 'CF' },
  { value: 'RF', label: 'RF' },
  { value: 'OF', label: 'OF' },
  { value: 'IF', label: 'IF' },
  { value: 'DH', label: 'DH' },
  { value: 'TWP', label: 'TWP' },
]

export const BATS: readonly Option[] = [
  { value: 'R', label: 'R' },
  { value: 'L', label: 'L' },
  { value: 'S', label: 'S' },
]

export const THROWS: readonly Option[] = BATS.filter((o) => o.value !== 'S')

/** Stats listed first (in this order) in the expanded view; every other stat follows. */
const FEATURED_KEYS: Readonly<Record<StatGroup, readonly string[]>> = {
  hitting: [
    'gamesPlayed', 'plateAppearances', 'atBats', 'runs', 'hits', 'doubles', 'triples', 'homeRuns',
    'rbi', 'baseOnBalls', 'strikeOuts', 'stolenBases', 'caughtStealing', 'avg', 'obp', 'slg', 'ops',
  ],
  pitching: [
    'gamesPlayed', 'gamesStarted', 'wins', 'losses', 'saves', 'holds', 'inningsPitched', 'strikeOuts',
    'baseOnBalls', 'hits', 'earnedRuns', 'homeRuns', 'era', 'whip',
  ],
}

const LABELS: Readonly<Record<string, string>> = {
  gamesPlayed: 'G',
  gamesStarted: 'GS',
  plateAppearances: 'PA',
  atBats: 'AB',
  runs: 'R',
  hits: 'H',
  doubles: '2B',
  triples: '3B',
  homeRuns: 'HR',
  rbi: 'RBI',
  baseOnBalls: 'BB',
  strikeOuts: 'SO',
  stolenBases: 'SB',
  caughtStealing: 'CS',
  avg: 'AVG',
  obp: 'OBP',
  slg: 'SLG',
  ops: 'OPS',
  wins: 'W',
  losses: 'L',
  saves: 'SV',
  holds: 'HLD',
  inningsPitched: 'IP',
  earnedRuns: 'ER',
  era: 'ERA',
  whip: 'WHIP',
}

/** Short label for a stat key; unknown keys become spaced Title Case ("groundOuts" -> "Ground Outs"). */
export function statLabel(key: string): string {
  const known = LABELS[key]
  if (known) return known
  const spaced = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2')
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

/** Every primitive stat in a line: featured stats first, then the rest alphabetically by key. */
export function orderedStats(line: StatLine): { key: string; label: string; value: StatValue }[] {
  const featured = FEATURED_KEYS[line.group].filter((k) => k in line.stats)
  const rest = Object.keys(line.stats)
    .filter((k) => !featured.includes(k))
    .sort()
  return [...featured, ...rest].map((key) => ({ key, label: statLabel(key), value: line.stats[key] }))
}

/** Newest season first, then highest level first, hitting before pitching. */
export function sortLines(lines: readonly StatLine[]): StatLine[] {
  return [...lines].sort(
    (a, b) =>
      b.season - a.season ||
      a.sportId - b.sportId ||
      (a.group === b.group ? 0 : a.group === 'hitting' ? -1 : 1),
  )
}
