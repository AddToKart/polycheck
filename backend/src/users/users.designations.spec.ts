import { BadRequestException, ForbiddenException } from '@nestjs/common'
import { UsersService } from './users.service'
import type { RequestUser } from '../auth/authenticated-principal'

const institutionAdmin: RequestUser = { id: 'admin-1', role: 'super_admin', scope: 'institution' }
const plainTeacher: RequestUser = { id: 'teacher-1', role: 'teacher', department: 'CCIS' }

const teacherTarget = {
  id: 't-9',
  role: 'teacher',
  department: 'CCIS',
  isItCoordinator: false,
  isDepartmentHead: false,
}

function buildPrisma(target: unknown = teacherTarget) {
  return {
    user: {
      findUnique: jest.fn().mockResolvedValue(target),
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn().mockResolvedValue({ id: 'created-1', role: 'student', department: 'CCIS' }),
      update: jest.fn().mockResolvedValue({ id: 't-9', role: 'teacher', department: 'CCIS' }),
    },
    auditLog: { create: jest.fn().mockResolvedValue({ id: 'audit-1' }) },
  }
}

describe('UsersService administrative designations', () => {
  it('lets a super admin assign a designation and records the diff', async () => {
    const prisma = buildPrisma()
    const service = new UsersService(prisma as never)

    await service.updateUser('t-9', { isItCoordinator: true }, institutionAdmin)

    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ isItCoordinator: true }) }),
    )
    const designationAudit = prisma.auditLog.create.mock.calls.find(
      (call) => call[0].data.action === 'admin.user.designations_changed',
    )
    expect(designationAudit?.[0].data.metadata).toEqual(
      expect.objectContaining({
        targetRole: 'teacher',
        changes: [{ field: 'isItCoordinator', from: false, to: true }],
      }),
    )
  })

  it('rejects designations on student accounts', async () => {
    const prisma = buildPrisma({ id: 's-1', role: 'student', department: 'CCIS' })
    const service = new UsersService(prisma as never)

    await expect(service.updateUser('s-1', { isDepartmentHead: true }, institutionAdmin)).rejects.toBeInstanceOf(
      BadRequestException,
    )
  })

  it('requires a department before assigning the course head designation', async () => {
    const prisma = buildPrisma({ ...teacherTarget, department: null })
    const service = new UsersService(prisma as never)

    await expect(service.updateUser('t-9', { isDepartmentHead: true }, institutionAdmin)).rejects.toBeInstanceOf(
      BadRequestException,
    )
  })

  it('rejects plain teachers from any account administration', async () => {
    const prisma = buildPrisma()
    const service = new UsersService(prisma as never)

    await expect(service.updateUser('t-9', { fullName: 'Nope' }, plainTeacher)).rejects.toBeInstanceOf(
      ForbiddenException,
    )
  })
})
