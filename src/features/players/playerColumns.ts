import { BATS, LEVELS, POSITIONS, THROWS, levelLabel, type Cell, type Option } from './playerData'

/** Which stat columns the table shows. 'all' is bio only and lists every player. */
export type StatView = 'hitting' | 'pitching' | 'all'

export type ColumnKind = 'text' | 'select' | 'number'
export type CellFormat = 'text' | 'int' | 'rate3' | 'rate2' | 'ip' | 'level'

export interface ColumnDef {
  /** Column of the `mlb_player_table` view: shown, sorted and (unless filterKey is set) filtered on. */
  key: string
  /** View column the filter applies to, when it differs from `key` (e.g. organization name vs id). */
  filterKey?: string
  /** Columns to sort by instead of `key` (name sorts by last name, then first). */
  sortKeys?: readonly string[]
  label: string
  /** Full name for tooltips and accessible names. */
  title: string
  kind: ColumnKind
  format: CellFormat
  /** Fixed choices for select filters. Organization options are supplied at run time. */
  options?: readonly Option[]
}

export const BIO_COLUMNS: readonly ColumnDef[] = [
  { key: 'full_name', sortKeys: ['last_name', 'first_name'], label: 'Player', title: 'Player name', kind: 'text', format: 'text' },
  { key: 'position', label: 'Pos', title: 'Position', kind: 'select', format: 'text', options: POSITIONS },
  { key: 'team_name', label: 'Team', title: 'Current team', kind: 'text', format: 'text' },
  { key: 'sport_id', label: 'Level', title: 'Current level', kind: 'select', format: 'level', options: LEVELS },
  { key: 'org_name', filterKey: 'org_id', label: 'Org', title: 'MLB organization', kind: 'select', format: 'text' },
  { key: 'age', label: 'Age', title: 'Age', kind: 'number', format: 'int' },
  { key: 'bats', label: 'B', title: 'Bats', kind: 'select', format: 'text', options: BATS },
  { key: 'throws', label: 'T', title: 'Throws', kind: 'select', format: 'text', options: THROWS },
]

const num = (key: string, label: string, title: string, format: CellFormat = 'int'): ColumnDef => ({
  key,
  label,
  title,
  kind: 'number',
  format,
})

export const HITTING_COLUMNS: readonly ColumnDef[] = [
  num('hit_season', 'Season', 'Stats season'),
  { key: 'hit_sport_id', label: 'Stat lvl', title: 'Level the stats are from', kind: 'select', format: 'level', options: LEVELS },
  num('hit_g', 'G', 'Games'),
  num('hit_pa', 'PA', 'Plate appearances'),
  num('hit_ab', 'AB', 'At bats'),
  num('hit_r', 'R', 'Runs'),
  num('hit_h', 'H', 'Hits'),
  num('hit_2b', '2B', 'Doubles'),
  num('hit_3b', '3B', 'Triples'),
  num('hit_hr', 'HR', 'Home runs'),
  num('hit_rbi', 'RBI', 'Runs batted in'),
  num('hit_bb', 'BB', 'Walks'),
  num('hit_so', 'SO', 'Strikeouts'),
  num('hit_sb', 'SB', 'Stolen bases'),
  num('hit_cs', 'CS', 'Caught stealing'),
  num('hit_avg', 'AVG', 'Batting average', 'rate3'),
  num('hit_obp', 'OBP', 'On-base percentage', 'rate3'),
  num('hit_slg', 'SLG', 'Slugging percentage', 'rate3'),
  num('hit_ops', 'OPS', 'On-base plus slugging', 'rate3'),
]

export const PITCHING_COLUMNS: readonly ColumnDef[] = [
  num('pit_season', 'Season', 'Stats season'),
  { key: 'pit_sport_id', label: 'Stat lvl', title: 'Level the stats are from', kind: 'select', format: 'level', options: LEVELS },
  num('pit_g', 'G', 'Games'),
  num('pit_gs', 'GS', 'Games started'),
  num('pit_w', 'W', 'Wins'),
  num('pit_l', 'L', 'Losses'),
  num('pit_sv', 'SV', 'Saves'),
  num('pit_hld', 'HLD', 'Holds'),
  num('pit_ip', 'IP', 'Innings pitched', 'ip'),
  num('pit_h', 'H', 'Hits allowed'),
  num('pit_er', 'ER', 'Earned runs'),
  num('pit_hr', 'HR', 'Home runs allowed'),
  num('pit_bb', 'BB', 'Walks'),
  num('pit_so', 'SO', 'Strikeouts'),
  num('pit_era', 'ERA', 'Earned run average', 'rate2'),
  num('pit_whip', 'WHIP', 'Walks plus hits per inning', 'rate2'),
]

export function columnsFor(view: StatView): readonly ColumnDef[] {
  if (view === 'hitting') return [...BIO_COLUMNS, ...HITTING_COLUMNS]
  if (view === 'pitching') return [...BIO_COLUMNS, ...PITCHING_COLUMNS]
  return BIO_COLUMNS
}

/** Column of the view that decides whether a player has stats of this kind (null: everyone is listed). */
export function statPresenceKey(view: StatView): string | null {
  if (view === 'hitting') return 'hit_sport_id'
  if (view === 'pitching') return 'pit_sport_id'
  return null
}

/** Display text for a cell; missing values show as a dash. */
export function formatCell(col: ColumnDef, value: Cell | undefined): string {
  if (value === null || value === undefined || value === '') return '-'
  const n = Number(value)
  switch (col.format) {
    case 'int':
      return Number.isFinite(n) ? String(n) : String(value)
    case 'rate3': {
      if (!Number.isFinite(n)) return String(value)
      const s = n.toFixed(3)
      return s.startsWith('0.') ? s.slice(1) : s
    }
    case 'rate2':
      return Number.isFinite(n) ? n.toFixed(2) : String(value)
    case 'ip':
      return Number.isFinite(n) ? n.toFixed(1) : String(value)
    case 'level':
      return Number.isFinite(n) ? levelLabel(n) : String(value)
    default:
      return String(value)
  }
}

export type NumberOp = 'eq' | 'gt' | 'gte' | 'lt' | 'lte'
export interface NumberCondition {
  op: NumberOp
  value: number
}

const OPS: Readonly<Record<string, NumberOp>> = { '>=': 'gte', '<=': 'lte', '>': 'gt', '<': 'lt', '=': 'eq' }
const NUMBER = String.raw`\d*\.?\d+`

/**
 * Parses a number filter: `>10`, `>=.300`, `<5`, `<=5`, `=3`, a bare `3`, or a
 * range `10..20` / `10-20` (inclusive). Empty input gives no conditions; text
 * that is not a valid filter gives null.
 */
export function parseNumberFilter(input: string): NumberCondition[] | null {
  const text = input.trim()
  if (text === '') return []
  const range = new RegExp(`^(${NUMBER})\\s*(?:\\.\\.|-)\\s*(${NUMBER})$`).exec(text)
  if (range) {
    return [
      { op: 'gte', value: Number(range[1]) },
      { op: 'lte', value: Number(range[2]) },
    ]
  }
  const single = new RegExp(`^(>=|<=|>|<|=)?\\s*(-?${NUMBER})$`).exec(text)
  if (single) return [{ op: OPS[single[1] ?? '='], value: Number(single[2]) }]
  return null
}
