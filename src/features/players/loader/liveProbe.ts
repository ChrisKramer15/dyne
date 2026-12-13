// Pure logic for the Live_Probe (scripts/watch-live-game.ts): feed summarizing, change
// detection, lag calculation and argument parsing. No I/O and no Player_Store access.

/** The part of `GET /api/v1.1/game/{gamePk}/feed/live` the probe reads. All fields are optional on purpose. */
export interface LiveFeed {
  gamePk?: number
  metaData?: { timeStamp?: string }
  gameData?: { status?: { abstractGameState?: string } }
  liveData?: {
    plays?: {
      allPlays?: Array<{ playEvents?: Array<{ isPitch?: boolean; pitchData?: { startSpeed?: number | null } }> }>
      currentPlay?: {
        atBatIndex?: number
        result?: { event?: string; description?: string }
        count?: { balls?: number; strikes?: number; outs?: number }
        playEvents?: unknown[]
      }
    }
    linescore?: {
      currentInning?: number
      inningState?: string
      teams?: { home?: { runs?: number }; away?: { runs?: number } }
    }
  }
}

export interface FeedSnapshot {
  /** Raw `metaData.timeStamp`, for example `20261213_002824`. */
  timeStamp: string | null
  /** `timeStamp` as epoch milliseconds (UTC), or null when absent or malformed. */
  timeStampMs: number | null
  gameState: string | null
  inning: number | null
  inningState: string | null
  homeScore: number | null
  awayScore: number | null
  playCount: number
  /** Pitch events in all plays. */
  pitchCount: number
  /** Pitch events with `pitchData.startSpeed` present. */
  pitchesWithSpeed: number
  /** Fingerprint of timeStamp + play count + current play. Equal hashes mean "no change". */
  hash: string
}

/**
 * Parses `metaData.timeStamp`. The format is `yyyyMMdd_HHmmss` in UTC, which was verified against a
 * real feed: for a Final game the value equals the end time of the last play (`about.endTime`, ISO UTC).
 */
export function parseFeedTimestamp(value: string | null | undefined): number | null {
  if (typeof value !== 'string') return null
  const m = /^(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2})$/.exec(value)
  if (!m) return null
  const [year, month, day, hour, minute, second] = m.slice(1).map(Number) as [number, number, number, number, number, number]
  const ms = Date.UTC(year, month - 1, day, hour, minute, second)
  const d = new Date(ms)
  // Reject rolled-over values such as month 13 or day 32.
  if (d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day || hour > 23 || minute > 59 || second > 59) return null
  return ms
}

/** FNV-1a, 32 bit. Enough for change detection, not for security. */
function fnv1a(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}

export function summarizeFeed(feed: LiveFeed): FeedSnapshot {
  const timeStamp = feed.metaData?.timeStamp ?? null
  const allPlays = feed.liveData?.plays?.allPlays ?? []
  let pitchCount = 0
  let pitchesWithSpeed = 0
  for (const play of allPlays) {
    for (const event of play.playEvents ?? []) {
      if (!event.isPitch) continue
      pitchCount++
      const speed = event.pitchData?.startSpeed
      if (typeof speed === 'number') pitchesWithSpeed++
    }
  }
  const current = feed.liveData?.plays?.currentPlay
  const linescore = feed.liveData?.linescore
  const currentPlayKey = JSON.stringify([
    current?.atBatIndex ?? null,
    current?.result?.event ?? null,
    current?.result?.description ?? null,
    current?.count?.balls ?? null,
    current?.count?.strikes ?? null,
    current?.count?.outs ?? null,
    current?.playEvents?.length ?? 0,
  ])
  return {
    timeStamp,
    timeStampMs: parseFeedTimestamp(timeStamp),
    gameState: feed.gameData?.status?.abstractGameState ?? null,
    inning: linescore?.currentInning ?? null,
    inningState: linescore?.inningState ?? null,
    homeScore: linescore?.teams?.home?.runs ?? null,
    awayScore: linescore?.teams?.away?.runs ?? null,
    playCount: allPlays.length,
    pitchCount,
    pitchesWithSpeed,
    hash: fnv1a(`${timeStamp ?? ''}|${allPlays.length}|${currentPlayKey}`),
  }
}

/** True when `next` differs from `previous`. The first poll (no previous) is not a change. */
export function hasFeedChanged(previous: FeedSnapshot | null, next: FeedSnapshot): boolean {
  return previous !== null && previous.hash !== next.hash
}

/** Wall clock minus feed timestamp, in milliseconds, or null when the timestamp is unusable. */
export function feedLagMs(snapshot: FeedSnapshot, wallClockMs: number): number | null {
  return snapshot.timeStampMs === null ? null : wallClockMs - snapshot.timeStampMs
}

export interface PollRecord {
  /** Wall clock (epoch ms) when the response arrived. */
  wallClockMs: number
  snapshot: FeedSnapshot
}

export interface LagStats {
  minMs: number
  avgMs: number
  maxMs: number
}

export interface ProbeSummary {
  polls: number
  /** Polls whose feed differed from the previous poll. */
  changes: number
  /**
   * Longest wall-clock gap between two consecutive feed changes (the first poll counts as the first
   * change event). Null when the feed changed fewer than once after the first poll.
   */
  longestGapBetweenChangesMs: number | null
  /** Lag between feed timestamp and wall clock over polls with a valid timestamp. Null when none. */
  lag: LagStats | null
  pitchDataPresent: boolean
  maxPitchesWithSpeed: number
  finalState: string | null
  finalScore: { home: number | null; away: number | null } | null
}

export function summarizePolls(records: readonly PollRecord[]): ProbeSummary {
  let changes = 0
  let longestGap: number | null = null
  let lastChangeAt: number | null = null
  let previous: FeedSnapshot | null = null
  const lags: number[] = []
  let maxSpeed = 0

  for (const { wallClockMs, snapshot } of records) {
    const changed = hasFeedChanged(previous, snapshot)
    if (changed) changes++
    if (previous === null || changed) {
      if (lastChangeAt !== null) {
        const gap = wallClockMs - lastChangeAt
        if (longestGap === null || gap > longestGap) longestGap = gap
      }
      lastChangeAt = wallClockMs
    }
    const lag = feedLagMs(snapshot, wallClockMs)
    if (lag !== null) lags.push(lag)
    maxSpeed = Math.max(maxSpeed, snapshot.pitchesWithSpeed)
    previous = snapshot
  }

  const lagStats: LagStats | null =
    lags.length === 0
      ? null
      : {
          minMs: Math.min(...lags),
          avgMs: Math.round(lags.reduce((a, b) => a + b, 0) / lags.length),
          maxMs: Math.max(...lags),
        }
  const last = records.length > 0 ? records[records.length - 1]!.snapshot : null
  return {
    polls: records.length,
    changes,
    longestGapBetweenChangesMs: longestGap,
    lag: lagStats,
    pitchDataPresent: maxSpeed > 0,
    maxPitchesWithSpeed: maxSpeed,
    finalState: last?.gameState ?? null,
    finalScore: last ? { home: last.homeScore, away: last.awayScore } : null,
  }
}

/** One log line per poll (Requirement 10.3). */
export function formatPollLine(index: number, snapshot: FeedSnapshot): string {
  const score = `${snapshot.awayScore ?? '?'}-${snapshot.homeScore ?? '?'} (away-home)`
  return (
    `#${index} feed=${snapshot.timeStamp ?? 'n/a'} inning=${snapshot.inning ?? '?'} ${snapshot.inningState ?? '?'} ` +
    `score=${score} plays=${snapshot.playCount} pitchesWithSpeed=${snapshot.pitchesWithSpeed}/${snapshot.pitchCount}`
  )
}

// ---- Schedule ----

export interface ScheduleResponse {
  dates?: Array<{ games?: Array<{ gamePk: number; status?: { abstractGameState?: string } }> }>
}

/** Game pks in a schedule response whose `abstractGameState` is `Live`. */
export function findLiveGamePks(schedule: ScheduleResponse): number[] {
  const out: number[] = []
  for (const date of schedule.dates ?? []) {
    for (const game of date.games ?? []) {
      if (game.status?.abstractGameState === 'Live') out.push(game.gamePk)
    }
  }
  return out
}

// ---- Arguments ----

export interface ProbeOptions {
  sportId: number
  /** yyyy-MM-dd, or null for "today" (resolved by the caller). */
  date: string | null
  gamePk: number | null
  intervalSec: number
  timeoutMin: number
  help: boolean
}

export const PROBE_USAGE = `Usage: npm run probe:live -- [options]

Polls a live MLB Stats API game feed and writes ./live-probe-{gamePk}.json. Never writes to Supabase.

Options:
  --sport ID        sportId used to find live games (default 17, winter leagues)
  --date YYYY-MM-DD schedule date (default: today, UTC)
  --game-pk N       watch this game directly and skip the schedule search
  --interval SEC    seconds between feed polls (default 10, minimum 1)
  --timeout MIN     stop after this many minutes (default 60)
  --help            show this text`

function positiveNumber(value: string | undefined): number | null {
  if (value === undefined || !/^\d+(\.\d+)?$/.test(value)) return null
  const n = Number(value)
  return n > 0 ? n : null
}

export function parseProbeArgs(argv: readonly string[]): { ok: true; options: ProbeOptions } | { ok: false; error: string } {
  const options: ProbeOptions = { sportId: 17, date: null, gamePk: null, intervalSec: 10, timeoutMin: 60, help: false }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    const eq = arg.indexOf('=')
    const name = eq === -1 ? arg : arg.slice(0, eq)
    if (name === '--help' || name === '-h') {
      options.help = true
      continue
    }
    if (!['--sport', '--date', '--game-pk', '--interval', '--timeout'].includes(name)) {
      return { ok: false, error: `Unknown option: ${arg}` }
    }
    const value = eq === -1 ? argv[++i] : arg.slice(eq + 1)
    if (value === undefined) return { ok: false, error: `Missing value for ${name}` }
    switch (name) {
      case '--sport':
      case '--game-pk': {
        const n = positiveNumber(value)
        if (n === null || !Number.isInteger(n)) return { ok: false, error: `${name} must be a positive integer` }
        if (name === '--sport') options.sportId = n
        else options.gamePk = n
        break
      }
      case '--date': {
        const ok = /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
        if (!ok) return { ok: false, error: '--date must be YYYY-MM-DD' }
        options.date = value
        break
      }
      case '--interval': {
        const n = positiveNumber(value)
        if (n === null || n < 1) return { ok: false, error: '--interval must be a number of at least 1 second' }
        options.intervalSec = n
        break
      }
      default: {
        const n = positiveNumber(value)
        if (n === null) return { ok: false, error: '--timeout must be a positive number of minutes' }
        options.timeoutMin = n
      }
    }
  }
  return { ok: true, options }
}
