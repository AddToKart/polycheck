import { describe, expect, it } from 'vitest'
import { enrollmentShareText } from './share-enrollment'

describe('enrollmentShareText', () => {
  it('names the class, the steps and the code', () => {
    const text = enrollmentShareText({ subjectName: 'Ethics', sectionLabel: 'Section 4-1 · BSIT', code: 'ABC123' })
    expect(text).toContain('Join Ethics (Section 4-1 · BSIT) in PolyCheck.')
    expect(text).toContain('type this code: ABC123')
    expect(text).not.toContain('works until')
  })

  it('says until when the code works', () => {
    expect(
      enrollmentShareText({ sectionLabel: 'Section 1', code: 'X', expiry: '2026-12-19T00:00:00.000Z' }),
    ).toMatch(/works until .*2026/)
  })
})
