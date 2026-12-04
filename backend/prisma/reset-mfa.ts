import 'dotenv/config'
import { createPrismaAdapter, PrismaClient } from '../src/prisma/client'

/**
 * Last-resort recovery when an administrator lost both the phone with the authenticator app and the backup
 * codes, and no other administrator can reset it from the Users page. Run on the server:
 *
 *   node dist-seed/prisma/reset-mfa.js admin@example.edu.ph
 *
 * It turns two-step sign-in off for that one account and signs it out everywhere. If the role requires two-step
 * sign-in, the owner sets it up again right after signing in. Whoever can run this already controls the server,
 * so it adds no new way in; it is audited like the reset from the Users page.
 */
export type ResetMfaResult = { reset: true; userId: string } | { reset: false; reason: 'not_found' | 'not_enabled' }

export async function resetMfa(prisma: PrismaClient, rawEmail: string): Promise<ResetMfaResult> {
  const email = rawEmail.trim().toLowerCase()
  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, role: true, fullName: true, mfaEnabled: true },
  })
  if (!user) return { reset: false, reason: 'not_found' }
  if (!user.mfaEnabled) return { reset: false, reason: 'not_enabled' }
  await prisma.$transaction(async (tx) => {
    await tx.userMfa.deleteMany({ where: { userId: user.id } })
    await tx.user.update({ where: { id: user.id }, data: { mfaEnabled: false, authVersion: { increment: 1 } } })
    await tx.authSession.deleteMany({ where: { userId: user.id } })
    await tx.auditLog.create({
      data: {
        actorId: 'system',
        actorRole: 'system',
        action: 'admin.user.mfa_reset',
        entityType: 'user',
        entityId: user.id,
        metadata: {
          targetUserId: user.id,
          targetName: user.fullName,
          targetRole: user.role,
          reason: 'Reset from the server command line (reset-mfa)',
        },
      },
    })
  })
  return { reset: true, userId: user.id }
}

async function main() {
  const email = process.argv[2] ?? process.env.RESET_MFA_EMAIL ?? ''
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    throw new Error('Usage: node dist-seed/prisma/reset-mfa.js <email>')
  }
  const prisma = new PrismaClient({ adapter: createPrismaAdapter() })
  try {
    const result = await resetMfa(prisma, email)
    if (result.reset) {
      console.log(`Two-step sign-in was turned off for ${email.trim().toLowerCase()} and every session ended.`)
    } else if (result.reason === 'not_found') {
      console.log(`No account uses the email ${email.trim().toLowerCase()}; nothing was changed.`)
    } else {
      console.log(`Two-step sign-in is already off for ${email.trim().toLowerCase()}; nothing was changed.`)
    }
  } finally {
    await prisma.$disconnect()
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  })
}
