import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  feedLagMs,
  findLiveGamePks,
  formatPollLine,
  hasFeedChanged,
  parseFeedTimestamp,
  parseProbeArgs,
  summarizeFeed,
  summarizePolls,
} from './liveProbe.ts'
import type { LiveFeed, PollRecord } from './liveProbe.ts'

const FIXTURE_DIR = join(process.cwd(), 'src/features/players/loader/__fixtures__')

function loadFeed(): LiveFeed {
  return JSON.parse(readFileSync(join(FIXTURE_DIR, 'game-feed-live-final-851467.json'), 'utf8')) as LiveFeed
}

const FEED_TS_MS = Date.UTC(2026, 11, 13, 0, 28, 24)

describe('parseFeedTimestamp', () => {
  it('parses yyyyMMdd_HHmmss as UTC', () => {
    expect(parseFeedTimestamp('20261213_002824')).toBe(FEED_TS_MS)
  })

  it('rejects malformed values', () => {
    for (const v of [undefined, null, '', '2026-12-13T00:28:24Z', '20261213002824', '20261313_002824', '20261213_246000']) {
      expect(parseFeedTimestamp(v)).toBeNull()
    }
  })

  it('matches the end time of the last play in the recorded feed', () => {
    const feed = loadFeed()
    const plays = feed.liveData!.plays!.allPlays as Array<{ about: { endTime: string } }>
    expect(Date.parse(plays[plays.length - 1]!.about.endTime) - Math.floor(FEED_TS_MS)).toBeLessThan(1000)
    expect(parseFeedTimestamp(feed.metaData!.timeStamp)).toBe(FEED_TS_MS)
  })
})

describe('summarizeFeed (recorded feed)', () => {
  it('reads state, score, plays and pitch speed data', () => {
    const s = summarizeFeed(loadFeed())
    expect(s.timeStamp).toBe('20261213_002824')
    expect(s.gameState).toBe('Final')
    expect(s.inning).toBe(9)
    expect(s.inningState).toBe('Bottom')
    expect({ home: s.homeScore, away: s.awayScore }).toEqual({ home: 7, away: 6 })
    expect(s.playCount).toBe(82)
    expect(s.pitchCount).toBe(300)
    expect(s.pitchesWithSpeed).toBe(300)
  })

  it('counts only pitches that have startSpeed', () => {
    const feed = loadFeed()
    const firstPitch = feed.liveData!.plays!.allPlays![0]!.playEvents!.find((e) => e.isPitch)!
    firstPitch.pitchData = { startSpeed: null }
    expect(summarizeFeed(feed).pitchesWithSpeed).toBe(299)
  })

  it('handles an empty feed', () => {
    const s = summarizeFeed({})
    expect(s).toMatchObject({ timeStamp: null, timeStampMs: null, playCount: 0, pitchesWithSpeed: 0, inning: null })
  })
})

describe('change detection', () => {
  it('treats the first poll as not changed and an identical feed as unchanged', () => {
    const a = summarizeFeed(loadFeed())
    expect(hasFeedChanged(null, a)).toBe(false)
    expect(hasFeedChanged(a, summarizeFeed(loadFeed()))).toBe(false)
  })

  it('detects a new timestamp', () => {
    const feed = loadFeed()
    const before = summarizeFeed(feed)
    feed.metaData!.timeStamp = '20261213_002834'
    expect(hasFeedChanged(before, summarizeFeed(feed))).toBe(true)
  })

  it('detects a new play', () => {
    const feed = loadFeed()
    const before = summarizeFeed(feed)
    feed.liveData!.plays!.allPlays!.pop()
    expect(hasFeedChanged(before, summarizeFeed(feed))).toBe(true)
  })

  it('detects a change in the current play with the same timestamp and play count', () => {
    const feed = loadFeed()
    const before = summarizeFeed(feed)
    feed.liveData!.plays!.currentPlay!.count = { balls: 3, strikes: 2, outs: 2 }
    const after = summarizeFeed(feed)
    expect(after.timeStamp).toBe(before.timeStamp)
    expect(after.playCount).toBe(before.playCount)
    expect(hasFeedChanged(before, after)).toBe(true)
  })

  it('ignores changes outside timestamp, play count and current play', () => {
    const feed = loadFeed()
    const before = summarizeFeed(feed)
    feed.gameData!.status!.abstractGameState = 'Live'
    expect(hasFeedChanged(before, summarizeFeed(feed))).toBe(false)
  })
})

describe('lag and poll summary', () => {
  it('computes lag as wall clock minus feed timestamp', () => {
    const s = summarizeFeed(loadFeed())
    expect(feedLagMs(s, FEED_TS_MS + 7_500)).toBe(7_500)
    expect(feedLagMs(summarizeFeed({}), 1)).toBeNull()
  })

  function poll(feed: LiveFeed, ts: string, wallOffsetMs: number): PollRecord {
    const copy = structuredClone(feed)
    copy.metaData!.timeStamp = ts
    return { wallClockMs: FEED_TS_MS + wallOffsetMs, snapshot: summarizeFeed(copy) }
  }

  it('reports polls, changes, longest gap and lag min/avg/max', () => {
    const feed = loadFeed()
    const records = [
      poll(feed, '20261213_002824', 5_000), // first poll
      poll(feed, '20261213_002824', 15_000), // unchanged
      poll(feed, '20261213_002840', 25_000), // change
      poll(feed, '20261213_002840', 35_000), // unchanged
      poll(feed, '20261213_002840', 45_000), // unchanged
      poll(feed, '20261213_002902', 55_000), // change
    ]
    const s = summarizePolls(records)
    expect(s.polls).toBe(6)
    expect(s.changes).toBe(2)
    expect(s.longestGapBetweenChangesMs).toBe(30_000) // 25 s -> 55 s
    // lags: 5, 15, 9, 19, 29, 17 s
    expect(s.lag).toEqual({ minMs: 5_000, avgMs: 15_667, maxMs: 29_000 })
    expect(s.pitchDataPresent).toBe(true)
    expect(s.finalState).toBe('Final')
    expect(s.finalScore).toEqual({ home: 7, away: 6 })
  })

  it('returns null gap and lag when nothing changed or no timestamps exist', () => {
    const one = summarizePolls([poll(loadFeed(), '20261213_002824', 1_000)])
    expect(one.changes).toBe(0)
    expect(one.longestGapBetweenChangesMs).toBeNull()
    const none = summarizePolls([{ wallClockMs: 1, snapshot: summarizeFeed({}) }])
    expect(none.lag).toBeNull()
    expect(none.pitchDataPresent).toBe(false)
    expect(summarizePolls([]).polls).toBe(0)
  })
})

describe('schedule, log line and arguments', () => {
  it('finds only Live games', () => {
    const schedule = {
      dates: [
        {
          games: [
            { gamePk: 1, status: { abstractGameState: 'Final' } },
            { gamePk: 2, status: { abstractGameState: 'Live' } },
            { gamePk: 3, status: { abstractGameState: 'Preview' } },
            { gamePk: 4, status: { abstractGameState: 'Live' } },
          ],
        },
      ],
    }
    expect(findLiveGamePks(schedule)).toEqual([2, 4])
    expect(findLiveGamePks({})).toEqual([])
  })

  it('formats the per-poll line with all required fields', () => {
    const line = formatPollLine(3, summarizeFeed(loadFeed()))
    expect(line).toBe('#3 feed=20261213_002824 inning=9 Bottom score=6-7 (away-home) plays=82 pitchesWithSpeed=300/300')
  })

  it('parses defaults and options', () => {
    expect(parseProbeArgs([])).toEqual({
      ok: true,
      options: { sportId: 17, date: null, gamePk: null, intervalSec: 10, timeoutMin: 60, help: false },
    })
    const r = parseProbeArgs(['--sport', '1', '--date=2026-12-13', '--game-pk', '851467', '--interval', '5', '--timeout', '2'])
    expect(r).toEqual({
      ok: true,
      options: { sportId: 1, date: '2026-12-13', gamePk: 851467, intervalSec: 5, timeoutMin: 2, help: false },
    })
  })

  it('rejects bad arguments', () => {
    for (const argv of [['--bogus'], ['--interval', '0'], ['--date', '12/13/2026'], ['--game-pk', 'x'], ['--timeout']]) {
      expect(parseProbeArgs(argv).ok).toBe(false)
    }
  })
})
