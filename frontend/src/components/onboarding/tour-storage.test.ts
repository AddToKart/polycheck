import { beforeEach, describe, expect, it, vi } from 'vitest'
import { tourStepsFor } from './tour-content'
import {
  readTourOutcome,
  tourStorageKey,
  writeTourOutcome,
} from './tour-storage'

describe('guided tour progress', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('keeps completion separate for each account and role', () => {
    writeTourOutcome(localStorage, 'student-1', 'student', 'completed')
    writeTourOutcome(localStorage, 'teacher-1', 'teacher', 'skipped')

    expect(readTourOutcome(localStorage, 'student-1', 'student')).toBe('completed')
    expect(readTourOutcome(localStorage, 'teacher-1', 'teacher')).toBe('skipped')
    expect(readTourOutcome(localStorage, 'student-2', 'student')).toBeNull()
  })

  it('ignores corrupt or stale progress without crashing login', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    localStorage.setItem(tourStorageKey('student-1', 'student'), '{bad json')

    expect(readTourOutcome(localStorage, 'student-1', 'student')).toBeNull()
    expect(warn).toHaveBeenCalledOnce()
    warn.mockRestore()
  })

  it('covers the role workflows and excludes obvious navigation controls', () => {
    const studentText = tourStepsFor('student').map((step) => `${step.title} ${step.description}`).join(' ')
    const facultyText = tourStepsFor('teacher').map((step) => `${step.title} ${step.description}`).join(' ')

    expect(studentText).toMatch(/scan/i)
    expect(studentText).toMatch(/offline/i)
    expect(studentText).toMatch(/QAC/i)
    expect(studentText).toMatch(/replay/i)
    expect(facultyText).toMatch(/QR/i)
    expect(facultyText).toMatch(/export/i)
    expect(facultyText).toMatch(/disputes/i)
    expect(facultyText).toMatch(/at-risk/i)
    expect(`${studentText} ${facultyText}`).not.toMatch(/back button/i)
  })
})
