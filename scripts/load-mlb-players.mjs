// Loads MLB and minor league teams, players and season stats from the MLB Stats API
// into Supabase.
// Usage: node scripts/load-mlb-players.mjs [--season=YYYY] [--levels=1,11,...] [--dry-run] [--allow-hosted]
//
// Levels (MLB Stats API sport ids): 1 MLB, 11 Triple-A, 12 Double-A, 13 High-A,
// 14 Single-A, 16 Rookie. Default is all of them. Players are everyone the API
// lists for a level that season; stats are that level's season hitting/pitching lines.
// Safe to re-run: all writes are upserts. Run it again to refresh the data.
//
// NOTE: statsapi.mlb.com is unofficial and its terms do not cover commercial use.
// This is a stopgap until a licensed provider is chosen.
import {
  assertTargetAllowed,
  createAdminClient,
  loadEnv,
  parseArgs,
  supabaseUrl,
} from './lib/seedCommon.mjs'

const API = 'https://statsapi.mlb.com/api/v1'
const GROUPS = ['hitting', 'pitching']
const DEFAULT_LEVELS = [1, 11, 12, 13, 14, 16]
const STATS_LIMIT = 10000

loadEnv()
const { flags } = parseArgs(process.argv.slice(2))
const dryRun = flags.has('--dry-run')
const flagValue = (name) => [...flags].find((f) => f.startsWith(`--${name}=`))?.split('=')[1]

const seasonFlag = flagValue('season')
if (seasonFlag && !/^\d{4}$/.test(seasonFlag)) {
  console.error('--season must be a four-digit year, e.g. --season=2026')
  process.exit(1)
}
const levelsFlag = flagValue('levels')
const levels = levelsFlag ? levelsFlag.split(',').map(Number) : DEFAULT_LEVELS
if (levels.some((l) => !DEFAULT_LEVELS.includes(l))) {
  console.error(`--levels must be a comma list from: ${DEFAULT_LEVELS.join(',')}`)
  process.exit(1)
}

async function getJson(path, attempt = 1) {
  try {
    const res = await fetch(`${API}${path}`, {
      headers: { 'User-Agent': 'dyne-mlb-loader' },
      signal: AbortSignal.timeout(120000),
    })
    if (res.ok) return await res.json()
    if (res.status !== 429 && res.status < 500) throw new Error(`MLB API ${res.status} for ${path}`)
    if (attempt >= 4) throw new Error(`MLB API ${res.status} for ${path}`)
  } catch (e) {
    if (attempt >= 4 || String(e.message).startsWith('MLB API 4')) throw e
  }
  await new Promise((r) => setTimeout(r, 1000 * attempt))
  return getJson(path, attempt + 1)
}

const chunk = (arr, n) =>
  Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n))
const intOrNull = (v) => (v !== null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null)

// 1. Season
const season = Number(
  seasonFlag ?? (await getJson('/seasons/current?sportId=1')).seasons[0].seasonId,
)
console.log(`season ${season}, levels ${levels.join(',')}`)

// 2. Teams for every level (MLB first so parent_org_id references resolve in order)
const teams = new Map()
for (const sportId of levels) {
  const r = await getJson(`/teams?sportId=${sportId}&season=${season}`)
  for (const t of r.teams) {
    teams.set(t.id, {
      id: t.id,
      sport_id: sportId,
      sport_name: t.sport?.name ?? null,
      name: t.name,
      abbreviation: t.abbreviation ?? null,
      location_name: t.locationName ?? null,
      team_name: t.teamName ?? null,
      league_name: t.league?.name ?? null,
      division_name: t.division?.name ?? null,
      parent_org_id: sportId === 1 ? t.id : (t.parentOrgId ?? null),
    })
  }
  console.log(`level ${sportId}: ${r.teams.length} teams`)
}
for (const t of teams.values()) {
  const parent = teams.get(t.parent_org_id)
  if (!parent || parent.sport_id !== 1) t.parent_org_id = null
}
// Parents must be inserted before children: MLB clubs first.
const teamRows = [...teams.values()].sort((a, b) => a.sport_id - b.sport_id)

// 3. Players and stats per level
const players = new Map()
const statRows = []
for (const sportId of levels) {
  const pl = await getJson(`/sports/${sportId}/players?season=${season}`)
  for (const p of pl.people) {
    if (players.has(p.id)) continue
    const current = p.currentTeam?.id
    players.set(p.id, {
      id: p.id,
      full_name: p.fullName,
      first_name: p.firstName ?? null,
      last_name: p.lastName ?? null,
      jersey_number: p.primaryNumber ?? null,
      birth_date: p.birthDate ?? null,
      height: p.height ?? null,
      weight: intOrNull(p.weight),
      bats: p.batSide?.code ?? null,
      throws: p.pitchHand?.code ?? null,
      primary_position_code: p.primaryPosition?.code ?? null,
      primary_position: p.primaryPosition?.abbreviation ?? null,
      team_id: teams.has(current) ? current : null,
      active: p.active ?? true,
      mlb_debut_date: p.mlbDebutDate ?? null,
    })
  }
  let levelStats = 0
  for (const group of GROUPS) {
    const r = await getJson(
      `/stats?stats=season&group=${group}&season=${season}&sportId=${sportId}&playerPool=ALL&gameType=R&limit=${STATS_LIMIT}`,
    )
    const splits = r.stats?.[0]?.splits ?? []
    if (splits.length >= STATS_LIMIT) {
      console.warn(`WARNING: level ${sportId} ${group} hit the ${STATS_LIMIT} row limit; results may be cut off`)
    }
    const byPlayer = new Map()
    for (const s of splits) {
      const id = s.player?.id
      if (!id) continue
      const prev = byPlayer.get(id)
      // Traded within a level: keep the combined (highest numTeams) row.
      if (!prev || (s.numTeams ?? 1) > (prev.numTeams ?? 1)) byPlayer.set(id, s)
    }
    for (const [playerId, s] of byPlayer) {
      statRows.push({
        player_id: playerId,
        season,
        sport_id: sportId,
        stat_group: group,
        team_id: teams.has(s.team?.id) ? s.team.id : null,
        stats: s.stat,
      })
    }
    levelStats += byPlayer.size
  }
  console.log(`level ${sportId}: ${pl.people.length} players listed, ${levelStats} stat rows`)
}
const stats = statRows.filter((r) => players.has(r.player_id))
const playerRows = [...players.values()]
console.log(
  `total: ${teamRows.length} teams, ${playerRows.length} players, ${stats.length} stat rows` +
    (stats.length < statRows.length ? ` (${statRows.length - stats.length} skipped: no bio)` : ''),
)

if (dryRun) {
  console.log('\n--dry-run: nothing written. Sample player:')
  console.log(playerRows.find((p) => p.full_name === 'Aaron Judge') ?? playerRows[0])
  console.log('Sample stats:', JSON.stringify(stats[0]).slice(0, 300))
  process.exit(0)
}

// 4. Write (teams first for the foreign keys)
assertTargetAllowed([supabaseUrl()], flags)
const admin = createAdminClient()
const now = new Date().toISOString()

async function upsert(table, rows, onConflict) {
  for (const part of chunk(rows, 500)) {
    const { error } = await admin
      .from(table)
      .upsert(part.map((r) => ({ ...r, updated_at: now })), { onConflict })
    if (error) throw new Error(`${table}: ${error.message}`)
  }
  console.log(`upserted ${rows.length} rows into ${table}`)
}

await upsert('mlb_teams', teamRows, 'id')
await upsert('mlb_players', playerRows, 'id')
await upsert('mlb_player_season_stats', stats, 'player_id,season,sport_id,stat_group')
console.log('done')
