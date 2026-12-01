import type { User } from '@polycheck/shared'
import { api } from '@/lib/api-client'

export const isStaff = (user: User) => user.role === 'teacher' || user.role === 'super_admin'
export const isTeacher = (user: User) => user.role === 'teacher'
export const isSuperAdmin = (user: User) => user.role === 'super_admin'
export const isStudent = (user: User) => user.role === 'student'

/**
 * A page's first value for its user: the signed-in account, when this page is meant for it. The
 * session guard has already confirmed it, so the first frame can be the page instead of nothing.
 * The page's own check still runs and still redirects anyone else.
 */
export function signedInAs<T extends User = User>(allowed: (user: User) => boolean): () => T | null {
  return () => {
    const user = api.getCurrentUser?.() ?? null
    return user && allowed(user) ? (user as T) : null
  }
}
