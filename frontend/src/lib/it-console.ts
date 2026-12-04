/**
 * Wording and small rules for the IT console. The app has the same text in
 * `polycheck_mobile/lib/src/features/admin/domain/it_console_copy.dart`.
 */
import { useEffect, useState } from 'react'
import type { ItAccountAction, ItAccountRow, ItActivityKind, ItSessionDeviceKind } from '@polycheck/shared'

export const IT_ROLE_LABELS: Record<string, string> = {
  student: 'Student',
  teacher: 'Professor',
  super_admin: 'Administrator',
}

export const IT_DEVICE_LABELS: Record<ItSessionDeviceKind, string> = {
  mobile: 'Phone app',
  web: 'Web browser',
  unknown: 'Unknown device',
}

export const IT_ACTION_COPY: Record<ItAccountAction, { title: string; verb: string; explain: string; when: string }> = {
  disable: {
    title: 'Disable account',
    verb: 'Disable',
    explain: 'The person is signed out on every device and cannot sign in until the account is turned back on.',
    when: 'Use it for a stolen phone or laptop, a shared password, or sign-ins the person does not recognise.',
  },
  enable: {
    title: 'Turn account back on',
    verb: 'Turn on',
    explain: 'The person can sign in again with their current password.',
    when: 'Use it once the problem that got the account disabled is sorted out.',
  },
  sign_out: {
    title: 'Sign out everywhere',
    verb: 'Sign out',
    explain: 'Every phone and browser signed in to this account is signed out. The password stays the same.',
    when: 'Use it when the person left themselves signed in on a shared or lost device.',
  },
  reset_password: {
    title: 'Issue a temporary password',
    verb: 'Issue password',
    explain:
      'A new temporary password is shown to you once. The person is signed out everywhere and must choose a new password when they sign in.',
    when: 'Use it when the person forgot their password and cannot reset it by email. Hand it over in person.',
  },
}

export const IT_ACTIVITY_COPY: Record<ItActivityKind, string> = {
  disabled: 'Disabled the account of',
  enabled: 'Turned back on the account of',
  signed_out: 'Signed out everywhere',
  password_reset: 'Issued a temporary password to',
  session_ended: 'Ended one sign-in session of',
}

export interface AccountBadge {
  label: string
  /** `alert`: red, `warn`: gold, `good`: green, `plain`: grey. */
  tone: 'alert' | 'warn' | 'good' | 'plain'
}

/** The short labels beside an account's name, most urgent first. */
export function accountBadges(account: ItAccountRow, now: number): AccountBadge[] {
  const badges: AccountBadge[] = []
  if (!account.isActive) badges.push({ label: 'Disabled', tone: 'alert' })
  if (account.activationPending) badges.push({ label: 'Invited, not activated', tone: 'warn' })
  if (account.mustChangePassword) badges.push({ label: 'Must change password', tone: 'warn' })
  if (account.deviceCooldownUntil && Date.parse(account.deviceCooldownUntil) > now) {
    badges.push({ label: 'Phone change waiting', tone: 'warn' })
  }
  if (account.isItCoordinator) badges.push({ label: 'IT coordinator', tone: 'plain' })
  if (account.role !== 'student') {
    badges.push(account.mfaEnabled ? { label: 'Two-step on', tone: 'good' } : { label: 'No two-step', tone: 'warn' })
  }
  return badges
}

/** "Signed in on 1 phone and 2 browsers", or "Not signed in". */
export function devicesSentence(account: Pick<ItAccountRow, 'activeSessions' | 'devices'>): string {
  if (account.activeSessions === 0) return 'Not signed in anywhere'
  const devices = account.devices
  if (!devices) return `Signed in on ${account.activeSessions} device${account.activeSessions === 1 ? '' : 's'}`
  const parts = [
    devices.mobile ? `${devices.mobile} phone${devices.mobile === 1 ? '' : 's'}` : '',
    devices.web ? `${devices.web} browser${devices.web === 1 ? '' : 's'}` : '',
    devices.unknown ? `${devices.unknown} other device${devices.unknown === 1 ? '' : 's'}` : '',
  ].filter(Boolean)
  return `Signed in on ${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]}`
}

/** "just now", "5 min ago", "3 h ago", "2 days ago"; "in 4 days" for the future. */
export function timeAgo(iso: string | null | undefined, now: number): string {
  if (!iso) return 'never'
  const diff = now - Date.parse(iso)
  if (Number.isNaN(diff)) return 'unknown'
  const future = diff < 0
  const minutes = Math.round(Math.abs(diff) / 60_000)
  const say = (amount: number, unit: string) => {
    const words = `${amount} ${unit}${amount === 1 || unit === 'min' || unit === 'h' ? '' : 's'}`
    return future ? `in ${words}` : `${words} ago`
  }
  if (minutes < 1) return future ? 'in a moment' : 'just now'
  if (minutes < 60) return say(minutes, 'min')
  const hours = Math.round(minutes / 60)
  if (hours < 24) return say(hours, 'h')
  const days = Math.round(hours / 24)
  if (days < 60) return say(days, 'day')
  return say(Math.round(days / 30), 'month')
}

/** The current time, refreshed every minute, so "5 min ago" stays true while the page is open. */
export function useMinuteClock(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])
  return now
}
