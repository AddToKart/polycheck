import { plainToInstance } from 'class-transformer'
import { validate } from 'class-validator'
import { CreateStudentDto, CreateTeacherDto, ResetPasswordDto } from './manage-user.dto'

describe('user management DTOs', () => {
  it('accepts a complete student account request and converts the year level', async () => {
    const dto = plainToInstance(CreateStudentDto, {
      fullName: 'Test Student',
      studentId: '2026-00001-MN-0',
      email: 'student@student.example.edu.ph',
      password: 'Temporary1!Secure',
      program: 'BS Computer Science',
      yearLevel: '2',
      department: 'CCIS',
    })

    await expect(validate(dto)).resolves.toEqual([])
    expect(dto.yearLevel).toBe(2)
  })

  it.each([
    ['weak password', { password: 'too-weak' }],
    ['malformed student ID', { studentId: '2026-1' }],
    ['invalid year level', { yearLevel: 9 }],
  ])('rejects student requests with %s', async (_label, override) => {
    const dto = plainToInstance(CreateStudentDto, {
      fullName: 'Test Student',
      studentId: '2026-00001-MN-0',
      password: 'Temporary1!Secure',
      program: 'BS Computer Science',
      yearLevel: 2,
      department: 'CCIS',
      ...override,
    })

    await expect(validate(dto)).resolves.not.toEqual([])
  })

  it('accepts a student request without a department (the campus has none; it defaults to the course code)', async () => {
    const dto = plainToInstance(CreateStudentDto, {
      fullName: 'Test Student',
      studentId: '2026-00001-MN-0',
      password: 'Temporary1!Secure',
      program: 'BSIT',
      yearLevel: 2,
    })

    await expect(validate(dto)).resolves.toEqual([])
  })

  it('applies the same strong-password policy to teacher creation and password resets', async () => {
    const teacher = plainToInstance(CreateTeacherDto, {
      fullName: 'Test Teacher',
      email: 'teacher@example.edu.ph',
      password: 'weak-password',
    })
    const reset = plainToInstance(ResetPasswordDto, { password: 'weak-password' })

    expect(await validate(teacher)).not.toEqual([])
    expect(await validate(reset)).not.toEqual([])
  })

  describe('a person name and email', () => {
    const student = (overrides: object) =>
      plainToInstance(CreateStudentDto, {
        fullName: 'Ana Reyes',
        studentId: '2024-00001-MN-0',
        program: 'BSIT',
        yearLevel: 2,
        ...overrides,
      })

    it.each([
      ['only spaces', '      '],
      ['only digits', '12345'],
      ['only symbols', '-- --'],
    ])('refuses a name that is %s', async (_label, fullName) => {
      expect((await validate(student({ fullName }))).map((error) => error.property)).toContain('fullName')
    })

    it('trims a name and an email before keeping them', async () => {
      const dto = student({ fullName: '  Ana Reyes  ', email: '  ana@student.example.edu.ph ' })
      expect(await validate(dto)).toEqual([])
      expect(dto.fullName).toBe('Ana Reyes')
      expect(dto.email).toBe('ana@student.example.edu.ph')
    })

    it('accepts names with accents, dots and hyphens', async () => {
      for (const fullName of ['Ma. Cristina dela Cruz', "D'Souza-Reyes Jr.", 'José Niño']) {
        expect(await validate(student({ fullName }))).toEqual([])
      }
    })
  })
})
