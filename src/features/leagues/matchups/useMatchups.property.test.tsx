import { act, renderHook, waitFor } from '@testing-library/react'
import fc from 'fast-check'
import type { ReactNode } from 'react'
import { MemoryRouter, useLocation } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { MatchupService } from './matchupService'
import type { SeasonInfo } from './matchupsData'
import { useMatchups } from './useMatchups'

function useProbe(service: MatchupService) {
  const matchups = useMatchups('league-1', { service })
  const location = useLocation()
  return { ...matchups, search: location.search }
}

describe('useMatchups week/URL sync', () => {
  // Feature: league-matchups-page, Property 9: Selected_Week and the URL query string stay in sync
  // **Validates: Requirements 6.8**
  it('keeps the URL week parameter equal to the clamped Selected_Week after setSelectedWeek', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc
          .tuple(fc.integer({ min: 1, max: 30 }), fc.integer({ min: 0, max: 30 }))
          .chain(([first, span]) =>
            fc.record({
              first: fc.constant(first),
              last: fc.constant(first + span),
              current: fc.integer({ min: first, max: first + span }),
            }),
          ),
        fc.integer({ min: -100, max: 200 }),
        async ({ first, last, current }, requested) => {
          const season: SeasonInfo = { firstWeek: first, lastWeek: last, currentWeek: current }
          const service: MatchupService = {
            loadMatchups: async () => ({ ok: true, season, matchups: [] }),
          }
          const wrapper = ({ children }: { children: ReactNode }) => (
            <MemoryRouter initialEntries={['/leagues/league-1/matchups']}>{children}</MemoryRouter>
          )
          const { result, unmount } = renderHook(() => useProbe(service), { wrapper })
          try {
            await waitFor(() => expect(result.current.state).toBe('ready'))
            act(() => result.current.setSelectedWeek(requested))

            const expected = Math.min(Math.max(requested, first), last)
            await waitFor(() => {
              expect(result.current.selectedWeek).toBe(expected)
              expect(new URLSearchParams(result.current.search).get('week')).toBe(String(expected))
            })
          } finally {
            unmount()
          }
        },
      ),
      { numRuns: 25 },
    )
  })
})
