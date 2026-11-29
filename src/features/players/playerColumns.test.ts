import { describe, it, expect } from 'vitest'
import { BIO_COLUMNS, HITTING_COLUMNS, columnsFor, formatCell, parseNumberFilter, statPresenceKey } from './playerColumns'

const col = (key: string) => [...BIO_COLUMNS, ...HITTING_COLUMNS].find((c) => c.key === key)!

describe('parseNumberFilter', () => {
  it('returns no conditions for empty input', () => {
    expect(parseNumberFilter('')).toEqual([])
    expect(parseNumberFilter('   ')).toEqual([])
  })
  it('parses comparison operators', () => {
    expect(parseNumberFilter('>10')).toEqual([{ op: 'gt', value: 10 }])
    expect(parseNumberFilter('>=.300')).toEqual([{ op: 'gte', value: 0.3 }])
    expect(parseNumberFilter('< 5')).toEqual([{ op: 'lt', value: 5 }])
    expect(parseNumberFilter('<=5')).toEqual([{ op: 'lte', value: 5 }])
    expect(parseNumberFilter('=3')).toEqual([{ op: 'eq', value: 3 }])
  })
  it('treats a bare number as equals', () => {
    expect(parseNumberFilter('30')).toEqual([{ op: 'eq', value: 30 }])
  })
  it('parses inclusive ranges with .. or -', () => {
    const range = [
      { op: 'gte', value: 10 },
      { op: 'lte', value: 20 },
    ]
    expect(parseNumberFilter('10..20')).toEqual(range)
    expect(parseNumberFilter('10-20')).toEqual(range)
    expect(parseNumberFilter('.250 .. .300')).toEqual([
      { op: 'gte', value: 0.25 },
      { op: 'lte', value: 0.3 },
    ])
  })
  it('rejects anything else', () => {
    for (const bad of ['abc', '>', '1..', '>>5', '5 5', '10-', '1e3']) {
      expect(parseNumberFilter(bad)).toBeNull()
    }
  })
})

describe('formatCell', () => {
  it('shows a dash for missing values', () => {
    expect(formatCell(col('hit_hr'), null)).toBe('-')
    expect(formatCell(col('hit_hr'), undefined)).toBe('-')
  })
  it('formats batting rates with three decimals and no leading zero', () => {
    expect(formatCell(col('hit_avg'), 0.331)).toBe('.331')
    expect(formatCell(col('hit_ops'), 1.145)).toBe('1.145')
    expect(formatCell(col('hit_avg'), 0)).toBe('.000')
  })
  it('formats counts, levels and text', () => {
    expect(formatCell(col('hit_hr'), 53)).toBe('53')
    expect(formatCell(col('sport_id'), 11)).toBe('Triple-A')
    expect(formatCell(col('position'), 'SS')).toBe('SS')
  })
  it('formats ERA and innings pitched', () => {
    const pit = columnsFor('pitching')
    expect(formatCell(pit.find((c) => c.key === 'pit_era')!, 2.5)).toBe('2.50')
    expect(formatCell(pit.find((c) => c.key === 'pit_ip')!, 123.1)).toBe('123.1')
  })
})

describe('columnsFor', () => {
  it('adds the matching stat columns to the bio columns', () => {
    expect(columnsFor('all')).toEqual(BIO_COLUMNS)
    expect(columnsFor('hitting').map((c) => c.key)).toContain('hit_hr')
    expect(columnsFor('hitting').map((c) => c.key)).not.toContain('pit_era')
    expect(columnsFor('pitching').map((c) => c.key)).toContain('pit_era')
  })
  it('has unique column keys in every view', () => {
    for (const v of ['hitting', 'pitching', 'all'] as const) {
      const keys = columnsFor(v).map((c) => c.key)
      expect(new Set(keys).size).toBe(keys.length)
    }
  })
})

describe('statPresenceKey', () => {
  it('limits hitting and pitching views but not the all view', () => {
    expect(statPresenceKey('hitting')).toBe('hit_sport_id')
    expect(statPresenceKey('pitching')).toBe('pit_sport_id')
    expect(statPresenceKey('all')).toBeNull()
  })
})
