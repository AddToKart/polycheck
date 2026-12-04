import type { UserRole } from '../prisma/client'

export interface RequestUser {
  id: string
  role: UserRole
  email?: string | null
  studentId?: string | null
  department?: string | null
  scope?: string | null
  authSessionId?: string
  mustChangePassword?: boolean
  /** Two-step sign-in is on (staff). */
  mfaEnabled?: boolean
  privacyConsentVersion?: string | null
  privacyConsentedAt?: Date | null
  /** Concurrent administrative designations (dual-hat model). */
  isItCoordinator?: boolean
  isDepartmentHead?: boolean
  /** Course scope of course heads (see common/course-scope.ts). */
  managedCourses?: string[]
  managesAllCourses?: boolean
}
