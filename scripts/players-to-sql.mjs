// Writes scripts/data/players-sql/players_001.sql, 002, ... from players.json.
// Each file is one self-contained upsert (same effect as load-players.mjs) that
// can be pasted into the Supabase dashboard SQL Editor. Files are independent,
// so they can be run in any order and re-run safely.
// Usage: node scripts/players-to-sql.mjs [file.json] [rowsPerFile]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const file = process.argv[2] ?? 'scripts/data/players.json'
const perFile = Number(process.argv[3] ?? 2000)
const outDir = 'scripts/data/players-sql'

const COLS = [
  ['id', 'int'],
  ['first_name', 'text'],
  ['last_name', 'text'],
  ['position', 'text'],
  ['bats', 'text'],
  ['throws', 'text'],
  ['birth_date', 'date'],
  ['birth_city', 'text'],
  ['birth_state_province', 'text'],
  ['birth_country', 'text'],
  ['height', 'text'],
  ['weight', 'int'],
  ['active', 'boolean'],
  ['mlb_debut_date', 'date'],
  ['current_team', 'text'],
  ['current_org', 'text'],
  ['status', 'text'],
  ['last_season_seen', 'int'],
  ['last_level_seen', 'text'],
  ['headshot_url', 'text'],
]
const names = COLS.map(([n]) => n)
const TAG = '$players_json$'

const players = JSON.parse(readFileSync(file, 'utf8'))
if (!Array.isArray(players) || players.length === 0) {
  console.error(`${file} has no players.`)
  process.exit(1)
}
const seen = new Set()
for (const p of players) {
  if (!Number.isInteger(p.id) || !p.first_name || !p.last_name || typeof p.active !== 'boolean' || seen.has(p.id)) {
    console.error('Invalid or duplicate row:', JSON.stringify(p))
    process.exit(1)
  }
  seen.add(p.id)
}

mkdirSync(outDir, { recursive: true })
let files = 0
for (let i = 0; i < players.length; i += perFile) {
  const rows = players.slice(i, i + perFile).map((p) => Object.fromEntries(names.map((n) => [n, p[n] ?? null])))
  const json = JSON.stringify(rows)
  if (json.includes(TAG)) {
    console.error(`Data contains ${TAG}; pick another dollar-quote tag.`)
    process.exit(1)
  }
  const sql =
    `insert into public.mlb_players (${names.join(', ')})\n` +
    `select ${names.join(', ')}\n` +
    `from json_to_recordset(${TAG}${json}${TAG}::json)\n` +
    `  as t(${COLS.map(([n, t]) => `${n} ${t}`).join(', ')})\n` +
    `on conflict (id) do update set ${names
      .filter((n) => n !== 'id')
      .map((n) => `${n} = excluded.${n}`)
      .join(', ')}, updated_at = now();\n`
  files++
  writeFileSync(`${outDir}/players_${String(files).padStart(3, '0')}.sql`, sql)
}
console.log(`${players.length} players -> ${files} files in ${outDir}`)
