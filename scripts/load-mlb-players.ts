// Loads MLB and affiliated minor league players and statistics into Supabase.
// Run with: npm run load:players -- [options]   (see --help)
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createClient } from '@supabase/supabase-js'
import { createFileCheckpointStorage } from '../src/features/players/loader/checkpoint.ts'
import { MLB_NOTICE, USAGE, parseCliArgs, redactSecrets, resolveRunConfig } from '../src/features/players/loader/cli.ts'
import { loadPlayers } from '../src/features/players/loader/loadPlayers.ts'
import { createMlbClient } from '../src/features/players/loader/mlbClient.ts'
import { createPlayerStore } from '../src/features/players/loader/playerStore.ts'
import type { PlayerStore } from '../src/features/players/loader/playerStore.ts'
import { createSqlEmitterStore, partFileName } from '../src/features/players/loader/sqlEmitter.ts'
import type { LoadSummary } from '../src/features/players/loader/types.ts'

try {
  process.loadEnvFile('.env')
} catch {
  // No .env file: rely on the real environment.
}

const parsed = parseCliArgs(process.argv.slice(2))
if (!parsed.ok) {
  console.error(`${parsed.error}\n\n${USAGE}`)
  process.exit(2)
}
const { options } = parsed
if (options.help) {
  console.log(USAGE)
  process.exit(0)
}

console.log(`${MLB_NOTICE}\n`)

const resolved = resolveRunConfig(options, process.env)
if (!resolved.ok) {
  console.error(resolved.error)
  process.exit(1)
}
const { config } = resolved
if (config.warning) console.warn(config.warning)

// A dry run never calls the store, so it gets one that fails loudly if that ever changes.
const noStore: PlayerStore = {
  upsertTeams: () => Promise.reject(new Error('Store used in a dry run')),
  upsertPlayer: () => Promise.reject(new Error('Store used in a dry run')),
  listStoredPlayers: () => Promise.reject(new Error('Store used in a dry run')),
  setInactive: () => Promise.reject(new Error('Store used in a dry run')),
}
const emitter = options.emitSql !== undefined ? createSqlEmitterStore() : null
const store: PlayerStore =
  emitter ??
  (options.dryRun
    ? noStore
    : createPlayerStore(
        createClient(config.supabaseUrl, config.serviceRoleKey!, {
          auth: { persistSession: false, autoRefreshToken: false },
        }),
      ))

const client = createMlbClient({
  ...(options.concurrency !== undefined && { maxConcurrency: options.concurrency }),
  ...(options.delayMs !== undefined && { minDelayMs: options.delayMs }),
})

function printSummary(s: LoadSummary): void {
  const verb = s.dryRun ? 'would write' : 'written'
  console.log(`\nSummary${s.dryRun ? ' (dry run, nothing written)' : ''}`)
  console.log(`  Candidates found:        ${s.candidates}`)
  if (s.skippedResumed > 0) console.log(`  Skipped (resumed):       ${s.skippedResumed}`)
  console.log(`  Players ${verb}:`.padEnd(27) + s.playersWritten)
  console.log(`  Season lines ${verb}:`.padEnd(27) + s.linesWritten)
  console.log(
    `  By status:               signed ${s.playersByStatus.signed}, free_agent ${s.playersByStatus.free_agent}, unaffiliated ${s.playersByStatus.unaffiliated}`,
  )
  console.log(`  Marked inactive:         ${s.markedInactive}`)
  console.log(`  Failures:                ${s.failures.length}`)
  for (const f of s.failures) console.log(`    player ${f.playerId}: ${f.error}`)
  console.log(`  Elapsed:                 ${(s.elapsedMs / 1000).toFixed(1)} s`)
}

try {
  const summary = await loadPlayers({
    client,
    store,
    options: {
      dryRun: options.dryRun,
      limit: options.limit,
      playerIds: options.playerIds.length > 0 ? options.playerIds : undefined,
      resume: options.resume,
      concurrency: options.concurrency,
    },
    now: () => Date.now(),
    // Nothing is written to a database when emitting SQL, so no checkpoint is read or saved.
    checkpoint: emitter ? undefined : createFileCheckpointStorage(),
    log: (m) => console.log(m),
  })
  printSummary(summary)
  if (emitter && options.emitSql !== undefined) {
    const sqlPath = options.emitSql
    if (options.emitSqlMaxBytes === undefined) {
      writeFileSync(sqlPath, emitter.toSql(), 'utf8')
      console.log(`\nSQL written to ${resolve(sqlPath)}`)
    } else {
      const parts = emitter.toSqlParts(options.emitSqlMaxBytes)
      parts.forEach((sql, i) => {
        const file = partFileName(sqlPath, i + 1)
        writeFileSync(file, sql, 'utf8')
        console.log(`SQL part ${i + 1}/${parts.length} (${new TextEncoder().encode(sql).length} bytes): ${resolve(file)}`)
      })
      console.log('Run the parts in numeric order.')
    }
    console.log('Apply the migration first, then paste this file into the Supabase SQL editor and run it.')
  }
  process.exit(summary.failures.length > 0 ? 1 : 0)
} catch (e) {
  const message = e instanceof Error ? e.message : String(e)
  console.error(`Load aborted: ${redactSecrets(message, [config.serviceRoleKey])}`)
  process.exit(1)
}
