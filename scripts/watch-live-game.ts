// Live_Probe: polls a live MLB Stats API game feed and records what it returns.
// Run with: npm run probe:live -- [options]   (see --help)
// Read-only: it never touches Supabase and does not import the Player_Store.
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  PROBE_USAGE,
  findLiveGamePks,
  formatPollLine,
  parseProbeArgs,
  summarizeFeed,
  summarizePolls,
} from '../src/features/players/loader/liveProbe.ts'
import type { LiveFeed, PollRecord, ScheduleResponse } from '../src/features/players/loader/liveProbe.ts'
import { createMlbClient } from '../src/features/players/loader/mlbClient.ts'

const parsed = parseProbeArgs(process.argv.slice(2))
if (!parsed.ok) {
  console.error(`${parsed.error}\n\n${PROBE_USAGE}`)
  process.exit(2)
}
const { options } = parsed
if (options.help) {
  console.log(PROBE_USAGE)
  process.exit(0)
}

const SCHEDULE_POLL_MS = 60_000
const startedAt = Date.now()
const deadline = startedAt + options.timeoutMin * 60_000
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const client = createMlbClient({ maxConcurrency: 1, minDelayMs: 250 })

async function findLiveGame(): Promise<number | null> {
  const date = options.date ?? new Date().toISOString().slice(0, 10)
  console.log(`Looking for live games: sportId ${options.sportId}, date ${date}, timeout ${options.timeoutMin} min`)
  for (;;) {
    try {
      const schedule = await client.getJson<ScheduleResponse>('/api/v1/schedule', { sportId: options.sportId, date })
      const live = findLiveGamePks(schedule)
      if (live.length > 0) {
        console.log(`Live games: ${live.join(', ')}. Watching ${live[0]}.`)
        return live[0]!
      }
      console.log('No live game yet.')
    } catch (e) {
      console.warn(`Schedule request failed: ${e instanceof Error ? e.message : String(e)}`)
    }
    if (Date.now() + SCHEDULE_POLL_MS > deadline) return null
    await sleep(SCHEDULE_POLL_MS)
  }
}

const gamePk = options.gamePk ?? (await findLiveGame())
if (gamePk === null) {
  console.error('Timeout reached without finding a live game. No summary written.')
  process.exit(1)
}

const records: PollRecord[] = []
let stopReason: 'final' | 'timeout' = 'timeout'
let failedPolls = 0
for (;;) {
  try {
    const feed = await client.getJson<LiveFeed>(`/api/v1.1/game/${gamePk}/feed/live`)
    const wallClockMs = Date.now()
    const snapshot = summarizeFeed(feed)
    records.push({ wallClockMs, snapshot })
    console.log(formatPollLine(records.length, snapshot))
    if (snapshot.gameState === 'Final') {
      stopReason = 'final'
      break
    }
  } catch (e) {
    failedPolls++
    console.warn(`Feed request failed: ${e instanceof Error ? e.message : String(e)}`)
  }
  if (Date.now() + options.intervalSec * 1000 > deadline) break
  await sleep(options.intervalSec * 1000)
}

const summary = summarizePolls(records)
const output = {
  gamePk,
  sportId: options.sportId,
  intervalSec: options.intervalSec,
  startedAt: new Date(startedAt).toISOString(),
  finishedAt: new Date().toISOString(),
  stopReason,
  failedPolls,
  ...summary,
  pollDetails: records.map((r) => ({ at: new Date(r.wallClockMs).toISOString(), ...r.snapshot })),
}
const file = `./live-probe-${gamePk}.json`
writeFileSync(file, JSON.stringify(output, null, 2), 'utf8')

const sec = (ms: number | null) => (ms === null ? 'n/a' : `${(ms / 1000).toFixed(1)} s`)
console.log(`\nSummary (stopped: ${stopReason})`)
console.log(`  Polls:                  ${summary.polls}${failedPolls > 0 ? ` (+${failedPolls} failed)` : ''}`)
console.log(`  Feed changes:           ${summary.changes}`)
console.log(`  Longest gap in changes: ${sec(summary.longestGapBetweenChangesMs)}`)
console.log(
  summary.lag
    ? `  Lag (min/avg/max):      ${sec(summary.lag.minMs)} / ${sec(summary.lag.avgMs)} / ${sec(summary.lag.maxMs)}`
    : '  Lag (min/avg/max):      n/a',
)
console.log(`  Pitch speed data:       ${summary.pitchDataPresent ? 'yes' : 'no'}`)
console.log(`  Written to ${resolve(file)}`)
process.exit(summary.polls > 0 ? 0 : 1)
