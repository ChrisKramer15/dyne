import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { isViewerTeam } from './matchupHelpers'

const RUNS = { numRuns: 100 }
const idArb = fc.string({ minLength: 1, maxLength: 12 })
const viewerArb = fc.option(idArb, { nil: undefined })

describe('isViewerTeam', () => {
  // Feature: league-matchups-page, Property 14: Own-team highlighting matches id equality
  // **Validates: Requirements 5.6**
  it('is true exactly when the viewer team id is present and equals the team id', () => {
    fc.assert(
      fc.property(idArb, fc.oneof(viewerArb, fc.constant(null)), (teamId, viewerId) => {
        expect(isViewerTeam(teamId, viewerId)).toBe(viewerId != null && viewerId === teamId)
      }),
      RUNS,
    )
  })

  it('is true when ids are identical and false when the viewer id is missing', () => {
    fc.assert(
      fc.property(idArb, (id) => {
        expect(isViewerTeam(id, id)).toBe(true)
        expect(isViewerTeam(id, null)).toBe(false)
        expect(isViewerTeam(id, undefined)).toBe(false)
      }),
      RUNS,
    )
  })
})
