import { describe, expect, it } from 'vitest'
import { parseScheduleDay, readClockCell, readScheduleSheet, splitCourseSection, type SheetCell } from './schedule-file'

/** Excel times arrive as dates on 1899-12-30; this is what the reader returned for the real template. */
const excelTime = (hhmm: string) => new Date(`1899-12-30T${hhmm}:00.000Z`)

function sheet(...classes: SheetCell[][]): SheetCell[][] {
  const rows: SheetCell[][] = [
    ['Professor Class Schedule'],
    ['One professor per file.'],
    ['Professor (LAST, FIRST)', null, 'SAMPLE, PROFESSOR'],
    ['School email (optional)', null, 'prof.sample@example.edu.ph'],
    ['School year', null, '2026-2027'],
    ['Semester', null, '1st Semester'],
    [],
    ['Class', null, null, 'First meeting', null, null, null, 'Second meeting'],
    ['Subject code', 'Subject title', 'Course and section', 'Day', 'Start time', 'End time', 'Room (optional)', 'Day', 'Start time', 'End time', 'Room (optional)', 'Schedule'],
    ...classes,
  ]
  while (rows.length < 27) rows.push(Array<SheetCell>(12).fill(null))
  return rows
}

describe('class schedule file', () => {
  it('reads the details and a class that meets twice, from fixed cells', () => {
    const content = readScheduleSheet(
      sheet(
        ['ITE 401', 'Sample Elective', 'BSIT-SM 4-1', 'Tuesday', excelTime('18:00'), excelTime('20:00'), 'Lab 1', 'Saturday', excelTime('14:00'), excelTime('17:00'), 'Lab 1', 'T/S …'],
        [null, null, null, null, null, null, null, null, null, null, null, ''],
        ['IT 205', 'Sample Subject B', 'BSIT-SM 2-1', 'Tuesday', '9:00 AM', 0.5, null, null, null, null, null],
      ),
    )

    expect(content).toMatchObject({
      professorName: 'SAMPLE, PROFESSOR',
      professorEmail: 'prof.sample@example.edu.ph',
      schoolYear: '2026-2027',
      semester: '1st Semester',
    })
    expect(content.rows).toEqual([
      {
        row: 10,
        subjectCode: 'ITE 401',
        subjectTitle: 'Sample Elective',
        courseSection: 'BSIT-SM 4-1',
        meetings: [
          { day: 'Tuesday', startTime: '18:00', endTime: '20:00', room: 'Lab 1' },
          { day: 'Saturday', startTime: '14:00', endTime: '17:00', room: 'Lab 1' },
        ],
      },
      {
        row: 12,
        subjectCode: 'IT 205',
        subjectTitle: 'Sample Subject B',
        courseSection: 'BSIT-SM 2-1',
        meetings: [{ day: 'Tuesday', startTime: '09:00', endTime: '12:00' }],
      },
    ])
  })

  it('keeps a half-filled meeting so the server can point at it', () => {
    const [row] = readScheduleSheet(sheet(['IT 1', 'A', 'BSIT 1-1', 'Monday', excelTime('08:00'), excelTime('10:00'), null, 'Friday'])).rows
    expect(row.meetings[1]).toEqual({ day: 'Friday', startTime: '', endTime: '' })
  })

  it('refuses another spreadsheet and an empty template', () => {
    expect(() => readScheduleSheet([['Student number', 'Name']])).toThrow(/not the class schedule template/)
    expect(() => readScheduleSheet(sheet())).toThrow(/lists no classes/)
  })

  it('reads times however Excel or a person wrote them', () => {
    expect(readClockCell(excelTime('13:30'))).toBe('13:30')
    // Floating point can land just under the minute.
    expect(readClockCell(0.7499999999)).toBe('18:00')
    expect(readClockCell('06:00PM')).toBe('18:00')
    expect(readClockCell('12:00 a.m.')).toBe('00:00')
    expect(readClockCell('7 pm')).toBe('19:00')
    expect(readClockCell('8:05')).toBe('08:05')
    expect(readClockCell('13:00 PM')).toBe('13:00 PM')
    expect(readClockCell('after lunch')).toBe('after lunch')
    expect(readClockCell(null)).toBe('')
  })

  it('reads day names and PUPSIS day codes', () => {
    expect(['M', 'T', 'W', 'TH', 'F', 'S', 'SUN'].map(parseScheduleDay)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])
    expect(parseScheduleDay('Thursday')).toBe('Thu')
    expect(parseScheduleDay('someday')).toBeNull()
  })

  it('splits a PUPSIS course and section, dropping the campus suffix', () => {
    expect(splitCourseSection('BSIT-SM 4-1')).toEqual({ course: 'BSIT', section: '4-1' })
    expect(splitCourseSection(' bsit  4-1 ')).toEqual({ course: 'BSIT', section: '4-1' })
    expect(splitCourseSection('BSCpE-SM 1-1')?.course).toBeDefined()
    expect(splitCourseSection('XYZ-SM 4-1')).toBeNull()
    expect(splitCourseSection('BSIT')).toBeNull()
  })

  it('reads a section the way PolyCheck shows it, and full program names', () => {
    const bsit1 = { course: 'BSIT', section: '1' }
    expect(splitCourseSection('Section 1 · Bachelor of Science in Information Technology')).toEqual(bsit1)
    expect(splitCourseSection('Section 1 · BSIT')).toEqual(bsit1)
    expect(splitCourseSection('BSIT · Section 1')).toEqual(bsit1)
    expect(splitCourseSection('BSIT | 1')).toEqual(bsit1)
    expect(splitCourseSection('BSIT, Section 1')).toEqual(bsit1)
    expect(splitCourseSection('BSIT Section 1')).toEqual(bsit1)
    expect(splitCourseSection('Bachelor of Science in Information Technology 4-1')).toEqual({ course: 'BSIT', section: '4-1' })
    expect(splitCourseSection('BSIT-SM - 4-1')).toEqual({ course: 'BSIT', section: '4-1' })
    expect(splitCourseSection('Section 1 · Unknown Program')).toBeNull()
    expect(splitCourseSection('')).toBeNull()
  })
})
