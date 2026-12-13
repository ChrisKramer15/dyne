import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { AFFILIATED_SPORT_IDS } from './levels.ts'
import { lineToRow } from './playerStore.ts'
import { createSqlEmitterStore } from './sqlEmitter.ts'
import type { LevelSeasonLine, PlayerRow, TeamRow } from './types.ts'

const RUNS = { numRuns: 100 }

// ---- Test-only parser for the emitter's literal format ----

type Cell = string | number | boolean | null | unknown
interface ParsedStatement {
  table: string
  columns: string[]
  rows: Record<string, Cell>[]
}

function parseScript(sql: string): ParsedStatement[] {
  const out: ParsedStatement[] = []
  const marker = 'insert into public.'
  let pos = 0
  const numberRe = /-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/y

  function readString(): string {
    // pos is at the opening quote.
    pos++
    let text = ''
    for (;;) {
      const next = sql.indexOf("'", pos)
      if (next < 0) throw new Error('Unterminated string literal')
      text += sql.slice(pos, next)
      if (sql[next + 1] === "'") {
        text += "'"
        pos = next + 2
      } else {
        pos = next + 1
        return text
      }
    }
  }

  function readValue(): Cell {
    if (sql[pos] === "'") {
      const text = readString()
      if (sql.startsWith('::jsonb', pos)) {
        pos += '::jsonb'.length
        return JSON.parse(text)
      }
      return text
    }
    for (const [word, value] of [['null', null], ['true', true], ['false', false], ['now()', 'now()']] as const) {
      if (sql.startsWith(word, pos)) {
        pos += word.length
        return value
      }
    }
    numberRe.lastIndex = pos
    const m = numberRe.exec(sql)
    if (!m) throw new Error(`Unparseable value at ${pos}: ${sql.slice(pos, pos + 20)}`)
    pos += m[0].length
    return Number(m[0])
  }

  for (;;) {
    const start = sql.indexOf(marker, pos)
    if (start < 0) break
    pos = start + marker.length
    const tableEnd = sql.indexOf(' (', pos)
    const table = sql.slice(pos, tableEnd)
    const colsEnd = sql.indexOf(')', tableEnd)
    const columns = sql.slice(tableEnd + 2, colsEnd).split(', ')
    pos = colsEnd + 1
    if (!sql.startsWith(' values\n', pos)) throw new Error('Expected values list')
    pos += ' values\n'.length
    const rows: Record<string, Cell>[] = []
    for (;;) {
      while (sql[pos] === ' ' || sql[pos] === ',' || sql[pos] === '\n') pos++
      if (sql[pos] !== '(') break
      pos++
      const row: Record<string, Cell> = {}
      columns.forEach((c, i) => {
        row[c] = readValue()
        if (i < columns.length - 1) {
          if (sql[pos] !== ',') throw new Error(`Expected comma at ${pos}`)
          pos += 2 // ", "
        }
      })
      if (sql[pos] !== ')') throw new Error(`Expected ) at ${pos}`)
      pos++
      rows.push(row)
    }
    pos = sql.indexOf(';', pos) + 1
    out.push({ table, columns, rows })
  }
  return out
}

// ---- Generators ----

const nastyChars = fc.constantFrom("'", "''", '\\', '\\\\', '"', '\n', '\r\n', ';', '--', '/*', '$$', '::jsonb', '%', 'é', '日本', '😀', 'now()', 'null')
const textArb = fc
  .array(fc.oneof(nastyChars, fc.string({ unit: 'grapheme', maxLength: 6 })), { maxLength: 6 })
  .map((parts) => parts.join('').replaceAll('\0', ''))
const nullableText = fc.option(textArb, { nil: null })
const idArb = fc.integer({ min: 1, max: 5_000_000 })
const nullableId = fc.option(idArb, { nil: null })
const sportArb = fc.constantFrom(...AFFILIATED_SPORT_IDS)

const jsonArb = fc.jsonValue({ maxDepth: 3 }).map((v) => JSON.parse(JSON.stringify(v)) as unknown)
const statsArb = fc.dictionary(textArb, jsonArb, { maxKeys: 5 }).map((d) => JSON.parse(JSON.stringify(d)) as Record<string, unknown>)

const teamArb: fc.Arbitrary<TeamRow> = fc.record({
  id: idArb,
  sport_id: sportArb,
  name: textArb,
  abbreviation: nullableText,
  league_name: nullableText,
  division_name: nullableText,
  parent_org_id: nullableId,
})

const playerArb: fc.Arbitrary<PlayerRow> = fc.record({
  id: idArb,
  full_name: textArb,
  first_name: nullableText,
  last_name: nullableText,
  jersey_number: nullableText,
  birth_date: nullableText,
  birth_city: nullableText,
  birth_state: nullableText,
  birth_country: nullableText,
  height: nullableText,
  weight: fc.option(fc.integer({ min: 0, max: 400 }), { nil: null }),
  bats: nullableText,
  throws: nullableText,
  primary_position_code: nullableText,
  primary_position: nullableText,
  mlb_debut_date: nullableText,
  draft_year: fc.option(fc.integer({ min: 1900, max: 2100 }), { nil: null }),
  team_id: nullableId,
  source_active: fc.option(fc.boolean(), { nil: null }),
  status: fc.constantFrom('signed' as const, 'free_agent' as const, 'unaffiliated' as const),
  is_active: fc.boolean(),
  last_game_season: fc.option(fc.integer({ min: 1900, max: 2100 }), { nil: null }),
  reference_season: fc.option(fc.integer({ min: 1900, max: 2100 }), { nil: null }),
  status_reason: nullableText,
})

const lineArb = (playerId: number): fc.Arbitrary<LevelSeasonLine> =>
  fc.record({
    playerId: fc.constant(playerId),
    season: fc.integer({ min: 1900, max: 2100 }),
    sportId: sportArb,
    statGroup: fc.constantFrom('hitting' as const, 'pitching' as const),
    teamId: nullableId,
    stats: statsArb,
    teamSplits: fc.option(fc.array(fc.record({ teamId: nullableId, stats: statsArb }), { maxLength: 3 }), { nil: null }),
  })

const scenarioArb = fc.record({
  teams: fc.uniqueArray(teamArb, { selector: (t) => t.id, maxLength: 6 }),
  players: fc.uniqueArray(
    playerArb.chain((p) => fc.record({ row: fc.constant(p), lines: fc.array(lineArb(p.id), { maxLength: 4 }) })),
    { selector: (p) => p.row.id, maxLength: 5 },
  ),
})

const byKey = <T>(rows: T[], key: (r: T) => string) => [...rows].sort((a, b) => key(a).localeCompare(key(b)))
const lineKey = (r: Record<string, unknown>) => `${r.player_id}|${r.season}|${r.sport_id}|${r.stat_group}`

describe('sqlEmitter properties', () => {
  // Feature: mlb-player-data-loader, Property 21: Emitted SQL round-trips
  // **Validates: Requirements 9.9, 9.10, 9.11**
  it('Property 21: emitted SQL has no destructive statements and its values lists parse back to the input rows', async () => {
    await fc.assert(
      fc.asyncProperty(scenarioArb, async ({ teams, players }) => {
        const store = createSqlEmitterStore()
        await store.upsertTeams(teams)
        for (const p of players) await store.upsertPlayer(p.row, p.lines)
        const sql = store.toSql()

        // Strip string literals before checking for destructive keywords: data may contain them.
        const outsideLiterals = sql.replace(/'(?:[^']|'')*'/g, "''")
        expect(outsideLiterals).not.toMatch(/\b(delete|drop|truncate)\b/i)

        const statements = parseScript(sql)

        const fullTeams = statements
          .filter((s) => s.table === 'mlb_teams' && s.columns.includes('abbreviation'))
          .flatMap((s) => s.rows)
        expect(byKey(fullTeams, (r) => String(r.id))).toEqual(
          byKey(
            teams.map((t) => ({ ...t, updated_at: 'now()' })),
            (r) => String(r.id),
          ),
        )

        const parsedPlayers = statements.filter((s) => s.table === 'mlb_players').flatMap((s) => s.rows)
        expect(byKey(parsedPlayers, (r) => String(r.id))).toEqual(
          byKey(
            players.map((p) => ({ ...p.row, status_updated_at: 'now()', updated_at: 'now()' })),
            (r) => String(r.id),
          ),
        )

        const parsedLines = statements.filter((s) => s.table === 'mlb_player_season_stats').flatMap((s) => s.rows)
        const expectedLines = players
          .flatMap((p) => p.lines.map(lineToRow))
          .map((r) => ({ ...r, updated_at: 'now()' }))
        // Later lines with the same key replace earlier ones, as in the store.
        const deduped = new Map(expectedLines.map((r) => [lineKey(r), r]))
        expect(byKey(parsedLines, lineKey)).toEqual(byKey([...deduped.values()], lineKey))

        // Minimal team rows cover every referenced team id.
        const minimalIds = new Set(
          statements
            .filter((s) => s.table === 'mlb_teams' && !s.columns.includes('abbreviation'))
            .flatMap((s) => s.rows)
            .map((r) => r.id),
        )
        for (const p of players) {
          for (const l of p.lines) if (l.teamId !== null) expect(minimalIds.has(l.teamId)).toBe(true)
          if (p.row.team_id !== null) expect(minimalIds.has(p.row.team_id)).toBe(true)
        }
      }),
      RUNS,
    )
  })
})
