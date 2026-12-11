// Loads MLB/MiLB players into public.mlb_players from scripts/data/players.json.
// Usage: node scripts/load-players.mjs [file.json] [--dry-run] [--allow-hosted]
//
// Create the JSON with scripts/export_players_json.py. Apply the
// 20250317000000_mlb_players.sql migration first.
//
// Idempotent: rows are upserted by id in ONE transaction, so a failure leaves
// the table unchanged. Rows are never deleted. --dry-run validates the file
// and prints a summary without connecting to a database.
import { readFileSync } from 'node:fs'
import pg from 'pg'
import {
  assertTargetAllowed,
  isLocalUrl,
  loadEnv,
  parseArgs,
  supabaseUrl,
} from './lib/seedCommon.mjs'

loadEnv()
const { flags, positional } = parseArgs(process.argv.slice(2))
const file = positional[0] ?? 'scripts/data/players.json'
const BATCH = 1000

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

const players = JSON.parse(readFileSync(file, 'utf8'))
if (!Array.isArray(players) || players.length === 0) {
  console.error(`${file} has no players.`)
  process.exit(1)
}
const seen = new Set()
for (const p of players) {
  if (!Number.isInteger(p.id) || !p.first_name || !p.last_name || typeof p.active !== 'boolean') {
    console.error('Invalid row:', JSON.stringify(p))
    process.exit(1)
  }
  if (seen.has(p.id)) {
    console.error(`Duplicate id ${p.id}`)
    process.exit(1)
  }
  seen.add(p.id)
}
console.log(`${players.length} valid players in ${file}`)
if (flags.has('--dry-run')) process.exit(0)

const url = supabaseUrl()
let dbUrl = process.env.SEED_DATABASE_URL
if (!dbUrl && url && isLocalUrl(url)) dbUrl = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
if (!dbUrl) {
  console.error(
    'Missing SEED_DATABASE_URL (Postgres connection string with the database password).\n' +
      'Hosted: Project Settings -> Database -> Connection string (session pooler, port 5432).',
  )
  process.exit(1)
}
assertTargetAllowed([url, dbUrl], flags)

// One unnest() per column keeps the statement parameterised (no value is ever
// interpolated into SQL) while staying at one round trip per batch.
const names = COLS.map(([n]) => n)
const unnestArgs = COLS.map(([, t], i) => `$${i + 1}::${t}[]`).join(', ')
const updates = names.filter((n) => n !== 'id').map((n) => `${n} = excluded.${n}`)
const sql =
  `insert into public.mlb_players (${names.join(', ')}) ` +
  `select * from unnest(${unnestArgs}) ` +
  `on conflict (id) do update set ${updates.join(', ')}, updated_at = now()`

const client = new pg.Client({ connectionString: dbUrl, ssl: isLocalUrl(dbUrl) ? false : { rejectUnauthorized: true } })
await client.connect()
try {
  await client.query('begin')
  for (let i = 0; i < players.length; i += BATCH) {
    const chunk = players.slice(i, i + BATCH)
    await client.query(sql, names.map((n) => chunk.map((p) => p[n] ?? null)))
    console.log(`upserted ${Math.min(i + BATCH, players.length)}/${players.length}`)
  }
  await client.query('commit')
} catch (e) {
  await client.query('rollback')
  console.error('Load failed, rolled back:', e.message)
  process.exitCode = 1
} finally {
  await client.end()
}
