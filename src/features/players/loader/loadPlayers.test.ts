import { describe, expect, it, vi } from 'vitest'
import { loadPlayers } from './loadPlayers.ts'
import type { PlayerStore } from './playerStore.ts'
import {
  FIXED_NOW,
  createFakeMlbClient,
  createInMemoryPlayerStore,
  person,
  split,
  type FakeWorld,
} from './testing/testHarness.ts'

/** Players 1 and 2 are on a 2025 MLB roster. Player 1's last game was 2025, player 2's was 2026. */
function baseWorld(): FakeWorld {
  return {
    rosters: { '1:2025': [person(1), person(2)] },
    people: { 1: person(1), 2: person(2) },
    splits: {
      '1:hitting:1': [split(2025, 1, { hits: 1 }, 100)],
      '2:hitting:1': [split(2026, 1, { hits: 2 }, 100)],
    },
  }
}

describe('loadPlayers', () => {
  // Requirements 9.4, 9.7
  it('dry run makes no store calls and still reports what it evaluated', async () => {
    const store: PlayerStore = {
      upsertTeams: vi.fn(),
      upsertPlayer: vi.fn(),
      listStoredPlayers: vi.fn(),
      setInactive: vi.fn(),
    }
    const summary = await loadPlayers({
      client: createFakeMlbClient(baseWorld()).client,
      store,
      options: { dryRun: true },
      now: () => FIXED_NOW,
    })

    expect(store.upsertTeams).not.toHaveBeenCalled()
    expect(store.upsertPlayer).not.toHaveBeenCalled()
    expect(store.listStoredPlayers).not.toHaveBeenCalled()
    expect(store.setInactive).not.toHaveBeenCalled()
    expect(summary.dryRun).toBe(true)
    expect(summary.candidates).toBe(2)
    expect(summary.failures).toEqual([])
  })

  // Requirement 8.7 (the CLI exits non-zero when summary.failures is non-empty)
  it('reports a failing player in the summary and writes nothing for it', async () => {
    const handle = createFakeMlbClient(baseWorld())
    handle.failOn('/api/v1/people/2/stats')
    const store = createInMemoryPlayerStore()

    const summary = await loadPlayers({ client: handle.client, store, options: {}, now: () => FIXED_NOW })

    expect(summary.failures).toHaveLength(1)
    expect(summary.failures[0].playerId).toBe(2)
    expect(summary.failures[0].error).toContain('injected failure')
    expect(summary.playersWritten).toBe(1)
    expect(store.snapshot().players.map((p) => p.id)).toEqual([1])
    expect(store.snapshot().lines.every((l) => l.player_id === 1)).toBe(true)
  })

  // Requirements 2.7, 5.8
  it('re-evaluates stored players outside the candidate set and flips them inactive without deleting', async () => {
    const store = createInMemoryPlayerStore()
    const seasons = [2024, 2025, 2026, 2027, 2028, 2029, 2030]

    // First run: latest completed season is 2025, both players are active.
    await loadPlayers({
      client: createFakeMlbClient({ ...baseWorld(), seasons }).client,
      store,
      options: {},
      now: () => FIXED_NOW,
    })
    const before = store.snapshot()
    expect(before.players.map((p) => [p.id, p.is_active])).toEqual([
      [1, true],
      [2, true],
    ])

    // Later run: latest completed season is 2028 and nobody is on a roster, so neither is a candidate.
    // Player 1 (last game 2025) is 3 seasons back and goes inactive. Player 2 (2026) is 2 back and stays active.
    const summary = await loadPlayers({
      client: createFakeMlbClient({ seasons }).client,
      store,
      options: {},
      now: () => Date.UTC(2029, 2, 1),
    })

    expect(summary.candidates).toBe(0)
    expect(summary.markedInactive).toBe(1)
    const after = store.snapshot()
    expect(after.players.map((p) => [p.id, p.is_active])).toEqual([
      [1, false],
      [2, true],
    ])
    expect(after.players[0].status_reason).toContain('inactive')
    expect(after.players).toHaveLength(before.players.length)
    expect(after.lines).toEqual(before.lines)
    expect(after.teams).toEqual(before.teams)
  })
})
