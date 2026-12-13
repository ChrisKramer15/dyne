import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { AFFILIATED_SPORT_IDS } from './levels.ts'
import { buildRequestPlan, loadPlayers } from './loadPlayers.ts'
import type { RawFreeAgent, RawPerson, RawTransaction } from './types.ts'
import {
  FIXED_NOW,
  createFakeMlbClient,
  createInMemoryCheckpointStorage,
  createInMemoryPlayerStore,
  person,
  split,
  type FakeWorld,
} from './testing/testHarness.ts'

const RUNS = { numRuns: 100 }
const teamOf = (sportId: number) => sportId * 100 + 1

const sportArb = fc.constantFrom(...AFFILIATED_SPORT_IDS)
const seasonArb = fc.integer({ min: 2023, max: 2026 })

const playerArb = fc.record({
  rosterEntries: fc.array(fc.record({ sportId: sportArb, season: fc.integer({ min: 2024, max: 2026 }) }), {
    maxLength: 3,
  }),
  lines: fc.array(
    fc.record({
      season: seasonArb,
      sportId: sportArb,
      group: fc.constantFrom('hitting', 'pitching'),
      withTeams: fc.boolean(),
      value: fc.integer({ min: 0, max: 600 }),
    }),
    { maxLength: 6 },
  ),
  currentSport: fc.option(fc.constantFrom(...AFFILIATED_SPORT_IDS, 22), { nil: undefined }),
  freeAgent: fc.option(fc.record({ signed: fc.boolean(), sportId: sportArb }), { nil: undefined }),
  txCodes: fc.array(fc.constantFrom('RET', 'DFA', 'REL', 'SFA', 'SGN', 'TR'), { maxLength: 3 }),
})

const worldArb: fc.Arbitrary<FakeWorld> = fc
  .array(playerArb, { minLength: 1, maxLength: 6 })
  .map((players) => {
    const world: FakeWorld = {
      teams: Object.fromEntries(
        [...AFFILIATED_SPORT_IDS, 22].map((s) => [
          s,
          [{ id: teamOf(s), name: `Team ${s}`, sport: { id: s } }],
        ]),
      ),
      rosters: {},
      people: {},
      splits: {},
      freeAgents: [],
      transactions: [],
    }
    const freeAgents: RawFreeAgent[] = []
    const transactions: RawTransaction[] = []
    players.forEach((p, i) => {
      const id = i + 1
      const raw: RawPerson = person(id, {
        currentTeam: p.currentSport === undefined ? undefined : { id: teamOf(p.currentSport) },
      })
      world.people![id] = raw
      for (const r of p.rosterEntries) {
        const k = `${r.sportId}:${r.season}`
        ;(world.rosters![k] ??= []).push(person(id))
      }
      for (const l of p.lines) {
        const k = `${id}:${l.group}:${l.sportId}`
        const team = teamOf(l.sportId)
        const rows = l.withTeams
          ? [
              split(l.season, l.sportId, { v: l.value }),
              split(l.season, l.sportId, { v: l.value - 1 }, team),
              split(l.season, l.sportId, { v: 1 }, team + 1),
            ]
          : [split(l.season, l.sportId, { v: l.value }, team)]
        ;(world.splits![k] ??= []).push(...rows)
      }
      if (p.freeAgent) {
        freeAgents.push({
          player: { id },
          newTeam: { id: teamOf(p.freeAgent.sportId) },
          ...(p.freeAgent.signed ? { dateSigned: '2026-01-15' } : {}),
        })
      }
      p.txCodes.forEach((typeCode, j) => {
        transactions.push({
          id: id * 100 + j,
          person: { id },
          typeCode,
          date: `2025-0${j + 1}-10`,
          toTeam: { id: teamOf(1) },
        })
      })
    })
    world.freeAgents = freeAgents
    world.transactions = transactions
    return world
  })

const positionArb = fc.constantFrom(
  { code: '1', name: 'Pitcher', abbreviation: 'P' },
  { code: '2', name: 'Catcher', abbreviation: 'C' },
  { code: '7', name: 'Left Field', abbreviation: 'LF' },
  { code: 'Y', name: 'Two-Way Player', abbreviation: 'TWP' },
)

describe('loadPlayers properties', () => {
  // Feature: mlb-player-data-loader, Property 19: Both groups are always requested
  /** **Validates: Requirements 4.1, 4.2** */
  it('Property 19: each candidate gets hitting and pitching requests at exactly the six affiliated levels', async () => {
    const expectedPlan = AFFILIATED_SPORT_IDS.flatMap((sportId) =>
      (['hitting', 'pitching'] as const).map((group) => `${group}:${sportId}`),
    ).sort()

    // The plan itself: both groups at every affiliated level, nothing else.
    const plan = buildRequestPlan()
    expect(AFFILIATED_SPORT_IDS).toHaveLength(6)
    expect(plan.map((e) => `${e.group}:${e.sportId}`).sort()).toEqual(expectedPlan)

    await fc.assert(
      fc.asyncProperty(worldArb, fc.array(positionArb, { minLength: 6, maxLength: 6 }), async (world, positions) => {
        const ids = Object.keys(world.people!).map(Number)
        ids.forEach((id, i) => {
          world.people![id] = { ...world.people![id], primaryPosition: positions[i % positions.length] }
        })

        const handle = createFakeMlbClient(world)
        await loadPlayers({
          client: handle.client,
          store: createInMemoryPlayerStore(),
          options: {},
          now: () => FIXED_NOW,
        })

        // Candidates are the players whose profile was requested (people absent from every list are not).
        const candidates = new Set(
          handle.requests
            .filter((r) => r.startsWith('/api/v1/people?'))
            .flatMap((r) => (new URLSearchParams(r.split('?')[1]).get('personIds') ?? '').split(',').map(Number)),
        )
        for (const id of ids.filter((i) => candidates.has(i))) {
          const prefix = `/api/v1/people/${id}/stats?`
          const seen = handle.requests
            .filter((r) => r.startsWith(prefix))
            .map((r) => {
              const q = new URLSearchParams(r.slice(prefix.length))
              return `${q.get('group')}:${q.get('sportId')}`
            })
          expect(seen.sort()).toEqual(expectedPlan)
        }
      }),
      RUNS,
    )
  })

  // Feature: mlb-player-data-loader, Property 16: Upsert idempotence
  /** **Validates: Requirements 7.4** */
  it('Property 16: running twice with the same fixtures stores identical rows', async () => {
    await fc.assert(
      fc.asyncProperty(worldArb, async (world) => {
        const store = createInMemoryPlayerStore()
        const run = () =>
          loadPlayers({
            client: createFakeMlbClient(world).client,
            store,
            options: {},
            now: () => FIXED_NOW,
            checkpoint: createInMemoryCheckpointStorage(),
          })

        const first = await run()
        const afterFirst = store.snapshot()
        const second = await run()

        expect(first.failures).toEqual([])
        expect(second.failures).toEqual([])
        expect(store.snapshot()).toEqual(afterFirst)

        // A fresh store loaded once matches too.
        const fresh = createInMemoryPlayerStore()
        await loadPlayers({
          client: createFakeMlbClient(world).client,
          store: fresh,
          options: {},
          now: () => FIXED_NOW,
        })
        expect(fresh.snapshot()).toEqual(afterFirst)
      }),
      RUNS,
    )
  })

  // Feature: mlb-player-data-loader, Property 17: Existing rows are never deleted
  /** **Validates: Requirements 2.7, 5.8, 7.10** */
  it('Property 17: a run never removes stored rows and leaves non-candidates untouched except is_active', async () => {
    await fc.assert(
      fc.asyncProperty(worldArb, worldArb, fc.boolean(), async (before, after, later) => {
        const store = createInMemoryPlayerStore()
        await loadPlayers({
          client: createFakeMlbClient(before).client,
          store,
          options: {},
          now: () => FIXED_NOW,
        })
        const prior = store.snapshot()

        // The second run may be a later date so that stale players get deactivated.
        const now = later ? FIXED_NOW + 400 * 24 * 3600 * 1000 : FIXED_NOW
        await loadPlayers({ client: createFakeMlbClient(after).client, store, options: {}, now: () => now })
        const next = store.snapshot()

        const nextPlayers = new Map(next.players.map((p) => [p.id, p]))
        const nextTeamIds = new Set(next.teams.map((t) => t.id))
        const lineKey = (l: { player_id: number; season: number; sport_id: number; stat_group: string }) =>
          `${l.player_id}|${l.season}|${l.sport_id}|${l.stat_group}`
        const nextLines = new Map(next.lines.map((l) => [lineKey(l), l]))
        const candidateIds = new Set(Object.keys(after.people ?? {}).map(Number))

        for (const t of prior.teams) expect(nextTeamIds.has(t.id)).toBe(true)
        for (const p of prior.players) {
          const kept = nextPlayers.get(p.id)
          expect(kept).toBeDefined()
          if (!candidateIds.has(p.id)) {
            const { is_active: _a, status_reason: _r, ...restPrior } = p
            const { is_active: _a2, status_reason: _r2, ...restKept } = kept!
            expect(restKept).toEqual(restPrior)
          }
        }
        for (const l of prior.lines) {
          const kept = nextLines.get(lineKey(l))
          expect(kept).toBeDefined()
          if (!candidateIds.has(l.player_id)) expect(kept).toEqual(l)
        }
      }),
      RUNS,
    )
  })

  // Feature: mlb-player-data-loader, Property 20: Checkpoint resume
  /** **Validates: Requirements 8.6** */
  it('Property 20: resume skips completed ids when the hash matches and requests all ids otherwise', async () => {
    const requestedIds = (requests: string[]): number[] =>
      requests
        .filter((r) => r.startsWith('/api/v1/people?'))
        .flatMap((r) => (new URLSearchParams(r.split('?')[1]).get('personIds') ?? '').split(',').map(Number))
        .sort((a, b) => a - b)

    await fc.assert(
      fc.asyncProperty(worldArb, fc.array(fc.boolean(), { minLength: 6, maxLength: 6 }), async (world, picks) => {
        // A first run discovers the candidate ids and the real options hash.
        const first = createInMemoryCheckpointStorage()
        const firstHandle = createFakeMlbClient(world)
        await loadPlayers({
          client: firstHandle.client,
          store: createInMemoryPlayerStore(),
          options: {},
          now: () => FIXED_NOW,
          checkpoint: first,
        })
        const all = requestedIds(firstHandle.requests)
        fc.pre(all.length > 0)
        const hash = first.data!.optionsHash
        const completed = all.filter((_, i) => picks[i % picks.length])

        const resumeRun = async (optionsHash: string) => {
          const handle = createFakeMlbClient(world)
          await loadPlayers({
            client: handle.client,
            store: createInMemoryPlayerStore(),
            options: { resume: true },
            now: () => FIXED_NOW,
            checkpoint: createInMemoryCheckpointStorage({ optionsHash, completedIds: completed }),
          })
          return requestedIds(handle.requests)
        }

        // Matching hash: no completed id is requested, every other id is.
        const matching = await resumeRun(hash)
        expect(matching.filter((id) => completed.includes(id))).toEqual([])
        expect(matching).toEqual(all.filter((id) => !completed.includes(id)))

        // Different hash: the checkpoint is ignored and every id is requested.
        const different = await resumeRun(`${hash}-different`)
        expect(different).toEqual(all)
      }),
      RUNS,
    )
  })

  // Feature: mlb-player-data-loader, Property 18: All-or-nothing per player
  /** **Validates: Requirements 8.7, 8.8** */
  it('Property 18: a failed request leaves no rows for that player, others are written, failure recorded', async () => {
    const planCount = AFFILIATED_SPORT_IDS.length * 2
    await fc.assert(
      fc.asyncProperty(
        worldArb,
        fc.nat(),
        fc.integer({ min: -1, max: planCount - 1 }),
        async (world, pick, requestPick) => {
          const baseStore = createInMemoryPlayerStore()
          const base = await loadPlayers({
            client: createFakeMlbClient(world).client,
            store: baseStore,
            options: {},
            now: () => FIXED_NOW,
          })
          expect(base.failures).toEqual([])
          const baseline = baseStore.snapshot()
          fc.pre(baseline.players.length > 0)
          const target = baseline.players[pick % baseline.players.length].id

          // requestPick -1 fails the profile request, otherwise one stats request (group and level).
          const group = requestPick % 2 === 0 ? 'hitting' : 'pitching'
          const sportId = AFFILIATED_SPORT_IDS[Math.floor(Math.max(requestPick, 0) / 2)]
          const inner = createFakeMlbClient(world).client
          const client = {
            getJson: <T>(path: string, query?: Record<string, string | number>): Promise<T> => {
              const isProfile = path === '/api/v1/people' && String(query?.personIds) === String(target)
              const isStats =
                path === `/api/v1/people/${target}/stats` && query?.group === group && query?.sportId === sportId
              if (requestPick < 0 ? isProfile : isStats) {
                return Promise.reject(new Error(`injected failure for ${target}`))
              }
              return inner.getJson<T>(path, query)
            },
          }

          const store = createInMemoryPlayerStore()
          const summary = await loadPlayers({ client, store, options: {}, now: () => FIXED_NOW })
          const snap = store.snapshot()

          expect(summary.failures.map((f) => f.playerId)).toEqual([target])
          expect(snap.players.some((p) => p.id === target)).toBe(false)
          expect(snap.lines.some((l) => l.player_id === target)).toBe(false)
          expect(snap.players).toEqual(baseline.players.filter((p) => p.id !== target))
          expect(snap.lines).toEqual(baseline.lines.filter((l) => l.player_id !== target))
        },
      ),
      RUNS,
    )
  })
})