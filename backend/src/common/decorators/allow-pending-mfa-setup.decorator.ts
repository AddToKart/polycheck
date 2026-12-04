import { SetMetadata } from '@nestjs/common'

export const ALLOW_PENDING_MFA_SETUP_KEY = 'allowPendingMfaSetup'

/**
 * Marks the narrow set of routes an account that must set up two-step sign-in may still reach: profile,
 * logout, password change, and the two-step setup endpoints themselves.
 */
export const AllowPendingMfaSetup = () => SetMetadata(ALLOW_PENDING_MFA_SETUP_KEY, true)
