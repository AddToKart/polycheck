import { CanActivate, ExecutionContext, ForbiddenException, Injectable, Optional } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { MFA_ERROR_CODES } from '@polycheck/shared'
import { ALLOW_PENDING_MFA_SETUP_KEY } from '../decorators/allow-pending-mfa-setup.decorator'
import { ALLOW_PENDING_PASSWORD_CHANGE_KEY } from '../decorators/allow-pending-password-change.decorator'
import { IS_PUBLIC_KEY } from '../decorators/public.decorator'
import type { AuthenticatedRequest } from '../types/authenticated-request'
import { MfaService } from '../../mfa/mfa.service'

/**
 * Accounts whose role requires two-step sign-in (super admins; professors when the institution says so) can do
 * nothing else until they set it up. Registered right after PasswordChangeGuard, with the same shape: one
 * machine-readable 403 that clients turn into the setup screen.
 *
 * Routes open during a pending password change stay open here too, so a new administrator can change the
 * temporary password first and then set up the app.
 */
@Injectable()
export class MfaSetupGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Optional() private readonly mfa?: MfaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http' || !this.mfa) return true
    const targets = [context.getHandler(), context.getClass()]
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) return true
    if (this.reflector.getAllAndOverride<boolean>(ALLOW_PENDING_MFA_SETUP_KEY, targets)) return true
    if (this.reflector.getAllAndOverride<boolean>(ALLOW_PENDING_PASSWORD_CHANGE_KEY, targets)) return true

    const user = context.switchToHttp().getRequest<AuthenticatedRequest>().user
    if (!user || user.mfaEnabled === true || !this.mfa.availableFor(user.role)) return true
    if (!(await this.mfa.isRequiredFor(user.role))) return true

    throw new ForbiddenException({
      statusCode: 403,
      error: 'Forbidden',
      code: MFA_ERROR_CODES.SETUP_REQUIRED,
      message: 'Set up two-step sign-in before continuing.',
    })
  }
}
