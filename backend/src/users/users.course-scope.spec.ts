import { BadRequestException } from '@nestjs/common'
import { UsersService } from './users.service'
import type { RequestUser } from '../auth/authenticated-principal'

const institutionAdmin: RequestUser = { id: 'admin-1', role: 'super_admin', scope: 'institution' }

const teacherTarget = {
  id: 't-9',
  role: 'teacher',
  department: null,
  program: null,
  isItCoordinator: false,
  isDepartmentHead: false,
  managedCourses: [] as string[],
  managesAllCourses: false,
}
const bsitStudent = { id: 's-1', role: 'student', department: 'BSIT', program: 'BSIT' }

function buildPrisma(target: unknown = teacherTarget) {
  return {
    user: {
      findUnique: jest.fn().mockResolvedValue(target),
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn().mockResolvedValue({ id: 'created-1', role: 'student', department: 'BSIT' }),
      update: jest.fn().mockResolvedValue({ id: 't-9', role: 'teacher', department: null }),
    },
    auditLog: { create: jest.fn().mockResolvedValue({ id: 'audit-1' }) },
  }
}

const designationAudit = (prisma: ReturnType<typeof buildPrisma>) =>
  prisma.auditLog.create.mock.calls.find((call) => call[0].data.action === 'admin.user.designations_changed')?.[0].data
    .metadata

describe('UsersService course scope', () => {
  const original = process.env.COURSE_SCOPE_MODE
  afterEach(() => {
    if (original === undefined) delete process.env.COURSE_SCOPE_MODE
    else process.env.COURSE_SCOPE_MODE = original
  })

  describe('designee course scope writes', () => {
    beforeEach(() => {
      process.env.COURSE_SCOPE_MODE = 'course'
    })

    it('lets a super admin set normalized courses and records the before/after in the designation audit', async () => {
      const prisma = buildPrisma()
      const service = new UsersService(prisma as never)

      await service.updateUser(
        't-9',
        { isDepartmentHead: true, managedCourses: ['bs information technology', 'BSIT', 'BSHM'] },
        institutionAdmin,
      )

      expect(prisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ isDepartmentHead: true, managedCourses: ['BSIT', 'BSHM'] }),
        }),
      )
      expect(designationAudit(prisma)).toEqual(
        expect.objectContaining({
          courseScope: {
            from: { managedCourses: [], managesAllCourses: false },
            to: { managedCourses: ['BSIT', 'BSHM'], managesAllCourses: false },
          },
        }),
      )
    })

    it('records a Head of Academic Programs toggle', async () => {
      const prisma = buildPrisma()
      const service = new UsersService(prisma as never)

      await service.updateUser('t-9', { managesAllCourses: true }, institutionAdmin)

      expect(prisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ managesAllCourses: true }) }),
      )
      expect(designationAudit(prisma)).toEqual(
        expect.objectContaining({
          courseScope: expect.objectContaining({ to: { managedCourses: [], managesAllCourses: true } }),
        }),
      )
    })

    it('writes no scope audit when the scope did not actually change', async () => {
      const prisma = buildPrisma({ ...teacherTarget, managedCourses: ['BSIT'] })
      const service = new UsersService(prisma as never)

      await service.updateUser('t-9', { managedCourses: ['bsit'], fullName: 'Renamed' }, institutionAdmin)

      expect(designationAudit(prisma)).toBeUndefined()
    })

    it('rejects unknown courses and oversized lists before touching the row', async () => {
      const prisma = buildPrisma()
      const service = new UsersService(prisma as never)

      await expect(
        service.updateUser('t-9', { managedCourses: ['BSIT', 'BS Basket Weaving'] }, institutionAdmin),
      ).rejects.toThrow(/Unknown course: BS Basket Weaving/)
      await expect(
        service.updateUser('t-9', { managedCourses: Array.from({ length: 21 }, () => 'BSIT') }, institutionAdmin),
      ).rejects.toBeInstanceOf(BadRequestException)
      expect(prisma.user.update).not.toHaveBeenCalled()
    })

    it('only teacher accounts can carry a scope', async () => {
      const prisma = buildPrisma(bsitStudent)
      const service = new UsersService(prisma as never)
      await expect(service.updateUser('s-1', { managedCourses: ['BSIT'] }, institutionAdmin)).rejects.toBeInstanceOf(
        BadRequestException,
      )
    })

    it('does not require a department to designate a head in course mode (the campus has none)', async () => {
      process.env.COURSE_SCOPE_MODE = 'course'
      const prisma = buildPrisma()
      const service = new UsersService(prisma as never)
      await expect(
        service.updateUser('t-9', { isDepartmentHead: true, managedCourses: ['BSIT'] }, institutionAdmin),
      ).resolves.toBeDefined()
    })

    it('still requires a department in legacy mode', async () => {
      process.env.COURSE_SCOPE_MODE = 'legacy'
      const prisma = buildPrisma()
      const service = new UsersService(prisma as never)
      await expect(service.updateUser('t-9', { isDepartmentHead: true }, institutionAdmin)).rejects.toBeInstanceOf(
        BadRequestException,
      )
    })
  })
})

describe('UsersService student creation', () => {
  it('stores the program as its course code and mirrors it into the legacy department', async () => {
    const prisma = buildPrisma()
    await new UsersService(prisma as never).createStudent(
      {
        fullName: 'Irregular Student',
        studentId: '2024-00077-MN-0',
        program: 'bs hospitality management',
        yearLevel: 2,
      } as never,
      institutionAdmin,
    )
    expect(prisma.user.create.mock.calls[0][0].data).toEqual(
      expect.objectContaining({ program: 'BSHM', department: 'BSHM' }),
    )
  })
})

describe('UsersService student program changes', () => {
  const original = process.env.COURSE_SCOPE_MODE
  afterEach(() => {
    if (original === undefined) delete process.env.COURSE_SCOPE_MODE
    else process.env.COURSE_SCOPE_MODE = original
  })

  const updatedData = async (target: unknown, mode: string) => {
    process.env.COURSE_SCOPE_MODE = mode
    const prisma = buildPrisma(target)
    await new UsersService(prisma as never).updateUser('s-1', { program: 'BSHM' }, institutionAdmin)
    return prisma.user.update.mock.calls[0][0].data
  }

  it('moves the hidden department with the program in course mode', async () => {
    const data = await updatedData({ ...bsitStudent, department: 'CCIS' }, 'course')
    expect(data).toEqual(expect.objectContaining({ program: 'BSHM', department: 'BSHM' }))
  })

  it('moves it in legacy mode only when it was a copy of the old program', async () => {
    expect(await updatedData(bsitStudent, 'legacy')).toEqual(
      expect.objectContaining({ program: 'BSHM', department: 'BSHM' }),
    )
    const kept = await updatedData({ ...bsitStudent, department: 'CCIS' }, 'legacy')
    expect(kept.program).toBe('BSHM')
    expect(kept.department).toBeUndefined()
  })
})
