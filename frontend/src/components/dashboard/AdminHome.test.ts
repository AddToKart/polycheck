import { describe, expect, it } from 'vitest'
import { classSentence } from './AdminHome'

describe('classSentence', () => {
  it('says classes have ended once none is running', () => {
    expect(classSentence(2, 2, 0)).toBe('All 2 classes today have ended.')
    expect(classSentence(1, 1, 0)).toBe('Today’s only class has ended.')
    expect(classSentence(1, 3, 0)).toBe('1 of today’s 3 classes has ended.')
  })

  it('counts the classes still running', () => {
    expect(classSentence(2, 3, 1)).toBe('2 of today’s 3 classes have started; 1 is running now.')
  })

  it('counts a class left running with another date apart from today', () => {
    expect(classSentence(1, 2, 2, 2)).toBe(
      '1 of today’s 2 classes has ended. 2 classes dated other days are still running.',
    )
    expect(classSentence(0, 0, 1, 1)).toBe(
      'No class meetings were created for today. 1 class dated another day is still running.',
    )
  })

  it('covers a day with nothing started', () => {
    expect(classSentence(0, 0, 0)).toBe('No class meetings were created for today.')
    expect(classSentence(0, 2, 0)).toBe('2 class meetings are set for today and none has started.')
  })
})
