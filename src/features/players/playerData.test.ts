import { describe, it, expect } from 'vitest'
import { levelLabel, orderedStats, sortLines, statLabel, type StatLine } from './playerData'

const line = (over: Partial<StatLine>): StatLine => ({
  playerId: 1,
  season: 2026,
  sportId: 1,
  group: 'hitting',
  teamId: 1,
  stats: {},
  ...over,
})

describe('statLabel', () => {
  it('uses short baseball labels for known stats', () => {
    expect(statLabel('homeRuns')).toBe('HR')
    expect(statLabel('inningsPitched')).toBe('IP')
  })
  it('title-cases unknown camelCase keys', () => {
    expect(statLabel('groundOutsToAirouts')).toBe('Ground Outs To Airouts')
  })
})

describe('orderedStats', () => {
  it('lists featured stats first in a fixed order, then the rest alphabetically', () => {
    const l = line({ stats: { zzz: 1, avg: '.300', homeRuns: 5, airOuts: 2, gamesPlayed: 10 } })
    expect(orderedStats(l).map((s) => s.key)).toEqual(['gamesPlayed', 'homeRuns', 'avg', 'airOuts', 'zzz'])
  })
})

describe('sortLines', () => {
  it('orders newest season, then highest level, then hitting before pitching', () => {
    const a = line({ season: 2025, sportId: 1 })
    const b = line({ season: 2026, sportId: 11, group: 'pitching' })
    const c = line({ season: 2026, sportId: 11, group: 'hitting' })
    const d = line({ season: 2026, sportId: 1 })
    expect(sortLines([a, b, c, d])).toEqual([d, c, b, a])
  })
})

describe('levelLabel', () => {
  it('names the known levels and falls back for others', () => {
    expect(levelLabel(11)).toBe('Triple-A')
    expect(levelLabel(99)).toBe('Level 99')
  })
})
