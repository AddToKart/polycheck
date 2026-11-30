import type { RequestUser } from '../../auth/authenticated-principal'
import { adminScope } from '../admin-scope'

/**
 * Helpers for the course head and IT coordinator designations, and the scope of account
 * administration. Only administrators manage accounts; there is no registrar role.
 *
 * Deliberately separate from `admin-scope.ts`: super-admin scope semantics are load-bearing for
 * twelve modules and must not shift.
 */

/**
 * The department an academic-oversight head may inspect, or null.
 * Mirrors the shared `oversightDepartment` helper; kept backend-local so
 * attendance unit specs that mock `@polycheck/shared` keep their whitelist.
 */
export function academicOversightDepartment(user: RequestUser | null | undefined): string | null {
  if (!user || user.role !== 'teacher' || user.isDepartmentHead !== true) return null
  const department = user.department?.trim()
  return department ? department : null
}

export type AccountAdminScope = { kind: 'unrestricted' } | { kind: 'department'; department: string } | { kind: 'none' }

/** Scope for account-administration surfaces: `adminScope` for super admins, `none` for everyone else. */
export function accountAdminScope(user: RequestUser): AccountAdminScope {
  if (user.role !== 'super_admin') return { kind: 'none' }
  const scope = adminScope(user)
  if (scope.kind === 'unrestricted') return { kind: 'unrestricted' }
  if (scope.kind === 'department') return { kind: 'department', department: scope.department }
  return { kind: 'none' }
}

/** True when the update DTO carries any administrative-designation field. */
export function isDesignationWriteRequest(dto: {
  isItCoordinator?: boolean
  isDepartmentHead?: boolean
  managedCourses?: string[]
  managesAllCourses?: boolean
}): boolean {
  return (
    dto.isItCoordinator !== undefined ||
    dto.isDepartmentHead !== undefined ||
    dto.managedCourses !== undefined ||
    dto.managesAllCourses !== undefined
  )
}

export type FacultyDesignationField = 'isItCoordinator' | 'isDepartmentHead'

/** Per-field before/after diff for the `admin.user.designations_changed` audit row. */
export function designationChanges(
  before: { isItCoordinator: boolean; isDepartmentHead: boolean },
  after: { isItCoordinator?: boolean; isDepartmentHead?: boolean },
): Array<{ field: FacultyDesignationField; from: boolean; to: boolean }> {
  const fields: FacultyDesignationField[] = ['isItCoordinator', 'isDepartmentHead']
  return fields.flatMap((field) => {
    const next = after[field]
    if (next === undefined || next === before[field]) return []
    return [{ field, from: before[field], to: next }]
  })
}
