'use client'

import type { ReactNode } from 'react'
import { ChevronRight, HelpCircle, KeyRound, LogOut, Monitor, Power, Smartphone, Unplug, UserCheck, UserX } from 'lucide-react'
import {
  formatDateTime,
  type ItAccountAction,
  type ItAccountRow,
  type ItActivityEntry,
  type ItActivityKind,
  type ItSessionDeviceKind,
  type ItSessionRow,
} from '@polycheck/shared'
import { RowMenu } from '@/components/list/RowMenu'
import { Monogram } from '@/components/visual/visual'
import { IT_ACTIVITY_COPY, IT_ROLE_LABELS, accountBadges, devicesSentence, timeAgo, type AccountBadge } from '@/lib/it-console'
import { cn } from '@/lib/utils'

const BADGE_TONES: Record<AccountBadge['tone'], string> = {
  alert: 'bg-red-700 text-white',
  warn: 'bg-golden/25 text-maroon-dark ring-1 ring-inset ring-golden dark:bg-golden/15 dark:text-golden',
  good: 'bg-emerald-50 text-emerald-800 ring-1 ring-inset ring-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-800',
  plain: 'bg-zinc-100 text-zinc-700 ring-1 ring-inset ring-zinc-300 dark:bg-zinc-800 dark:text-zinc-300 dark:ring-zinc-700',
}

export function BadgeList({ badges, className }: { badges: AccountBadge[]; className?: string }) {
  if (badges.length === 0) return null
  return (
    <ul className={cn('flex flex-wrap gap-1.5', className)} aria-label="Account labels">
      {badges.map((badge) => (
        <li key={badge.label} className={cn('px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wide', BADGE_TONES[badge.tone])}>
          {badge.label}
        </li>
      ))}
    </ul>
  )
}

const DEVICE_ICONS: Record<ItSessionDeviceKind, ReactNode> = {
  mobile: <Smartphone />,
  web: <Monitor />,
  unknown: <HelpCircle />,
}

export function SessionDeviceIcon({ kind, className }: { kind: ItSessionDeviceKind; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex h-10 w-10 shrink-0 items-center justify-center bg-maroon/[0.07] text-maroon dark:bg-golden/10 dark:text-golden [&_svg]:h-[18px] [&_svg]:w-[18px]',
        className,
      )}
    >
      {DEVICE_ICONS[kind]}
    </span>
  )
}

/** One account in the list: who, what state it is in, where it is signed in, and its actions. */
export function AccountRow({
  account,
  now,
  onOpen,
  onAction,
}: {
  account: ItAccountRow
  now: number
  onOpen: () => void
  onAction: (action: ItAccountAction) => void
}) {
  const identity = [IT_ROLE_LABELS[account.role] ?? account.role, account.studentId, account.program, account.email].filter(Boolean).join(' · ')
  return (
    <li data-testid="it-account-row" className={cn('group relative flex items-center gap-3 px-4 py-3 transition-colors hover:bg-maroon/[0.03] dark:hover:bg-golden/[0.04]', !account.isActive && 'bg-red-50/60 dark:bg-red-950/20')}>
      <Monogram name={account.fullName} className={account.isActive ? undefined : 'opacity-60 grayscale'} />
      <button
        type="button"
        onClick={onOpen}
        className="min-w-0 flex-1 text-left after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-maroon/40 dark:focus-visible:after:ring-golden/40"
        aria-label={`Open ${account.fullName}`}
      >
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-semibold text-foreground">{account.fullName}</span>
          <BadgeList badges={accountBadges(account, now)} />
        </span>
        <span className="mt-0.5 block truncate text-sm text-zinc-600 dark:text-zinc-400">{identity}</span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-zinc-500">
          <span className="inline-flex items-center gap-1">
            {account.activeSessions > 0 ? <span className="h-1.5 w-1.5 bg-emerald-500" aria-hidden="true" /> : null}
            {devicesSentence(account)}
          </span>
          {account.lastActiveAt ? <span>Last used {timeAgo(account.lastActiveAt, now)}</span> : null}
        </span>
      </button>
      <div className="relative z-10 flex shrink-0 items-center gap-2">
        {account.protected ? (
          <span className="hidden text-[11px] font-bold uppercase tracking-wider text-zinc-400 sm:inline">Managed by a super admin</span>
        ) : (
          <RowMenu
            label={`Actions for ${account.fullName}`}
            actions={[
              { label: 'Issue temporary password', icon: <KeyRound />, onSelect: () => onAction('reset_password') },
              {
                label: 'Sign out everywhere',
                icon: <LogOut />,
                onSelect: () => onAction('sign_out'),
                disabled: account.activeSessions === 0,
                title: account.activeSessions === 0 ? 'Not signed in anywhere' : undefined,
              },
              account.isActive
                ? { label: 'Disable account', icon: <Power />, onSelect: () => onAction('disable'), destructive: true }
                : { label: 'Turn account back on', icon: <Power />, onSelect: () => onAction('enable') },
            ]}
          />
        )}
        <ChevronRight className="h-4 w-4 text-zinc-400 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
      </div>
    </li>
  )
}

/** One signed-in device: whose it is, what it is, and when it was used. */
export function SessionRow({
  session,
  now,
  onEnd,
  onOpenPerson,
}: {
  session: ItSessionRow
  now: number
  onEnd: () => void
  onOpenPerson: () => void
}) {
  const quiet = now - Date.parse(session.lastActiveAt) > 7 * 86_400_000
  return (
    <li data-testid="it-session-row" className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <SessionDeviceIcon kind={session.deviceKind} />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <button type="button" onClick={onOpenPerson} className="font-semibold text-foreground hover:text-maroon hover:underline dark:hover:text-golden">
              {session.userName}
            </button>
            <span className="text-xs text-zinc-500">{IT_ROLE_LABELS[session.userRole] ?? session.userRole}</span>
            {session.current ? <span className="bg-golden px-1.5 text-[11px] font-bold uppercase text-maroon-dark">This is you</span> : null}
            {quiet ? <span className="bg-zinc-100 px-1.5 text-[11px] font-bold uppercase text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">Unused 7+ days</span> : null}
          </p>
          <p className="text-sm text-zinc-700 dark:text-zinc-300">
            {session.deviceLabel ?? session.deviceKind}
            {session.ipAddress ? <span className="ml-2 font-mono text-xs text-zinc-500">{session.ipAddress}</span> : null}
          </p>
          <dl className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-zinc-500">
            <div className="flex gap-1">
              <dt>Signed in</dt>
              <dd title={formatDateTime(session.createdAt)}>{timeAgo(session.createdAt, now)}</dd>
            </div>
            <div className="flex gap-1">
              <dt>Last used</dt>
              <dd title={formatDateTime(session.lastActiveAt)}>{timeAgo(session.lastActiveAt, now)}</dd>
            </div>
            <div className="flex gap-1">
              <dt>Ends</dt>
              <dd title={formatDateTime(session.expiresAt)}>{timeAgo(session.expiresAt, now)}</dd>
            </div>
          </dl>
        </div>
      </div>
      <div className="shrink-0 sm:pl-2">
        {session.current ? null : session.protected ? (
          <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">Managed by a super admin</span>
        ) : (
          <button
            type="button"
            onClick={onEnd}
            className="inline-flex h-9 items-center gap-1.5 border border-zinc-300 px-3 text-sm font-semibold text-zinc-700 hover:border-red-600 hover:text-red-700 max-sm:h-11 dark:border-zinc-700 dark:text-zinc-300 dark:hover:border-red-500 dark:hover:text-red-400"
          >
            <Unplug className="h-4 w-4" aria-hidden="true" /> End session
          </button>
        )}
      </div>
    </li>
  )
}

const ACTIVITY_ICONS: Record<ItActivityKind, ReactNode> = {
  disabled: <UserX />,
  enabled: <UserCheck />,
  signed_out: <LogOut />,
  password_reset: <KeyRound />,
  session_ended: <Unplug />,
}

/** One change made from the console: who did what to whom, why, and when. */
export function ActivityRow({ entry, now, onOpenPerson }: { entry: ItActivityEntry; now: number; onOpenPerson?: () => void }) {
  return (
    <li data-testid="it-activity-row" className="flex items-start gap-3 px-4 py-3">
      <span
        aria-hidden="true"
        className={cn(
          'flex h-10 w-10 shrink-0 items-center justify-center [&_svg]:h-[18px] [&_svg]:w-[18px]',
          entry.kind === 'disabled' ? 'bg-red-700 text-white' : 'bg-maroon text-golden',
        )}
      >
        {ACTIVITY_ICONS[entry.kind]}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm text-foreground">
          <span className="font-semibold">{entry.actorName ?? 'Someone no longer listed'}</span> {IT_ACTIVITY_COPY[entry.kind]}{' '}
          {onOpenPerson && entry.targetName ? (
            <button type="button" onClick={onOpenPerson} className="font-semibold text-maroon hover:underline dark:text-golden">
              {entry.targetName}
            </button>
          ) : (
            <span className="font-semibold">{entry.targetName ?? 'an account'}</span>
          )}
          {entry.targetRole ? <span className="text-zinc-500"> ({IT_ROLE_LABELS[entry.targetRole] ?? entry.targetRole})</span> : null}
        </p>
        {entry.reason ? <p className="mt-0.5 text-sm italic text-zinc-600 dark:text-zinc-400">“{entry.reason}”</p> : null}
        <p className="mt-0.5 text-xs text-zinc-500">
          <span title={formatDateTime(entry.at)}>{timeAgo(entry.at, now)}</span> · {formatDateTime(entry.at)}
          {entry.sessionsEnded ? ` · ${entry.sessionsEnded} device${entry.sessionsEnded === 1 ? '' : 's'} signed out` : ''}
          {entry.deviceKind ? ` · ${entry.deviceKind === 'mobile' ? 'phone' : entry.deviceKind === 'web' ? 'browser' : 'device'}` : ''}
        </p>
      </div>
    </li>
  )
}
