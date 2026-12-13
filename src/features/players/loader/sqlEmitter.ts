// Collects loader writes in memory and renders them as one SQL script, for hosts
// where Supabase is unreachable but the dashboard SQL editor is. Pure: no fs, no network.
import { lineToRow } from './playerStore.ts'
import type { PlayerStore } from './playerStore.ts'
import type { LevelSeasonLine, PlayerRow, TeamRow } from './types.ts'

export interface SqlEmitterStore extends PlayerStore {
  /** Renders everything collected so far as a single transactional script. */
  toSql(): string
  /** Renders the same script as several self-contained transactions, each at most maxBytes (UTF-8) where a single row allows. Teams and players come first, line chunks after. */
  toSqlParts(maxBytes: number): string[]
}

const CHUNK_SIZE = 500
const FALLBACK_SPORT_ID = 1

const encoder = new TextEncoder()

function byteLength(text: string): number {
  return encoder.encode(text).length
}

function quote(text: string): string {
  // Postgres text cannot hold NUL.
  return `'${text.replaceAll('\0', '').replaceAll("'", "''")}'`
}

/** Renders one value as a SQL literal. Objects and arrays become jsonb. */
function literal(value: unknown): string {
  if (value === null || value === undefined) return 'null'
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`Cannot render non-finite number ${value} as SQL`)
    return String(value)
  }
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  if (typeof value === 'string') return quote(value)
  return `${quote(JSON.stringify(value))}::jsonb`
}

/** Raw SQL fragment that is emitted as is (never built from data). */
const NOW = 'now()'

function insertStatements(
  table: string,
  columns: readonly string[],
  rows: ReadonlyArray<Record<string, unknown>>,
  conflictColumns: readonly string[],
  /** Columns left alone on conflict. Empty list with `doNothing` skips the update. */
  doNothing: boolean,
  /** When set, a statement is closed early once it would exceed this many bytes. */
  maxBytes?: number,
): string[] {
  const conflict = `on conflict (${conflictColumns.join(', ')})`
  const action = doNothing
    ? 'do nothing'
    : `do update set ${columns
        .filter((c) => !conflictColumns.includes(c))
        .map((c) => `${c} = excluded.${c}`)
        .join(', ')}`
  const head = `insert into public.${table} (${columns.join(', ')}) values\n`
  const tail = `\n${conflict} ${action};`
  const rendered = rows.map((r) => `  (${columns.map((c) => (r[c] === NOW ? NOW : literal(r[c]))).join(', ')})`)
  const parts: string[][] = []
  let current: string[] = []
  const overhead = byteLength(head) + byteLength(tail)
  let size = overhead
  for (const row of rendered) {
    const rowBytes = byteLength(row) + 2
    const full = current.length >= CHUNK_SIZE || (maxBytes !== undefined && current.length > 0 && size + rowBytes > maxBytes)
    if (full) {
      parts.push(current)
      current = []
      size = overhead
    }
    current.push(row)
    size += rowBytes
  }
  if (current.length > 0) parts.push(current)
  return parts.map((part) => head + part.join(',\n') + tail)
}

const TEAM_COLUMNS = ['id', 'sport_id', 'name', 'abbreviation', 'league_name', 'division_name', 'parent_org_id', 'updated_at']
const MINIMAL_TEAM_COLUMNS = ['id', 'sport_id', 'name']
const PLAYER_COLUMNS = [
  'id', 'full_name', 'first_name', 'last_name', 'jersey_number', 'birth_date', 'birth_city', 'birth_state',
  'birth_country', 'height', 'weight', 'bats', 'throws', 'primary_position_code', 'primary_position',
  'mlb_debut_date', 'draft_year', 'team_id', 'source_active', 'status', 'is_active', 'last_game_season',
  'reference_season', 'status_reason', 'status_updated_at', 'updated_at',
]
const LINE_COLUMNS = ['player_id', 'season', 'sport_id', 'stat_group', 'team_id', 'stats', 'team_splits', 'updated_at']

export function createSqlEmitterStore(): SqlEmitterStore {
  const fullTeams = new Map<number, TeamRow>()
  const minimalTeams = new Map<number, { id: number; sport_id: number; name: string }>()
  const players = new Map<number, PlayerRow>()
  const lines = new Map<string, ReturnType<typeof lineToRow>>()

  async function upsertTeams(rows: TeamRow[]) {
    for (const r of rows) fullTeams.set(r.id, r)
  }

  async function upsertPlayer(row: PlayerRow, playerLines: LevelSeasonLine[]) {
    // Same minimal-team rule as playerStore.ensureTeams.
    const sportByTeam = new Map<number, number>()
    for (const l of playerLines) {
      if (l.teamId !== null && !sportByTeam.has(l.teamId)) sportByTeam.set(l.teamId, l.sportId)
    }
    if (row.team_id !== null && !sportByTeam.has(row.team_id)) {
      const newest = [...playerLines].sort((a, b) => b.season - a.season)[0]
      sportByTeam.set(row.team_id, newest?.sportId ?? FALLBACK_SPORT_ID)
    }
    for (const [id, sport_id] of sportByTeam) {
      // A repeated insert with do nothing keeps the first row, so keep the first here too.
      if (!minimalTeams.has(id)) minimalTeams.set(id, { id, sport_id, name: `Team ${id}` })
    }
    players.set(row.id, row)
    for (const l of playerLines) {
      const r = lineToRow(l)
      lines.set(`${r.player_id}|${r.season}|${r.sport_id}|${r.stat_group}`, r)
    }
  }

  async function listStoredPlayers() {
    return []
  }

  async function setInactive() {
    // Nothing is emitted: the emitter never sees stored players.
  }

  /** Statements in dependency order. `firstLine` is the index of the first line statement. */
  function statementsFor(maxBytes?: number): { statements: string[]; firstLine: number } {
    // Parents first, so a chunk boundary cannot split a team from its parent_org_id target.
    const teamRows = [...fullTeams.values()]
      .sort((a, b) => Number(a.parent_org_id !== null) - Number(b.parent_org_id !== null))
      .map((r) => ({ ...r, updated_at: NOW }))
    const playerRows = [...players.values()].map((r) => ({ ...r, status_updated_at: NOW, updated_at: NOW }))
    const lineRows = [...lines.values()].map((r) => ({ ...r, updated_at: NOW }))

    const before = [
      ...insertStatements('mlb_teams', TEAM_COLUMNS, teamRows, ['id'], false, maxBytes),
      ...insertStatements('mlb_teams', MINIMAL_TEAM_COLUMNS, [...minimalTeams.values()], ['id'], true, maxBytes),
      ...insertStatements('mlb_players', PLAYER_COLUMNS, playerRows, ['id'], false, maxBytes),
    ]
    const lineStatements = insertStatements(
      'mlb_player_season_stats',
      LINE_COLUMNS,
      lineRows,
      ['player_id', 'season', 'sport_id', 'stat_group'],
      false,
      maxBytes,
    )
    return { statements: [...before, ...lineStatements], firstLine: before.length }
  }

  function toSql(): string {
    return ['begin;', ...statementsFor().statements, 'commit;', ''].join('\n')
  }

  function toSqlParts(maxBytes: number): string[] {
    const wrapperBytes = byteLength('begin;\n\ncommit;\n')
    const budget = Math.max(1, maxBytes - wrapperBytes)
    const { statements, firstLine } = statementsFor(budget)
    const parts: string[][] = []
    let current: string[] = []
    let size = 0
    statements.forEach((s, i) => {
      const bytes = byteLength(s) + 1
      // Part 1 holds teams and players; line statements always start a new part.
      if (current.length > 0 && (i === firstLine || size + bytes > budget)) {
        parts.push(current)
        current = []
        size = 0
      }
      current.push(s)
      size += bytes
    })
    if (current.length > 0) parts.push(current)
    return parts.map((p) => ['begin;', ...p, 'commit;', ''].join('\n'))
  }
  return { upsertTeams, upsertPlayer, listStoredPlayers, setInactive, toSql, toSqlParts }
}

/** `load-200.sql` and 2 give `load-200-part2.sql`. */
export function partFileName(file: string, part: number): string {
  return file.replace(/(\.sql)?$/i, (ext) => `-part${part}${ext || '.sql'}`)
}
