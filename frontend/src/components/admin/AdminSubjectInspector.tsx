'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import {
  Archive,
  ArrowLeft,
  BookOpen,
  CalendarDays,
  Clock,
  Copy,
  Download,
  FileSpreadsheet,
  GraduationCap,
  KeyRound,
  Mail,
  MapPin,
  Pencil,
  ShieldCheck,
  Users,
} from 'lucide-react'
import type { Section, Subject, User } from '@polycheck/shared'
import { formatSectionHeading } from '@polycheck/shared/utils'
import { campusCourseName } from '@polycheck/shared'
import { Sidebar } from '@/components/layout/sidebar'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { ArchiveSubjectButton } from '@/components/subjects/ArchiveSubjectButton'
import { ApproveSubjectButton } from '@/components/subjects/ApproveSubjectButton'
import { ArchivedSubjectDialog } from '@/components/subjects/ArchivedSubjectDialog'
import { EditSubjectDialog } from '@/components/subjects/EditSubjectDialog'
import { PhotoReportButton } from '@/components/proofs/PhotoReportButton'
import { AttendanceReportExport } from '@/components/faculty/AttendanceReportExport'
import { downloadSubjectAttendance } from '@/lib/download'
import { useNotifications } from '@/lib/notifications'
import { describeMutationError } from '@/lib/run-mutation'

const dayLabel = (iso: string | undefined, fallback: string) =>
  iso ? new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }) : fallback

/**
 * Administrative subject inspector — the Academic Catalog console view.
 * Deliberately NOT the faculty subject page: it describes the subject and
 * every section (who teaches it, which course, room, schedule, roster size,
 * join-code state) and offers document extraction only. Classroom data is
 * read-only here; sections, sessions and attendance are owned by the
 * section's professor, while catalog management (edit/archive/restore) stays
 * with the super admin and is audited server-side.
 */
export function AdminSubjectInspector({
  user,
  subject,
  sections,
  onLogout,
  onChanged,
}: {
  user: User
  subject: Subject
  sections: Section[]
  onLogout: () => void
  onChanged: () => void
}) {
  const router = useRouter()
  const { addNotification } = useNotifications()
  const [editOpen, setEditOpen] = useState(false)
  const [copiedId, setCopiedId] = useState('')
  const archived = Boolean(subject.archivedAt)
  const waiting = !archived && subject.approvedAt === null

  const instructors = Array.from(new Set(sections.map((section) => section.teacherName))).sort((a, b) =>
    a.localeCompare(b),
  )
  const students = sections.reduce((total, section) => total + (section.studentCount ?? 0), 0)

  const handleCopyCode = async (sectionId: string, code: string) => {
    await navigator.clipboard.writeText(code)
    setCopiedId(sectionId)
    setTimeout(() => setCopiedId(''), 2000)
  }

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-zinc-50 dark:bg-brand-black">
      <Sidebar user={user} onLogout={onLogout} backHref="/faculty/subjects" backLabel="Back to Subjects" />
      <main className="flex-1 overflow-y-auto">
        <div className="p-8 max-w-6xl mx-auto">
          <div className="flex flex-wrap items-center gap-3 mb-6">
            <Link href="/faculty/subjects" className="text-maroon dark:text-golden hover:underline text-sm flex items-center gap-1">
              <ArrowLeft className="w-4 h-4" /> Subjects
            </Link>
            <Badge className="bg-maroon-dark text-golden border border-golden uppercase tracking-widest text-[10px]">
              <ShieldCheck className="w-3 h-3 mr-1" /> Admin inspector
            </Badge>
          </div>

          {/* Subject identity */}
          <Card className="mb-6 border-t-4 border-t-maroon dark:border-t-golden">
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
              <div className="min-w-0">
                <CardTitle className="flex flex-wrap items-center gap-2 text-2xl font-heading font-bold text-maroon-dark dark:text-white">
                  {subject.name}
                  <Badge className="font-mono bg-zinc-200 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200">{subject.code}</Badge>
                  {archived ? (
                    <Badge className="bg-maroon text-golden border border-golden">
                      <Archive className="w-3 h-3 mr-1" /> Archived
                    </Badge>
                  ) : null}
                  {waiting ? (
                    <Badge className="bg-golden text-maroon-dark">Waiting for approval</Badge>
                  ) : null}
                </CardTitle>
                {subject.description ? (
                  <p className="mt-2 max-w-3xl text-sm text-zinc-600 dark:text-zinc-300">{subject.description}</p>
                ) : null}
                <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
                  Added {dayLabel(subject.createdAt, '—')} · Last updated {dayLabel(subject.updatedAt, '—')}
                  {archived ? ` · Archived ${dayLabel(subject.archivedAt ?? undefined, '—')}` : ''}
                </p>
              </div>
              {!archived ? (
                <div className="flex flex-wrap items-center gap-2">
                  {waiting ? (
                    <ApproveSubjectButton
                      subject={subject}
                      onApproved={onChanged}
                      className="h-9 rounded-none text-[10px] font-bold uppercase tracking-widest"
                    />
                  ) : null}
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-9 rounded-none text-[10px] font-bold uppercase tracking-widest"
                    onClick={() => setEditOpen(true)}
                  >
                    <Pencil className="mr-1 h-4 w-4" /> Edit catalog entry
                  </Button>
                  <ArchiveSubjectButton subject={subject} onArchived={onChanged} />
                </div>
              ) : null}
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                <div>
                  <p className="text-xs font-medium text-zinc-500 uppercase tracking-wider mb-1">Sections</p>
                  <p className="text-lg font-bold text-zinc-800 dark:text-zinc-100">{sections.length}</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-zinc-500 uppercase tracking-wider mb-1">Students</p>
                  <p className="text-lg font-bold text-zinc-800 dark:text-zinc-100">{students}</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-zinc-500 uppercase tracking-wider mb-1">Instructors</p>
                  <p className="text-lg font-bold text-zinc-800 dark:text-zinc-100">{instructors.length}</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-zinc-500 uppercase tracking-wider mb-1">Status</p>
                  <p className="text-lg font-bold text-zinc-800 dark:text-zinc-100">{archived ? 'Archived' : 'Active'}</p>
                </div>
              </div>
              {instructors.length > 0 ? (
                <p className="mt-3 text-xs text-zinc-500 dark:text-zinc-400">
                  Taught by {instructors.join(', ')}
                </p>
              ) : null}
            </CardContent>
          </Card>

          {/* Extraction */}
          <Card className="mb-6">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base text-zinc-800 dark:text-zinc-100">
                <Download className="w-4 h-4 text-maroon dark:text-golden" />
                Extract subject data
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  void downloadSubjectAttendance(subject.id, subject.code).catch((error) =>
                    addNotification('error', 'Export failed', describeMutationError(error)),
                  )
                }}
              >
                <FileSpreadsheet className="w-3.5 h-3.5" /> All records CSV
              </Button>
              <PhotoReportButton scope={{ subjectId: subject.id }} label={subject.code} text="Class photos PDF" />
              <p className="w-full text-[11px] text-zinc-500 dark:text-zinc-400">
                Classroom records themselves are read-only — sections, sessions and attendance are owned by each
                section&apos;s professor; catalog edits are audited.
              </p>
            </CardContent>
          </Card>

          {/* Sections */}
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h2 className="text-lg font-heading font-bold text-zinc-800 dark:text-zinc-100 flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-maroon dark:text-golden" />
              Sections ({sections.length})
            </h2>
          </div>

          {sections.length === 0 ? (
            <div className="border border-dashed border-zinc-300 dark:border-zinc-700 p-16 text-center bg-zinc-50/50 dark:bg-zinc-900/20">
              <p className="text-xl font-heading font-bold text-zinc-400 mb-2">NO SECTIONS YET</p>
              <p className="text-xs uppercase tracking-widest text-zinc-500">
                No professor has adopted this subject into a section.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              {sections.map((section) => (
                <Card key={section.id} className="border-l-4 border-l-maroon dark:border-l-golden">
                  <CardHeader className="pb-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <CardTitle className="text-lg font-heading font-bold text-foreground">
                        {formatSectionHeading(section)}
                      </CardTitle>
                      <Badge className="bg-zinc-200 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 text-[10px] uppercase tracking-widest">
                        {section.semester || '—'}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                      {subject.name} ({subject.code})
                      {section.course ? ` · ${campusCourseName(section.course)}` : ''}
                    </p>
                  </CardHeader>
                  <CardContent className="space-y-3 text-sm">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div className="flex items-start gap-2">
                        <GraduationCap className="mt-0.5 h-4 w-4 shrink-0 text-maroon dark:text-golden" />
                        <div className="min-w-0">
                          <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">Instructor</p>
                          <p className="truncate font-bold text-zinc-800 dark:text-zinc-100">{section.teacherName}</p>
                          {section.teacherEmail ? (
                            <p className="flex items-center gap-1 text-xs text-zinc-500 dark:text-zinc-400">
                              <Mail className="h-3 w-3 shrink-0" />
                              <span className="truncate">{section.teacherEmail}</span>
                            </p>
                          ) : null}
                          {section.teacherDepartment ? (
                            <p className="text-xs text-zinc-500 dark:text-zinc-400">Department {section.teacherDepartment}</p>
                          ) : null}
                        </div>
                      </div>
                      <div className="flex items-start gap-2">
                        <Users className="mt-0.5 h-4 w-4 shrink-0 text-maroon dark:text-golden" />
                        <div>
                          <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">Roster</p>
                          <p className="font-bold text-zinc-800 dark:text-zinc-100">{section.studentCount} students</p>
                        </div>
                      </div>
                      <div className="flex items-start gap-2">
                        <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-maroon dark:text-golden" />
                        <div>
                          <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">Room</p>
                          <p className="font-bold text-zinc-800 dark:text-zinc-100">{section.room || '—'}</p>
                        </div>
                      </div>
                      <div className="flex items-start gap-2">
                        <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-maroon dark:text-golden" />
                        <div className="min-w-0">
                          <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">Join code</p>
                          <p className="flex items-center gap-2">
                            <span className="font-mono font-bold text-zinc-800 dark:text-zinc-100">
                              {section.enrollmentCode || '—'}
                            </span>
                            {section.enrollmentCode ? (
                              <button
                                type="button"
                                aria-label={`Copy join code for ${formatSectionHeading(section)}`}
                                className="text-zinc-400 hover:text-maroon dark:hover:text-golden"
                                onClick={() => void handleCopyCode(section.id, section.enrollmentCode ?? '')}
                              >
                                {copiedId === section.id ? (
                                  <span className="text-[10px] font-bold">COPIED</span>
                                ) : (
                                  <Copy className="h-3.5 w-3.5" />
                                )}
                              </button>
                            ) : null}
                          </p>
                          <p className="text-xs text-zinc-500 dark:text-zinc-400">
                            {section.enrollmentCodeExpiry
                              ? `Expires ${dayLabel(section.enrollmentCodeExpiry, '—')}`
                              : 'No expiry set'}
                          </p>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-start gap-2 text-xs text-zinc-600 dark:text-zinc-300">
                      <CalendarDays className="mt-0.5 h-3.5 w-3.5 shrink-0 text-maroon dark:text-golden" />
                      <div className="min-w-0">
                        {section.schedule.length === 0 ? (
                          <span className="text-zinc-400">No schedule set</span>
                        ) : (
                          section.schedule.map((slot) => (
                            <p key={`${section.id}-${slot.day}-${slot.startTime}`} className="flex items-center gap-1">
                              <Clock className="h-3 w-3 shrink-0 text-zinc-400" />
                              {slot.day} {slot.startTime}–{slot.endTime}
                              {slot.room ? ` · ${slot.room}` : ''}
                            </p>
                          ))
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2 border-t border-zinc-200 pt-3 dark:border-zinc-800">
                      <Button variant="outline" size="sm" asChild>
                        <Link href={`/faculty/sections/${section.id}`}>Inspect section</Link>
                      </Button>
                      <Button variant="outline" size="sm" asChild>
                        <Link href={`/faculty/subjects/${subject.id}/sessions?sectionId=${section.id}`}>Sessions</Link>
                      </Button>
                      <AttendanceReportExport sectionId={section.id} label={formatSectionHeading(section)} />
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      </main>
      <ArchivedSubjectDialog
        subject={subject.archivedAt ? subject : null}
        canManage
        onClose={() => router.push('/faculty/subjects?view=archived')}
        onRestored={onChanged}
        onDeleted={() => router.replace('/faculty/subjects')}
      />
      {editOpen ? (
        <EditSubjectDialog
          subject={subject}
          onClose={() => setEditOpen(false)}
          onSaved={(updated) => {
            setEditOpen(false)
            onChanged()
            void updated
          }}
        />
      ) : null}
    </div>
  )
}
