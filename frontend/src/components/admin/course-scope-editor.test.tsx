import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { CAMPUS_COURSES } from '@polycheck/shared'
import { CourseScopeEditor, type CourseScopeValue } from './course-scope-editor'

afterEach(cleanup)

function renderEditor(value: CourseScopeValue) {
  const onChange = vi.fn()
  render(<CourseScopeEditor value={value} onChange={onChange} />)
  return onChange
}

describe('CourseScopeEditor', () => {
  it('offers exactly the catalog courses', () => {
    renderEditor({ managedCourses: [], managesAllCourses: false })
    for (const course of CAMPUS_COURSES) {
      expect(screen.getByRole('checkbox', { name: `${course.code} — ${course.name}` })).toBeInTheDocument()
    }
    expect(screen.getAllByRole('checkbox')).toHaveLength(CAMPUS_COURSES.length + 1)
  })

  it('adds and removes a course without touching the all-courses switch', () => {
    const onChange = renderEditor({ managedCourses: ['BSIT'], managesAllCourses: false })
    fireEvent.click(screen.getByRole('checkbox', { name: /^BSHM/ }))
    expect(onChange).toHaveBeenLastCalledWith({ managedCourses: ['BSIT', 'BSHM'], managesAllCourses: false })
    fireEvent.click(screen.getByRole('checkbox', { name: /^BSIT/ }))
    expect(onChange).toHaveBeenLastCalledWith({ managedCourses: [], managesAllCourses: false })
  })

  it('marks every course as covered and locks the list when all courses is on (Head of Academic Programs)', () => {
    const onChange = renderEditor({ managedCourses: [], managesAllCourses: true })
    const bsit = screen.getByRole('checkbox', { name: /^BSIT/ }) as HTMLInputElement
    expect(bsit.checked).toBe(true)
    expect(bsit.closest('fieldset')).toBeDisabled()
    fireEvent.click(screen.getByRole('checkbox', { name: /all courses/i }))
    expect(onChange).toHaveBeenLastCalledWith({ managedCourses: [], managesAllCourses: false })
  })

  it('warns that an empty scope sees no data', () => {
    renderEditor({ managedCourses: [], managesAllCourses: false })
    expect(screen.getByRole('note')).toHaveTextContent(/no courses selected/i)
    cleanup()
    renderEditor({ managedCourses: ['BSIT'], managesAllCourses: false })
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
  })
})
