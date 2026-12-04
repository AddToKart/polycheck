'use client'

import { Fragment, createContext, useContext, useEffect, useLayoutEffect, useState } from 'react'
import { useIsQac } from '@/lib/hooks/use-is-qac'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import {
  canAccessAcademicOversight,
  canAccessItOperations,
  type User,
} from '@polycheck/shared'
import {
  LayoutDashboard,
  BookOpen,
  CalendarCheck,
  ClipboardList,
  Calendar,
  Gavel,
  Users,
  BarChart3,
  ArrowLeft,
  LogOut,
  Menu,
  X,
  Clock,
  Search,
  Settings,
  FileClock,
  Server,
  Sparkles,
  ClipboardCheck,
  Flag,
  Camera,
  DoorOpen,
  TriangleAlert,
  CalendarCog,
  LifeBuoy,
  ShieldAlert,
} from 'lucide-react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import ThemeToggle from '@/components/ThemeToggle'
import { NotificationBell } from './NotificationBell'
import { useNotificationCenter } from '@/lib/hooks/use-notification-center'
import { ReportIssueDialog } from '@/components/reports/ReportIssueDialog'
import { BrandLogo } from '@/components/branding/BrandingProvider'
import { Monogram } from '@/components/visual/visual'

type NavItem = { label: string; href: string; icon: any; group?: string; tourId?: string }

// Navigation for students. Profile lives in the account row at the bottom.
const studentNav: NavItem[] = [
  { label: 'Dashboard', href: '/student/dashboard', icon: LayoutDashboard, tourId: 'nav-student-dashboard' },
  { label: 'My Subjects', href: '/student/dashboard?tab=subjects', icon: BookOpen, tourId: 'nav-student-subjects' },
  { label: 'Schedule', href: '/student/schedule', icon: Calendar, tourId: 'nav-student-schedule' },
  { label: 'Attendance History', href: '/student/dashboard?tab=attendance', icon: Clock, tourId: 'nav-student-attendance' },
  { label: 'Assistant', href: '/student/assistant', icon: Sparkles, tourId: 'nav-student-assistant' },
]

// Shown only to students a professor has made Quality Assurance Coordinator.
const qacNavItem: NavItem = {
  label: 'Class Photos (QAC)',
  href: '/student/qac',
  icon: Camera,
  tourId: 'nav-student-qac',
}

/** The student menu, with the QAC page after Schedule when the student holds that role. */
const withQac = (items: NavItem[]) => {
  const at = items.findIndex((item) => item.href === '/student/schedule') + 1
  return [...items.slice(0, at), qacNavItem, ...items.slice(at)]
}

// Professors: what is happening today first, then the records, then the requests waiting on them.
const teacherNav: NavItem[] = [
  { label: 'Dashboard', href: '/faculty', icon: LayoutDashboard, group: 'Today', tourId: 'nav-faculty-dashboard' },
  { label: 'Schedule', href: '/faculty/schedule', icon: Calendar, group: 'Today', tourId: 'nav-faculty-schedule' },
  { label: 'Classes', href: '/faculty/sessions', icon: CalendarCheck, group: 'My classes', tourId: 'nav-faculty-sessions' },
  { label: 'My Subjects', href: '/faculty/subjects', icon: BookOpen, group: 'My classes', tourId: 'nav-faculty-subjects' },
  { label: 'Attendance Log', href: '/faculty/attendance', icon: ClipboardList, group: 'My classes', tourId: 'nav-faculty-attendance' },
  { label: 'Disputes', href: '/faculty/disputes', icon: Gavel, group: 'Requests', tourId: 'nav-faculty-disputes' },
  { label: 'Excuses', href: '/faculty/excuses', icon: ClipboardCheck, group: 'Requests', tourId: 'nav-faculty-excuses' },
  { label: 'Fake GPS', href: '/faculty/fake-gps', icon: ShieldAlert, group: 'Requests', tourId: 'nav-faculty-fake-gps' },
  { label: 'Search', href: '/faculty/search', icon: Search, group: 'Tools', tourId: 'nav-faculty-search' },
  { label: 'Assistant', href: '/faculty/assistant', icon: Sparkles, group: 'Tools', tourId: 'nav-faculty-assistant' },
]

// Concurrent administrative designations append grouped suites below the
// teaching workspace (dual-hat model). Super admins use the
// unchanged console list above instead.
const itOperationsNav: NavItem[] = [
  { label: 'Server Status', href: '/faculty/server-status', icon: Server, group: 'IT Operations Suite', tourId: 'nav-it-server-status' },
  { label: 'IT Console', href: '/faculty/it-console', icon: LifeBuoy, group: 'IT Operations Suite', tourId: 'nav-it-console' },
  { label: 'Audit Log', href: '/faculty/audit-logs', icon: FileClock, group: 'IT Operations Suite' },
  { label: 'Issue Reports', href: '/faculty/system-reports', icon: Flag, group: 'IT Operations Suite' },
  {
    label: 'Maintenance Controls',
    href: '/faculty/settings?tab=system',
    icon: Settings,
    group: 'IT Operations Suite',
  },
]

const academicOversightNav: NavItem[] = [
  { label: 'Excuses', href: '/faculty/excuses', icon: ClipboardCheck, group: 'Academic Course Oversight', tourId: 'nav-faculty-excuses' },
  { label: 'Course Reports', href: '/faculty/reports', icon: BarChart3, group: 'Academic Course Oversight', tourId: 'nav-faculty-reports' },
  { label: 'At-Risk Students', href: '/faculty/at-risk', icon: ClipboardCheck, group: 'Academic Course Oversight', tourId: 'nav-faculty-at-risk' },
]

function buildTeacherNavigation(user: User): NavItem[] {
  const oversight = canAccessAcademicOversight(user)
  // A department head sees the campus excuse queue under the oversight group,
  // so remove the teaching-workspace duplicate before re-adding it.
  const base = oversight ? teacherNav.filter((item) => item.href !== '/faculty/excuses') : [...teacherNav]
  const items = [...base]
  if (canAccessItOperations(user)) items.push(...itOperationsNav)
  if (oversight) items.push(...academicOversightNav)
  return items
}

// Navigation for super admins, monitoring first: what is happening on campus, then the
// records the office keeps (including the class schedules it uploads), then the system.
// Classroom controls stay with professors; their pages are reached through search or links.
const superAdminNav: NavItem[] = [
  { label: 'Dashboard', href: '/faculty', icon: LayoutDashboard, group: 'Monitoring', tourId: 'nav-admin-dashboard' },
  { label: 'Attendance Reports', href: '/faculty/reports', icon: BarChart3, group: 'Monitoring' },
  { label: 'Rooms', href: '/faculty/rooms', icon: DoorOpen, group: 'Monitoring' },
  { label: 'At-Risk Students', href: '/faculty/at-risk', icon: TriangleAlert, group: 'Monitoring' },
  { label: 'Fake GPS', href: '/faculty/fake-gps', icon: ShieldAlert, group: 'Monitoring' },
  { label: 'Class Schedules', href: '/faculty/class-schedules', icon: CalendarCog, group: 'Setup' },
  { label: 'User Management', href: '/faculty/users', icon: Users, group: 'Setup', tourId: 'nav-admin-users' },
  { label: 'Subjects', href: '/faculty/subjects', icon: BookOpen, group: 'Setup' },
  { label: 'Audit Log', href: '/faculty/audit-logs', icon: FileClock, group: 'System', tourId: 'nav-admin-audit' },
  { label: 'Server Status', href: '/faculty/server-status', icon: Server, group: 'System', tourId: 'nav-admin-server' },
  { label: 'Institution Settings', href: '/faculty/settings', icon: Settings, group: 'System', tourId: 'nav-admin-settings' },
  { label: 'Global Search', href: '/faculty/search', icon: Search, group: 'Tools' },
  { label: 'Assistant', href: '/faculty/assistant', icon: Sparkles, group: 'Tools' },
]

interface SidebarProps {
  user: User
  onLogout: () => void
  backHref?: string
  backLabel?: string
}

export interface SidebarBack {
  href: string
  label: string
}

/** Set by the app shell, which keeps one menu on screen for every page. */
export const SidebarShellContext = createContext<{ setBack: (back: SidebarBack | null) => void } | null>(null)

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

function SidebarBackSlot({
  setBack,
  href,
  label,
}: {
  setBack: (back: SidebarBack | null) => void
  href?: string
  label?: string
}) {
  useIsoLayoutEffect(() => {
    setBack(href && label ? { href, label } : null)
    return () => setBack(null)
  }, [setBack, href, label])
  return null
}

/**
 * A page's menu. Inside the app shell the shell's menu is already there, so this only passes on
 * the page's "back" link; anywhere else it draws the menu itself.
 */
export function Sidebar(props: SidebarProps) {
  const shell = useContext(SidebarShellContext)
  if (shell) return <SidebarBackSlot setBack={shell.setBack} href={props.backHref} label={props.backLabel} />
  return <SidebarView {...props} />
}

export function SidebarView({ user, onLogout, backHref, backLabel }: SidebarProps) {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const activeTabQuery = searchParams.get('tab')
  const router = useRouter()
  const [isOpen, setIsOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [reportOpen, setReportOpen] = useState(false)
  const canReport = user.role === 'student' || user.role === 'teacher'
  const notificationCenter = useNotificationCenter(user.id)
  const isSuper = user.role === 'super_admin'
  const isQac = useIsQac(user.id, user.role === 'student')
  const showSearch = user.role === 'teacher' || user.role === 'super_admin'
  
  const items =
    user.role === 'student'
      ? isQac
        ? withQac(studentNav)
        : studentNav
      : isSuper
        ? superAdminNav
        : buildTeacherNavigation(user)

  const homeHref = user.role === 'student' ? '/student/dashboard' : '/faculty'

  const sidebarContent = (
    <>
      <div className="shrink-0 px-5 py-3.5 max-md:pt-[calc(1rem+env(safe-area-inset-top))] border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between bg-maroon dark:bg-golden text-white dark:text-maroon-dark">
        <div>
          <Link href={homeHref} onClick={() => setIsOpen(false)}>
            <h1 className="text-2xl font-heading font-bold tracking-tight text-golden dark:text-maroon-dark">
              PolyCheck
            </h1>
          </Link>
          <p className="text-xs uppercase tracking-wider text-white/70 dark:text-maroon-dark/80">
            {user.role === 'student' ? 'Student' : isSuper ? 'Super Admin' : 'Faculty'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <NotificationBell
            tourTarget={canReport}
            notifications={notificationCenter.notifications}
            unreadCount={notificationCenter.unreadCount}
            loading={notificationCenter.status === 'loading'}
            error={notificationCenter.error}
            onOpen={() => void notificationCenter.refresh()}
            onMarkAll={() => void notificationCenter.markAllRead()}
            onMarkRead={(notification) => notificationCenter.markRead(notification)}
            triggerClassName="text-golden hover:bg-white/10 dark:text-maroon-dark dark:hover:bg-maroon-dark/10"
          />
          <BrandLogo size={32} className="w-8 h-8 shrink-0 object-contain" />
          <button
            onClick={() => setIsOpen(false)}
            className="md:hidden inline-flex min-h-11 min-w-11 items-center justify-center p-1 rounded-none hover:bg-white/10 text-white dark:text-maroon-dark transition-colors"
            aria-label="Close menu"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      <nav className="scroll-shadows min-h-0 flex-1 overflow-y-auto py-2">
        {/* Global Search — faculty only */}
        {showSearch && (
          <div className="px-4 mb-1">
            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (searchQuery.trim()) {
                  router.push(`/faculty/search?q=${encodeURIComponent(searchQuery.trim())}`)
                  setIsOpen(false)
                }
              }}
              className="relative"
            >
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-zinc-400" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search students, sections…"
                className="w-full h-8 pl-8 pr-3 text-xs bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-foreground placeholder:text-zinc-400 focus:outline-none focus:border-maroon dark:focus:border-golden transition-colors"
                aria-label="Global search"
              />
            </form>
          </div>
        )}
        {backHref && backLabel && (
          <div className="px-4 mt-2">
            <Button variant="outline" className="w-full justify-start gap-3 border-zinc-300 dark:border-zinc-700" asChild>
              <Link href={backHref} onClick={() => setIsOpen(false)}>
                <ArrowLeft className="w-4 h-4 shrink-0" />
                <span className="uppercase tracking-widest text-xs font-bold">{backLabel}</span>
              </Link>
            </Button>
          </div>
        )}
        <div className="flex flex-col">
          {items.map((item, index) => {
            const Icon = item.icon
            const showGroup = Boolean(item.group) && items[index - 1]?.group !== item.group
            let isActive = false
            if (item.href.includes('?tab=')) {
              const [basePath, tabValue] = item.href.split('?tab=')
              isActive = pathname === basePath && activeTabQuery === tabValue
            } else if (item.href === '/student/dashboard') {
              isActive = pathname === '/student/dashboard' && !activeTabQuery
            } else if (item.href === '/faculty') {
              isActive = pathname === '/faculty'
            } else {
              isActive = pathname.startsWith(item.href)
            }

            return (
              <Fragment key={item.href}>
                {showGroup ? (
                  <p className="px-5 pb-0.5 pt-2.5 text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                    {item.group}
                  </p>
                ) : null}
                <Link
                  href={item.href}
                  data-tour={item.tourId}
                  onClick={() => setIsOpen(false)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`group flex min-h-8 items-center gap-3 px-5 py-1.5 text-sm font-semibold transition-colors border-l-4 max-md:min-h-11 ${
                    isActive
                      ? 'border-golden bg-[linear-gradient(90deg,#4A0A0B,#7B1113)] text-white shadow-[inset_0_-1px_0_rgba(255,223,0,0.25)]'
                      : 'border-transparent text-zinc-600 dark:text-zinc-400 hover:border-maroon/40 hover:text-foreground hover:bg-maroon/[0.05] dark:hover:border-golden/50 dark:hover:bg-golden/[0.06]'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 transition-transform duration-150 motion-safe:group-hover:translate-x-0.5 ${
                      isActive ? 'text-golden' : 'group-hover:text-maroon dark:group-hover:text-golden'
                    }`}
                    strokeWidth={isActive ? 2.5 : 1.5}
                  />
                  {item.label}
                </Link>
              </Fragment>
            )
          })}
        </div>
      </nav>

      <div className="shrink-0 space-y-2 border-t-[3px] border-golden bg-[linear-gradient(180deg,rgba(123,17,19,0.07),rgba(123,17,19,0.02))] px-4 py-3 dark:bg-[linear-gradient(180deg,rgba(255,223,0,0.07),rgba(255,223,0,0.01))]">
        <div className="flex items-center gap-2">
          <Link
            href="/profile"
            data-tour="account-profile"
            onClick={() => setIsOpen(false)}
            aria-label="Profile"
            title="Profile"
            className="flex min-w-0 flex-1 items-center gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/40 dark:focus-visible:ring-golden/40"
          >
            <Monogram name={user.fullName} className="!bg-maroon-dark !text-golden" />
            <span className="min-w-0">
              <span className="block truncate text-sm font-bold text-foreground">{user.fullName}</span>
              <span className="block truncate text-xs text-zinc-500 dark:text-zinc-400">{user.email}</span>
            </span>
          </Link>
          <ThemeToggle />
        </div>
        <div className="flex gap-2">
          {canReport ? (
            <Button
              variant="outline"
              size="sm"
              data-tour="report-issue"
              className="flex-1 justify-center gap-1.5 text-xs font-semibold text-maroon hover:bg-maroon hover:text-white dark:text-golden max-md:min-h-11"
              aria-label="Report an Issue"
              onClick={() => {
                setReportOpen(true)
              }}
            >
              <Flag className="h-3.5 w-3.5" />
              Report issue
            </Button>
          ) : null}
          <Button
            variant="outline"
            size="sm"
            className="flex-1 justify-center gap-1.5 text-xs font-semibold text-zinc-600 transition-colors hover:border-maroon hover:bg-maroon hover:text-white dark:text-zinc-400 max-md:min-h-11"
            onClick={onLogout}
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign out
          </Button>
        </div>
      </div>
    </>
  )

  return (
    <>
      {/* Mobile Top Navigation Header */}
      <div className="md:hidden sticky top-0 z-30 w-full h-auto min-h-16 pt-[env(safe-area-inset-top)] bg-maroon dark:bg-zinc-950 text-white dark:text-golden border-b border-zinc-300 dark:border-zinc-800 flex items-center justify-between px-6 shrink-0 select-none">
        <div className="flex items-center gap-3">
          <BrandLogo size={24} className="w-6 h-6 shrink-0 object-contain" />
          <span className="font-heading font-bold text-lg tracking-tight">PolyCheck</span>
        </div>
        <div className="flex items-center gap-1">
          <NotificationBell
            tourTarget={canReport}
            notifications={notificationCenter.notifications}
            unreadCount={notificationCenter.unreadCount}
            loading={notificationCenter.status === 'loading'}
            error={notificationCenter.error}
            onOpen={() => void notificationCenter.refresh()}
            onMarkAll={() => void notificationCenter.markAllRead()}
            onMarkRead={(notification) => notificationCenter.markRead(notification)}
            triggerClassName="h-11 w-11 text-white hover:bg-white/10 dark:text-golden dark:hover:bg-zinc-800"
          />
          <button 
            onClick={() => setIsOpen(true)}
            className="inline-flex min-h-11 min-w-11 items-center justify-center p-2 hover:bg-white/10 dark:hover:bg-zinc-800 transition-colors"
            aria-label="Open navigation menu"
          >
            <Menu className="w-6 h-6 text-white dark:text-golden" />
          </button>
        </div>
      </div>

      {/* Mobile Slide-Out Drawer Overlay */}
      {isOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          {/* Backdrop */}
          <div 
            className="fixed inset-0 bg-black/60 backdrop-blur-sm transition-opacity" 
            onClick={() => setIsOpen(false)}
          />
          {/* Slide-out Menu Panel */}
          <aside data-tour-drawer className="relative w-64 bg-background border-r border-zinc-300 dark:border-zinc-800 flex flex-col h-full z-50 overflow-hidden pb-[env(safe-area-inset-bottom)] motion-safe:animate-in motion-safe:slide-in-from-left duration-200">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Desktop Persistent Sidebar */}
      <aside className="hidden md:flex w-64 bg-background border-r border-zinc-300 dark:border-zinc-800 flex-col shrink-0 h-dvh sticky top-0 overflow-hidden">
        {sidebarContent}
      </aside>

      {canReport ? <ReportIssueDialog open={reportOpen} onOpenChange={setReportOpen} /> : null}
    </>
  )
}

