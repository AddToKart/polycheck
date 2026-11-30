import type { Prisma } from '../prisma/client'

/**
 * The subjects a professor can see and open a section under: those shared with everyone, the ones they
 * added (even while waiting for approval), and any they already teach.
 */
export function subjectsUsableBy(teacherId: string): Prisma.SubjectWhereInput {
  return {
    OR: [{ approvedAt: { not: null } }, { createdById: teacherId }, { sections: { some: { teacherId } } }],
  }
}
