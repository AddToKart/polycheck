import { describe, expect, it } from 'vitest'
import { isInTerm, listTerms, parseTerm, pickCurrentTerm } from './term'

describe('school terms', () => {
  it('reads different spellings of one term as the same term', () => {
    const expected = { key: '2026-1', label: '1st Semester AY 2026-2027' }
    for (const name of [
      '1st Semester AY 2026-2027',
      'First Semester, AY 2026-2027',
      '  first semester  A.Y. 2026 - 2027 ',
      '1st Sem 2026–27',
    ]) {
      expect(parseTerm(name)).toEqual(expected)
    }
    expect(parseTerm('2nd Semester AY 2025-2026')?.key).toBe('2025-2')
    expect(parseTerm('Summer AY 2026-2027')).toEqual({ key: '2026-3', label: 'Summer AY 2026-2027' })
  })

  it('keeps a name it cannot read as its own term', () => {
    expect(parseTerm('Trimester B')).toEqual({ key: 'other:trimester b', label: 'Trimester B' })
    // A year range that is not one academic year is not guessed at.
    expect(parseTerm('1st Semester 2026-2030')?.key).toBe('other:1st semester 2026-2030')
    expect(parseTerm('   ')).toBeNull()
    expect(parseTerm(undefined)).toBeNull()
  })

  it('lists terms newest first with unreadable names last', () => {
    const terms = listTerms([
      'Trimester B',
      '2nd Semester AY 2025-2026',
      'First Semester, AY 2026-2027',
      '1st Semester AY 2026-2027',
      '',
      'Summer AY 2025-2026',
    ])
    expect(terms.map((term) => term.key)).toEqual(['2026-1', '2025-3', '2025-2', 'other:trimester b'])
  })

  it('starts on the chosen term when it has classes, and on the newest otherwise', () => {
    const terms = listTerms(['2nd Semester AY 2025-2026', '1st Semester AY 2026-2027'])
    expect(pickCurrentTerm(terms, 'Second Semester AY 2025-2026')?.key).toBe('2025-2')
    expect(pickCurrentTerm(terms, '1st Semester AY 2030-2031')?.key).toBe('2026-1')
    expect(pickCurrentTerm(terms, '')?.key).toBe('2026-1')
    expect(pickCurrentTerm([], 'Summer AY 2026-2027')).toBeNull()
  })

  it('matches a section to a term key', () => {
    expect(isInTerm('First Semester, AY 2026-2027', '2026-1')).toBe(true)
    expect(isInTerm('2nd Semester AY 2026-2027', '2026-1')).toBe(false)
  })
})
