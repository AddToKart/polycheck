import { ForbiddenException } from '@nestjs/common'
import { SCHEDULES_MANAGED_BY_ADMIN, SCHEDULES_MANAGED_MESSAGE } from '@polycheck/shared'
import type { PrismaService } from '../prisma/prisma.service'

/** On: the office uploads class schedules and professors see them read-only. Off by default. */
export const ADMIN_MANAGED_SCHEDULES_SETTING = 'admin_managed_schedules'

export async function schedulesManagedByAdmin(prisma: PrismaService): Promise<boolean> {
  const row = await prisma.institutionSetting.findUnique({
    where: { key: ADMIN_MANAGED_SCHEDULES_SETTING },
    select: { value: true },
  })
  return row?.value === 'true'
}

/**
 * Refuses a professor's change to the class schedule while the office manages it. The server
 * must refuse: installed apps still show the buttons.
 */
export async function assertProfessorsEditSchedules(prisma: PrismaService, role: string): Promise<void> {
  if (role === 'teacher' && (await schedulesManagedByAdmin(prisma))) {
    throw new ForbiddenException({ code: SCHEDULES_MANAGED_BY_ADMIN, message: SCHEDULES_MANAGED_MESSAGE })
  }
}
