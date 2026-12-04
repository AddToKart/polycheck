'use client'

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { History, KeyRound, LogOut, Power, ShieldCheck, Unplug, X } from 'lucide-react'
import { formatDateTime, type ItAccountAction, type ItAccountDetail, type ItSessionRow } from '@polycheck/shared'
import { api } from '@/lib/api-client'
import { Button } from '@/components/ui/button'
import { Monogram } from '@/components/visual/visual'
import { IT_ROLE_LABELS, accountBadges, devicesSentence, timeAgo } from '@/lib/it-console'
import { BadgeList, SessionDeviceIcon } from './ItConsoleParts'

interface ItAccountDrawerProps {
  accountId: string | null
  now: number
  /** Bumped by the page after a change, so the panel reads the account again. */
  version: number
  onOpenChange: (open: boolean) => void
  onAction: (detail: ItAccountDetail, action: ItAccountAction) => void
  onEndSession: (session: ItSessionRow) => void
}

/**
 * Everything IT needs about one person on one screen: the account, every device signed in right now, and what
 * happened to the account lately. Changes still go through the reason dialog.
 */
export function ItAccountDrawer({ accountId, now, version, onOpenChange, onAction, onEndSession }: ItAccountDrawerProps) {
  const [detail, setDetail] = useState<ItAccountDetail | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(async (id: string) => {
    setError('')
    try {
      setDetail(await api.getItAccount(id))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'This account could not load.')
    }
  }, [])

  useEffect(() => {
    if (!accountId) {
      setDetail(null)
      return
    }
    void load(accountId)
  }, [accountId, version, load])

  const account = detail?.account.id === accountId ? detail.account : null
  return (
    <DialogPrimitive.Root open={accountId !== null} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/40 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          data-testid="it-account-drawer"
          className="fixed inset-y-0 right-0 z-50 flex h-[100dvh] w-full flex-col border-l border-zinc-200 bg-white shadow-2xl outline-none sm:max-w-xl data-[state=open]:animate-in data-[state=open]:slide-in-from-right dark:border-zinc-800 dark:bg-zinc-950 motion-reduce:animate-none"
        >
          <header className="relative flex items-start justify-between gap-3 overflow-hidden border-b-2 border-golden bg-maroon-dark px-5 py-4 text-white">
            <div className="flex min-w-0 items-center gap-3">
              {account ? <Monogram name={account.fullName} size="lg" /> : <span className="skeleton block h-14 w-14" />}
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-widest text-golden">
                  {account ? `${IT_ROLE_LABELS[account.role] ?? account.role} account` : 'Account'}
                </p>
                <DialogPrimitive.Title className="mt-0.5 break-words font-heading text-xl font-bold">
                  {account?.fullName ?? 'Loading…'}
                </DialogPrimitive.Title>
                <DialogPrimitive.Description className="text-sm text-white/75">
                  {account ? devicesSentence(account) : 'Reading the account'}
                  {account?.lastActiveAt ? ` · last used ${timeAgo(account.lastActiveAt, now)}` : ''}
                </DialogPrimitive.Description>
              </div>
            </div>
            <DialogPrimitive.Close
              aria-label="Close account details"
              className="flex h-10 w-10 shrink-0 items-center justify-center text-white/80 hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-golden"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </DialogPrimitive.Close>
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
            {error ? (
              <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-2 border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
                {error}
                {accountId ? (
                  <Button size="sm" variant="outline" onClick={() => void load(accountId)}>
                    Try again
                  </Button>
                ) : null}
              </div>
            ) : null}
            {!account && !error ? <DrawerSkeleton /> : null}
            {account && detail ? (
              <>
                <BadgeList badges={accountBadges(account, now)} className="mb-4" />
                {account.protected ? (
                  <p className="mb-4 flex items-start gap-2 border-l-[3px] border-maroon bg-maroon/[0.06] px-3 py-2 text-sm text-zinc-700 dark:border-golden dark:bg-golden/10 dark:text-zinc-300">
                    <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-maroon dark:text-golden" aria-hidden="true" />
                    Administrator and IT coordinator accounts are changed by a super admin. You can still read them here.
                  </p>
                ) : null}

                <DrawerSection title="Account" facts>
                  <Fact label="Status" value={account.isActive ? 'Active: can sign in' : 'Disabled: cannot sign in'} />
                  <Fact label="Role" value={`${IT_ROLE_LABELS[account.role] ?? account.role}${account.isItCoordinator ? ' · IT coordinator' : ''}`} />
                  {account.studentId ? <Fact label="Student number" value={account.studentId} mono /> : null}
                  {account.email ? <Fact label="School email" value={account.email} /> : null}
                  {account.program ? <Fact label="Program" value={account.program} /> : null}
                  {account.createdAt ? <Fact label="Account made" value={formatDateTime(account.createdAt)} /> : null}
                  <Fact label="Account ID" value={account.id} mono />
                </DrawerSection>

                <DrawerSection title="Sign-in security" facts>
                  <Fact
                    label="Password"
                    value={
                      account.activationPending
                        ? 'Not set yet: invited by email and has not activated'
                        : account.mustChangePassword
                          ? 'Temporary: must choose a new one at next sign-in'
                          : 'Set by the person'
                    }
                  />
                  {account.role !== 'student' ? (
                    <Fact label="Two-step sign-in" value={account.mfaEnabled ? 'On' : 'Off: only a password protects this account'} />
                  ) : (
                    <>
                      <Fact label="Phone" value={account.deviceBound ? 'Tied to one phone' : 'Not tied to a phone yet'} />
                      {account.deviceCooldownUntil ? (
                        <Fact
                          label="Phone change"
                          value={`Another phone may sign in ${timeAgo(account.deviceCooldownUntil, now)} (${formatDateTime(account.deviceCooldownUntil)})`}
                        />
                      ) : null}
                    </>
                  )}
                </DrawerSection>

                <DrawerSection title={`Signed in now (${detail.sessions.length})`}>
                  {detail.sessions.length === 0 ? (
                    <p className="px-3 py-3 text-sm text-zinc-500">Not signed in on any device.</p>
                  ) : (
                    <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
                      {detail.sessions.map((session) => (
                        <li key={session.id} className="flex items-start gap-3 px-3 py-2.5" data-testid="it-drawer-session">
                          <SessionDeviceIcon kind={session.deviceKind} />
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-foreground">
                              {session.deviceLabel ?? session.deviceKind}
                              {session.current ? <span className="ml-2 bg-golden px-1.5 text-xs font-bold text-maroon-dark">You</span> : null}
                            </p>
                            <p className="text-xs text-zinc-500">
                              Signed in {timeAgo(session.createdAt, now)} · used {timeAgo(session.lastActiveAt, now)}
                              {session.ipAddress ? ` · ${session.ipAddress}` : ''}
                            </p>
                          </div>
                          {!session.current && !session.protected ? (
                            <Button size="sm" variant="outline" onClick={() => onEndSession(session)}>
                              <Unplug aria-hidden="true" /> End
                            </Button>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </DrawerSection>

                <DrawerSection title="Recent history" icon={<History className="h-3.5 w-3.5" aria-hidden="true" />}>
                  {detail.history.length === 0 ? (
                    <p className="px-3 py-3 text-sm text-zinc-500">Nothing recorded for this account yet.</p>
                  ) : (
                    <ol className="divide-y divide-zinc-100 dark:divide-zinc-800">
                      {detail.history.map((entry) => (
                        <li key={entry.id} className="px-3 py-2.5">
                          <p className="text-sm font-semibold text-foreground">{entry.label}</p>
                          <p className="text-xs text-zinc-500">
                            {entry.bySelf ? 'By the person' : `By ${entry.actorName ?? 'someone no longer listed'}`} ·{' '}
                            {formatDateTime(entry.at)}
                          </p>
                          {entry.reason ? <p className="mt-0.5 text-xs italic text-zinc-600 dark:text-zinc-400">“{entry.reason}”</p> : null}
                        </li>
                      ))}
                    </ol>
                  )}
                </DrawerSection>
              </>
            ) : null}
          </div>

          {account && detail && !account.protected ? (
            <footer className="flex flex-wrap gap-2 border-t border-zinc-200 px-5 py-3 dark:border-zinc-800">
              <Button variant="outline" onClick={() => onAction(detail, 'reset_password')}>
                <KeyRound aria-hidden="true" /> Temporary password
              </Button>
              <Button variant="outline" onClick={() => onAction(detail, 'sign_out')} disabled={account.activeSessions === 0}>
                <LogOut aria-hidden="true" /> Sign out everywhere
              </Button>
              {account.isActive ? (
                <Button variant="destructive" onClick={() => onAction(detail, 'disable')}>
                  <Power aria-hidden="true" /> Disable
                </Button>
              ) : (
                <Button onClick={() => onAction(detail, 'enable')}>
                  <Power aria-hidden="true" /> Turn back on
                </Button>
              )}
            </footer>
          ) : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

function DrawerSection({ title, icon, facts, children }: { title: string; icon?: ReactNode; facts?: boolean; children: ReactNode }) {
  const Box = facts ? 'dl' : 'div'
  return (
    <section className="mb-4">
      <h3 className="mb-1.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-widest text-maroon dark:text-golden">
        {icon}
        {title}
      </h3>
      <Box className="border border-zinc-200 dark:border-zinc-800">{children}</Box>
    </section>
  )
}

function Fact({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="grid grid-cols-[8.5rem_minmax(0,1fr)] gap-3 border-b border-zinc-100 px-3 py-2 last:border-b-0 dark:border-zinc-800">
      <dt className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">{label}</dt>
      <dd className={`break-words text-sm text-foreground ${mono ? 'break-all font-mono text-[13px]' : ''}`}>{value}</dd>
    </div>
  )
}

function DrawerSkeleton() {
  return (
    <div className="space-y-4" aria-hidden="true">
      {[5, 3, 2].map((rows, index) => (
        <div key={index} className="space-y-2 border border-zinc-200 p-3 dark:border-zinc-800">
          {Array.from({ length: rows }, (_, row) => (
            <span key={row} className="skeleton block h-3.5" style={{ width: `${70 - row * 9}%` }} />
          ))}
        </div>
      ))}
    </div>
  )
}
