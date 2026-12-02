import 'reflect-metadata'
import { plainToInstance } from 'class-transformer'
import { validate } from 'class-validator'
import { CreateSectionDto } from './create-section.dto'
import { UpdateSectionDto } from './update-section.dto'
import { EnrollStudentDto } from './enroll-student.dto'

const meeting = { day: 'Mon', startTime: '09:00', endTime: '10:30' }

async function problems<T extends object>(type: new () => T, input: object) {
  return (await validate(plainToInstance(type, input), { whitelist: true, forbidNonWhitelisted: true })).map(
    (error) => error.property,
  )
}

describe('section inputs', () => {
  it('holds an update to the length limits a create already has', async () => {
    expect(await problems(UpdateSectionDto, { section: 'x'.repeat(101) })).toContain('section')
    expect(await problems(UpdateSectionDto, { room: 'x'.repeat(101) })).toContain('room')
    expect(await problems(UpdateSectionDto, { semester: 'x'.repeat(101) })).toContain('semester')
    expect(await problems(UpdateSectionDto, { roomId: 'x'.repeat(129) })).toContain('roomId')
    expect(await problems(UpdateSectionDto, { section: 'B', room: 'R2', semester: '2026' })).toEqual([])
  })

  it('caps and requires a schedule on an update, as a create does', async () => {
    expect(await problems(UpdateSectionDto, { schedule: Array(8).fill(meeting) })).toContain('schedule')
    expect(await problems(UpdateSectionDto, { schedule: [] })).toContain('schedule')
    expect(await problems(UpdateSectionDto, { schedule: [meeting] })).toEqual([])
  })

  it.each(['section', 'room', 'semester'])('refuses a %s that is only spaces', async (field) => {
    const create = {
      subjectId: 's1',
      section: 'A',
      room: 'R1',
      semester: '2026',
      schedule: [meeting],
      [field]: '     ',
    }
    expect(await problems(CreateSectionDto, create)).toContain(field)
    expect(await problems(UpdateSectionDto, { [field]: '     ' })).toContain(field)
  })

  it('trims what it keeps', () => {
    const dto = plainToInstance(CreateSectionDto, {
      section: ' A ',
      course: ' BSIT ',
      room: ' R1 ',
      semester: ' 2026 ',
    })
    expect([dto.section, dto.course, dto.room, dto.semester]).toEqual(['A', 'BSIT', 'R1', '2026'])
  })

  it('limits the name of a student the professor adds', async () => {
    expect(await problems(EnrollStudentDto, { studentId: 'u1', studentName: 'x'.repeat(201) })).toContain('studentName')
    expect(await problems(EnrollStudentDto, { studentId: 'u1', studentName: '   ' })).toContain('studentName')
    expect(await problems(EnrollStudentDto, { studentId: 'u1', studentName: 'Ana Reyes' })).toEqual([])
  })
})
