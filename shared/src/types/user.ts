export type UserRole = 'super_admin' | 'teacher' | 'student'

export interface User {
  id: string
  studentId?: string
  fullName: string
  email?: string
  role: UserRole
  program?: string
  yearLevel?: number
  department?: string
  photoUrl?: string
  isActive: boolean
  privacyConsentVersion?: string
  privacyConsentedAt?: string
  /** True for bulk-generated or admin-reset credentials until the user changes it. */
  mustChangePassword?: boolean
  /** Two-step sign-in (authenticator app) is on for this staff account. */
  mfaEnabled?: boolean
  /** The account's role requires two-step sign-in and it is not set up yet: show the setup screen first. */
  mfaSetupRequired?: boolean
  /** Mobile installation id bound to a student account (anti-cheat device binding). */
  boundDeviceId?: string | null
  deviceBoundAt?: string | null
  /** While set and in the future, student logins from other devices are rejected. */
  deviceCooldownUntil?: string | null
  /** Device exempt from the cooldown (the device that logged out or unregistered). */
  cooldownDeviceId?: string | null
  /** Nullable per-teacher override; null means "follow the institution setting". */
  canResetStudentPasswords?: boolean | null
  canEmergencyUnbindDevices?: boolean | null
  /** Effective teacher capabilities (post institution-policy merge), teacher accounts only. */
  delegatedPermissions?: {
    canResetStudentPasswords: boolean
    canEmergencyUnbindDevices: boolean
  }
  /**
   * Concurrent administrative designations (dual-hat model).
   * Teacher accounts only; super admins hold all three suites implicitly.
   */
  isItCoordinator?: boolean
  isDepartmentHead?: boolean
  /**
   * Course scope of a course head designee (catalog codes). Ignored for everyone else;
   * `managesAllCourses` wins. Empty scope is fail-closed.
   */
  managedCourses?: string[]
  managesAllCourses?: boolean
  /** Live course head scoping rule reported by the server (`legacy` = department, `course` = course). */
  courseScopeMode?: 'legacy' | 'course'
  /** True while an emailed activation link has not been used (the account cannot log in yet). */
  activationPending?: boolean
  /** Latest activation email delivery state (plain strings; only present for pending accounts). */
  activationMail?: { status: string; sentAt?: string; errorCode?: string }
  /** Secondary contact channels owned by the user (never the login identity). */
  contactEmail?: string | null
  contactPhone?: string | null
  createdAt: string
  updatedAt: string
}

export interface Teacher extends User {
  role: 'teacher'
  department?: string
}

export interface Student extends User {
  role: 'student'
  studentId: string
  program: string
  yearLevel: number
  enrolledSectionIds: string[]
  /** On a section roster: took this subject in an earlier term. */
  isRetake?: boolean
  /** On a section roster: the student's program is not the section's course. */
  differentProgram?: boolean
}

export interface SuperAdmin extends User {
  role: 'super_admin'
  scope: 'department' | 'institution'
}
