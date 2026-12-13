import { describe, expect, it } from 'vitest'
import { deriveStatus, type StatusInput } from './status.ts'

const base: StatusInput = {
  lastGameSeason: null,
  rosterSeasons: [],
  latestCompletedSeason: 2026,
  currentTeamSportId: null,
  freeAgent: null,
  transactions: [],
}

describe('deriveStatus examples', () => {
  // Requirements 5.2, 5.3
  it('last game 2024 is active when latest completed season is 2026', () => {
    expect(deriveStatus({ ...base, lastGameSeason: 2024 }).isActive).toBe(true)
  })

  it('last game 2023 is inactive when latest completed season is 2026', () => {
    expect(deriveStatus({ ...base, lastGameSeason: 2023 }).isActive).toBe(false)
  })

  it('last game 2026 is active', () => {
    expect(deriveStatus({ ...base, lastGameSeason: 2026 }).isActive).toBe(true)
  })

  // Requirement 6.4
  it('released with no later signing and last game 2025 is unaffiliated and active', () => {
    const result = deriveStatus({
      ...base,
      lastGameSeason: 2025,
      transactions: [{ typeCode: 'REL', date: '2025-08-01' }],
    })
    expect(result.status).toBe('unaffiliated')
    expect(result.isActive).toBe(true)
  })

  // Requirement 6.6
  it('free agent list entry with dateSigned and an affiliated new team is signed', () => {
    const result = deriveStatus({
      ...base,
      lastGameSeason: 2025,
      freeAgent: { dateSigned: '2026-02-01', newTeamSportId: 1 },
    })
    expect(result.status).toBe('signed')
  })

  // Requirement 5.5
  it('signee with no games and one roster appearance is active', () => {
    const result = deriveStatus({ ...base, rosterSeasons: [2026], currentTeamSportId: 11 })
    expect(result.isActive).toBe(true)
  })

  // Requirement 5.6
  it('no games and no roster appearance is inactive', () => {
    expect(deriveStatus(base).isActive).toBe(false)
  })

  // Requirement 6.4 (DFA)
  it('latest DFA with no later signing is free_agent', () => {
    const result = deriveStatus({
      ...base,
      lastGameSeason: 2026,
      currentTeamSportId: 1,
      transactions: [{ typeCode: 'DFA', date: '2026-06-01' }],
    })
    expect(result.status).toBe('free_agent')
  })
})
