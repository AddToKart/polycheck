import { describe, expect, it, vi } from 'vitest'
import {
  activeFilters,
  datePresetOf,
  datePresetRange,
  describeDateRange,
  effectiveTermKey,
  sectionChoices,
  termOptions,
  EMPTY_FACETS,
  type FilterDefinition,
} from './list-filters'

// Monday, November 30, 2026, late evening on campus.
const NOW = new Date('2026-11-30T14:00:00.000Z')

describe('date choices', () => {
  it('counts on the campus calendar, with weeks from Monday', () => {
    expect(datePresetRange('today', NOW)).toEqual({ from: '2026-11-30', to: '2026-11-30' })
    expect(datePresetRange('week', NOW)).toEqual({ from: '2026-11-30', to: '2026-12-06' })
    expect(datePresetRange('week', new Date('2026-12-06T05:00:00.000Z'))).toEqual({ from: '2026-11-30', to: '2026-12-06' })
    expect(datePresetRange('month', NOW)).toEqual({ from: '2026-11-01', to: '2026-11-30' })
    expect(datePresetRange('', NOW)).toEqual({ from: '', to: '' })
    // 4 AM in Manila is still the previous day in UTC.
    expect(datePresetRange('today', new Date('2026-11-29T20:00:00.000Z')).from).toBe('2026-11-30')
  })

  it('recognises a preset from its dates and names a custom range', () => {
    expect(datePresetOf('2026-11-30', '2026-12-06', NOW)).toBe('week')
    expect(datePresetOf('2026-11-02', '2026-11-09', NOW)).toBe('custom')
    expect(describeDateRange('2026-11-02', '2026-11-09', NOW)).toBe('Nov 2, 2026 to Nov 9, 2026')
    expect(describeDateRange('2026-11-02', '', NOW)).toBe('From Nov 2, 2026')
  })
})

describe('active filters', () => {
  it('labels only the filters in use and removes them one at a time', () => {
    const onCourse = vi.fn()
    const onDate = vi.fn()
    const filters: FilterDefinition[] = [
      { kind: 'select', id: 'course', label: 'Course', value: 'BSIT', options: [{ value: 'BSIT', label: 'BSIT' }], onChange: onCourse },
      { kind: 'select', id: 'room', label: 'Room', value: '', options: [], onChange: vi.fn() },
      { kind: 'date', id: 'date', label: 'Date', from: '2026-01-05', to: '2026-01-09', onChange: onDate },
    ]

    const chips = activeFilters(filters)

    expect(chips.map((chip) => chip.label)).toEqual(['Course: BSIT', 'Date: Jan 5, 2026 to Jan 9, 2026'])
    chips[0].remove()
    chips[1].remove()
    expect(onCourse).toHaveBeenCalledWith('')
    expect(onDate).toHaveBeenCalledWith({ from: '', to: '' })
  })
})

describe('term choice', () => {
  const terms = [
    { key: '2026-1', label: '1st Semester AY 2026-2027' },
    { key: '2025-2', label: '2nd Semester AY 2025-2026' },
  ]

  it('follows the current term unless a section or another term was chosen', () => {
    expect(effectiveTermKey('', '2026-1')).toBe('2026-1')
    expect(effectiveTermKey('', '2026-1', 'sec-old')).toBeNull()
    expect(effectiveTermKey('2025-2', '2026-1', 'sec-old')).toBe('2025-2')
    expect(effectiveTermKey('all', '2026-1')).toBeNull()
  })

  it('offers the current term first and all terms last', () => {
    expect(termOptions(terms, '2026-1')).toEqual([
      { value: '', label: 'Current: 1st Semester AY 2026-2027' },
      { value: '2025-2', label: '2nd Semester AY 2025-2026' },
      { value: 'all', label: 'All terms' },
    ])
    expect(termOptions([], null)).toEqual([{ value: '', label: 'All terms' }])
  })
})

describe('linked choices', () => {
  it('offers only sections that fit the other filters', () => {
    const section = (value: string, extra: Record<string, string>) => ({
      value,
      label: value,
      termKey: '2026-1',
      course: 'BSIT',
      subjectId: 's1',
      professorId: 'p1',
      ...extra,
    })
    const facets = {
      ...EMPTY_FACETS,
      sections: [section('a', {}), section('b', { course: 'BSHM' }), section('c', { termKey: '2025-2' })],
    }

    expect(sectionChoices(facets, { course: 'BSIT' }, '2026-1').map((item) => item.value)).toEqual(['a'])
    expect(sectionChoices(facets, {}, null)).toHaveLength(3)
    expect(sectionChoices(facets, { subjectId: 'other' }, null)).toEqual([])
  })
})
