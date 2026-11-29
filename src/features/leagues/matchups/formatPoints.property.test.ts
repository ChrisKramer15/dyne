import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { formatPoints } from './scoreCalculator'

describe('formatPoints properties', () => {
  // Feature: league-matchups-page, Property 13: Displayed fantasy points always show two decimal places
  it('always shows exactly two digits after the decimal point', () => {
    // **Validates: Requirements 4.8**
    fc.assert(
      fc.property(
        fc.double({ min: -1_000_000, max: 1_000_000, noNaN: true, noDefaultInfinity: true }),
        (points) => {
          expect(formatPoints(points)).toMatch(/^-?\d+\.\d{2}$/)
        },
      ),
      { numRuns: 100 },
    )
  })
})
