'use client'

import { createElement, useSyncExternalStore } from 'react'
import {
  Activity,
  BarChart3,
  BookOpen,
  Calendar,
  CalendarCheck,
  CalendarCog,
  Camera,
  ClipboardCheck,
  ClipboardList,
  DoorOpen,
  FileClock,
  Flag,
  Gavel,
  GraduationCap,
  IdCard,
  Search,
  Server,
  Settings,
  Sparkles,
  TriangleAlert,
  UserRound,
  Users,
  type LucideIcon,
} from 'lucide-react'

/** The same picture the menu uses, so a page is recognised before its title is read. */
const EMBLEMS: Array<[RegExp, LucideIcon]> = [
  [/^\/faculty\/?$/, Activity],
  [/^\/student\/dashboard/, Activity],
  [/\/system-reports/, Flag],
  [/\/reports/, BarChart3],
  [/\/rooms/, DoorOpen],
  [/\/at-risk/, TriangleAlert],
  [/\/class-schedules/, CalendarCog],
  [/\/users/, Users],
  [/\/audit-logs/, FileClock],
  [/\/server-status/, Server],
  [/\/settings/, Settings],
  [/\/search/, Search],
  [/\/assistant/, Sparkles],
  [/\/schedule/, Calendar],
  [/\/students\//, IdCard],
  [/\/sessions/, CalendarCheck],
  [/\/sections/, GraduationCap],
  [/\/subjects/, BookOpen],
  [/\/attendance/, ClipboardList],
  [/\/disputes/, Gavel],
  [/\/excuses/, ClipboardCheck],
  [/\/qac/, Camera],
  [/^\/profile/, UserRound],
]

export function emblemFor(path: string): LucideIcon | null {
  return EMBLEMS.find(([pattern]) => pattern.test(path))?.[1] ?? null
}

const subscribe = () => () => {}
const readPath = () => window.location.pathname
const serverPath = () => ''

/** Reads the address bar directly, so the header works wherever it is rendered. */
export function PageEmblem() {
  const path = useSyncExternalStore(subscribe, readPath, serverPath)
  const Icon = emblemFor(path)
  if (!Icon) return null
  return (
    <span
      aria-hidden="true"
      className="relative flex h-14 w-14 shrink-0 items-center justify-center border border-golden/50 bg-maroon-dark/60 text-golden shadow-[inset_0_0_0_3px_rgba(74,10,11,0.9),inset_0_0_0_4px_rgba(255,223,0,0.28)] max-sm:hidden"
    >
      {createElement(Icon, { className: 'h-6 w-6', strokeWidth: 1.6 })}
    </span>
  )
}
