import { cleanup, render, screen } from '@testing-library/react'
import fc from 'fast-check'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MatchupsRoute } from './RouteViews'

const loadMatchups = vi.fn()
const getDefaultMatchupService = vi.hoisted(() => vi.fn())

vi.mock('../features/leagues/matchups/matchupService', () => ({ getDefaultMatchupService }))

afterEach(() => {
  cleanup()
  loadMatchups.mockClear()
  getDefaultMatchupService.mockReset()
})

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Arbitrary strings plus near-miss UUIDs (a valid UUID with one extra or invalid character).
const nonUuid = fc
  .oneof(
    fc.string({ minLength: 1 }),
    fc.uuid().map((u) => `${u}x`),
    fc.tuple(fc.uuid(), fc.nat(35)).map(([u, i]) => `${u.slice(0, i)}g${u.slice(i + 1)}`),
    fc.uuid().map((u) => u.replace(/-/g, '')),
  )
  .filter((s) => !UUID_PATTERN.test(s) && !/^\.+$/.test(s))

// Feature: league-matchups-page, Property 10: Invalid league id never reaches the service
describe('Feature: league-matchups-page, Property 10: Invalid league id never reaches the service', () => {
  /** **Validates: Requirements 2.2** */
  it('renders NotFoundView and never calls loadMatchups for non-UUID league ids', () => {
    getDefaultMatchupService.mockReturnValue({ loadMatchups })
    fc.assert(
      fc.property(nonUuid, (leagueId) => {
        const router = createMemoryRouter(
          [{ path: '/leagues/:leagueId/matchups', element: <MatchupsRoute /> }],
          { initialEntries: [`/leagues/${encodeURIComponent(leagueId)}/matchups`] },
        )
        const { unmount } = render(<RouterProvider router={router} />)
        const found = screen.queryByRole('heading', { level: 1, name: 'Page not found' }) !== null
        unmount()
        return found && loadMatchups.mock.calls.length === 0 && getDefaultMatchupService.mock.calls.length === 0
      }),
      { numRuns: 50 },
    )
    expect(loadMatchups).not.toHaveBeenCalled()
  })
})
