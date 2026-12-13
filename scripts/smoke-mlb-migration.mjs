// Smoke test for supabase/migrations/20250320000000_mlb_player_data.sql.
// Usage: node scripts/smoke-mlb-migration.mjs [--allow-hosted]
//
// Connects straight to Postgres (default: local Supabase on 127.0.0.1:54322, or
// SUPABASE_DB_URL) and checks, for mlb_teams, mlb_players and
// mlb_player_season_stats:
//   - the table exists
//   - row level security is enabled
//   - anon cannot select
//   - authenticated can select but cannot insert
//   - service_role can insert (rolled back)
// Everything runs in one transaction that is always rolled back, so no data is kept.
// Exits 0 when every check passes, 1 otherwise (or 2 if the database is unreachable).
import pg from 'pg'
import { assertTargetAllowed, loadEnv, parseArgs } from './lib/seedCommon.mjs'

loadEnv()
const { flags } = parseArgs(process.argv.slice(2))
const DB_URL = process.env.SUPABASE_DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
assertTargetAllowed([DB_URL], flags)

const TABLES = ['mlb_teams', 'mlb_players', 'mlb_player_season_stats']

let failures = 0
function report(ok, label, detail = '') {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${!ok && detail ? ` (${detail})` : ''}`)
}

const client = new pg.Client({ connectionString: DB_URL })
try {
  await client.connect()
} catch (e) {
  console.error(`Cannot connect to the local database (${e.message}). Is \`supabase start\` running?`)
  process.exit(2)
}

/** Runs sql as `role` inside a savepoint; returns { ok } or { ok: false, code }. */
async function tryAs(role, sql) {
  await client.query('savepoint s')
  try {
    await client.query(`set local role ${role}`)
    await client.query(sql)
    return { ok: true }
  } catch (e) {
    return { ok: false, code: e.code, message: e.message }
  } finally {
    await client.query('rollback to savepoint s')
    await client.query('reset role')
  }
}

const INSERTS = {
  mlb_teams: `insert into public.mlb_teams (id, sport_id, name) values (-1, 1, 'smoke')`,
  mlb_players: `insert into public.mlb_players (id, full_name, status, is_active) values (-1, 'smoke', 'signed', true)`,
  mlb_player_season_stats: null, // needs a player row first; handled below
}

try {
  await client.query('begin')

  for (const t of TABLES) {
    const { rows } = await client.query(
      `select c.relrowsecurity as rls
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = $1 and c.relkind = 'r'`,
      [t],
    )
    report(rows.length === 1, `${t} exists`)
    report(rows[0]?.rls === true, `${t} has row level security enabled`)

    const anon = await tryAs('anon', `select * from public.${t} limit 1`)
    report(!anon.ok && anon.code === '42501', `${t}: anon cannot select`, anon.ok ? 'select succeeded' : anon.message)

    const authSelect = await tryAs('authenticated', `select * from public.${t} limit 1`)
    report(authSelect.ok, `${t}: authenticated can select`, authSelect.message)
  }

  // Inserts as authenticated must be denied. Use valid rows so a denial can only
  // come from privileges/RLS, not from a constraint.
  const statsInsert = `insert into public.mlb_player_season_stats (player_id, season, sport_id, stat_group, stats)
                       values (-1, 2000, 1, 'hitting', '{}'::jsonb)`
  for (const t of TABLES) {
    const sql = INSERTS[t] ?? statsInsert
    const res = await tryAs('authenticated', sql)
    report(!res.ok && res.code === '42501', `${t}: authenticated cannot insert`, res.ok ? 'insert succeeded' : res.message)
  }

  // Positive control: service_role can write all three (parent rows first).
  await client.query('savepoint svc')
  try {
    await client.query('set local role service_role')
    await client.query(INSERTS.mlb_teams)
    await client.query(INSERTS.mlb_players)
    await client.query(statsInsert)
    report(true, 'service_role can insert into all three tables')
  } catch (e) {
    report(false, 'service_role can insert into all three tables', e.message)
  } finally {
    await client.query('rollback to savepoint svc')
    await client.query('reset role')
  }
} finally {
  await client.query('rollback').catch(() => {})
  await client.end()
}

console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) failed.`)
process.exit(failures === 0 ? 0 : 1)
