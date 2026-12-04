import { ForbiddenException } from '@nestjs/common'
import {
  REQUEST_WINDOW_SETTING,
  formatCampusDate,
  formatDisplayDate,
  isPastRequestWindow,
  requestWindowDays,
} from '@polycheck/shared'
import type { PrismaService } from '../prisma/prisma.service'

/**
 * Disputes and excuse requests are filed within `request_window_days` of the class (super admin setting, default
 * 14, 0 = no limit). Without it a class from months ago could be reopened at any time, after its marks were
 * recorded.
 */
export async function assertWithinRequestWindow(
  prisma: Pick<PrismaService, 'institutionSetting'>,
  classDate: string,
  what: 'dispute' | 'excuse',
) {
  const row = await prisma.institutionSetting
    .findUnique({ where: { key: REQUEST_WINDOW_SETTING }, select: { value: true } })
    .catch(() => null)
  const days = requestWindowDays(row?.value)
  if (!isPastRequestWindow(classDate, days, formatCampusDate())) return
  throw new ForbiddenException({
    code: 'request_window_closed',
    message: `The class on ${formatDisplayDate(classDate)} is more than ${days} days ago. ${
      what === 'dispute' ? 'Disputes' : 'Excuse requests'
    } can be filed up to ${days} days after a class; talk to your professor.`,
  })
}
