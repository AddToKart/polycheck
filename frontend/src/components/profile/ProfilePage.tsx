'use client'

import { useEffect, useState } from 'react'
import { MeetingAccountsPanel } from './MeetingAccountsPanel'
import { useMeetingConnectResult } from '@/lib/meeting-connect-result'
import { Compass, Flag, Mail, ShieldCheck, Smartphone, Video } from 'lucide-react'
import type { User } from '@polycheck/shared'
import { Sidebar } from '@/components/layout/sidebar'
import { PageHeader } from '@/components/list/ListParts'
import { Button } from '@/components/ui/button'
import { ChangePasswordForm } from './ChangePasswordForm'
import { ContactSettingsForm, DevicePanel } from './ProfileSecurity'
import { TwoStepPanel } from './TwoStepPanel'
import { ReportIssueDialog } from '@/components/reports/ReportIssueDialog'
import { MyReportsPanel } from '@/components/reports/MyReportsPanel'
import { useStickySide } from '@/lib/hooks/use-sticky-side'
import { useAppTour } from '@/components/onboarding/AppTourProvider'

type ProfileTab = 'security' | 'contacts' | 'device' | 'reports' | 'meetings'

const roleLabel = (role: User['role']) =>
  role === 'super_admin' ? 'Super Admin' : role === 'teacher' ? 'Professor' : 'Student'

export function ProfilePage({
  user,
  onUpdated,
  onLogout,
}: {
  user: User
  onUpdated: (user: User) => void
  onLogout: () => void
}) {
  // `?tab=meetings` is where Google and Microsoft send a professor back after connecting.
  const [tab, setTab] = useState<ProfileTab>('security')
  useMeetingConnectResult()
  useEffect(() => {
    if (user.role === 'teacher' && new URLSearchParams(window.location.search).get('tab') === 'meetings') setTab('meetings')
  }, [user.role])
  const [reportOpen, setReportOpen] = useState(false)
  const [reloadSignal, setReloadSignal] = useState(0)
  const stickyIdentity = useStickySide<HTMLElement>()
  const appTour = useAppTour()
  const isStudent = user.role === 'student'
  const canReport = user.role === 'student' || user.role === 'teacher'

  const tabs: { id: ProfileTab; label: string; icon: typeof ShieldCheck }[] = [
    { id: 'security', label: 'Password & security', icon: ShieldCheck },
    { id: 'contacts', label: 'Contact information', icon: Mail },
    ...(isStudent ? [{ id: 'device' as const, label: 'Device & anti-cheat', icon: Smartphone }] : []),
    ...(canReport ? [{ id: 'reports' as const, label: 'My reports', icon: Flag }] : []),
    ...(user.role === 'teacher' ? [{ id: 'meetings' as const, label: 'Meeting accounts', icon: Video }] : []),
  ]

  const initials = user.fullName
    .replace(/^(prof|dr|engr|mr|ms|mrs)\.?\s+/i, '')
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase())
    .slice(0, 2)
    .join('')
  const affiliation = isStudent ? user.program : null
  const facts: Array<{ label: string; value: string | number }> = [
    ...(isStudent
      ? [
          { label: 'Student number', value: user.studentId ?? '—' },
          { label: 'Program', value: user.program ?? '—' },
          { label: 'Year level', value: user.yearLevel ?? '—' },
        ]
      : [
          ...(user.studentId ? [{ label: 'ID number', value: user.studentId }] : []),
        ]),
    { label: 'Institutional email', value: user.email ?? '—' },
  ]
  const current = tabs.find((item) => item.id === tab)

  return (
    <div className="flex min-h-screen flex-col bg-zinc-50 md:flex-row dark:bg-brand-black">
      <Sidebar user={user} onLogout={onLogout} />
      <main className="min-w-0 flex-1">
        <div className="page-shell">
          <PageHeader
            title="My Profile"
            description="Your institutional identity, password, contact details and device security."
            actions={
              canReport ? (
                <Button type="button" variant="outline" onClick={() => setReportOpen(true)}>
                  <Flag aria-hidden="true" />
                  Report an issue
                </Button>
              ) : undefined
            }
          />

          <div className="grid items-start gap-5 lg:grid-cols-[22rem_minmax(0,1fr)]">
            {/* The identity card: deep maroon, a fine gold frame, square corners. */}
            <section ref={stickyIdentity} aria-label="Your identity" className="bg-maroon-dark p-2 text-white shadow-sm lg:sticky">
              <div className="border border-golden/50 px-5 py-6">
                <div className="flex flex-col items-center text-center">
                  <span
                    aria-hidden="true"
                    className="flex h-24 w-24 items-center justify-center border-2 border-golden bg-maroon font-heading text-4xl font-bold text-golden outline outline-1 outline-offset-4 outline-golden/40"
                  >
                    {initials}
                  </span>
                  <h2 className="mt-5 break-words font-heading text-2xl font-bold">{user.fullName}</h2>
                  <span aria-hidden="true" className="mt-3 h-px w-16 bg-golden" />
                  <p className="mt-3 text-sm font-semibold text-golden">{roleLabel(user.role)}</p>
                  {affiliation ? <p className="text-sm text-white/75">{affiliation}</p> : null}
                </div>
                <dl className="mt-6 border-t border-golden/30">
                  {facts.map((fact) => (
                    <div key={fact.label} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 border-b border-white/10 py-2.5">
                      <dt className="text-xs text-white/60">{fact.label}</dt>
                      <dd className="min-w-0 break-all text-sm font-semibold">{fact.value}</dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-4 text-xs leading-relaxed text-white/60">
                  These details are read-only. Ask an administrator to correct them.
                </p>
              </div>
            </section>

            <div className="min-w-0">
              <div
                className="flex overflow-x-auto border border-b-0 border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
                role="tablist"
                aria-label="Profile sections"
              >
                {tabs.map((item) => {
                  const Icon = item.icon
                  const selected = tab === item.id
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => setTab(item.id)}
                      className={`inline-flex min-h-12 flex-1 shrink-0 items-center justify-center gap-2 whitespace-nowrap border-b-[3px] px-4 text-sm font-semibold transition-colors ${
                        selected
                          ? 'border-golden bg-maroon-dark text-golden'
                          : 'border-transparent text-zinc-600 hover:bg-zinc-50 hover:text-maroon dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-golden'
                      }`}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                      {item.label}
                    </button>
                  )
                })}
              </div>

              <div className="border border-zinc-200 bg-white p-5 sm:p-6 dark:border-zinc-800 dark:bg-zinc-900">
                <h2 className="mb-1 flex items-center gap-2.5 font-heading text-lg font-bold">
                  <span aria-hidden="true" className="h-4 w-[3px] bg-golden" />
                  {current?.label}
                </h2>
                <div className="mt-4 max-w-3xl">
                  {tab === 'security' ? (
                    <div className="flex flex-col gap-5">
                      <ChangePasswordForm user={user} onUpdated={onUpdated} />
                      {!isStudent ? <TwoStepPanel user={user} onUpdated={onUpdated} /> : null}
                      {canReport || user.role === 'super_admin' ? (
                        <section className="border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-700 dark:bg-zinc-900">
                          <h3 className="font-heading text-base font-bold text-foreground">Guided app tour</h3>
                          <p className="mt-1 text-sm leading-6 text-zinc-600 dark:text-zinc-300">
                            Review the tools available to your account and where each attendance task belongs.
                          </p>
                          <Button type="button" variant="outline" className="mt-3" onClick={() => appTour?.replay()}>
                            <Compass aria-hidden="true" />
                            Replay guided tour
                          </Button>
                        </section>
                      ) : null}
                    </div>
                  ) : null}
                  {tab === 'contacts' ? <ContactSettingsForm user={user} onUpdated={onUpdated} /> : null}
                  {tab === 'device' && isStudent ? (
                    <DevicePanel user={user} onUpdated={onUpdated} onLoggedOut={onLogout} />
                  ) : null}
                  {tab === 'reports' && canReport ? <MyReportsPanel reloadSignal={reloadSignal} /> : null}
                  {tab === 'meetings' && user.role === 'teacher' ? <MeetingAccountsPanel /> : null}
                </div>
              </div>
            </div>
          </div>

          {canReport ? (
            <ReportIssueDialog
              open={reportOpen}
              onOpenChange={(open) => {
                setReportOpen(open)
                if (!open) setReloadSignal((value) => value + 1)
              }}
            />
          ) : null}
        </div>
      </main>
    </div>
  )
}
