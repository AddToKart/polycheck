'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { BookOpen, Check, Copy, FileSpreadsheet, GraduationCap, Images, Pencil, Users } from 'lucide-react'
import type { Section, Subject, User } from '@polycheck/shared'
import { formatSectionHeading, formatDisplayDate, formatTimeRange } from '@polycheck/shared/utils'
import { campusCourseName } from '@polycheck/shared'
import { Sidebar } from '@/components/layout/sidebar'
import { PageHeader, SummaryStrip } from '@/components/list/ListParts'
import { DocumentCard } from '@/components/documents/DocumentCard'
import { Button } from '@/components/ui/button'
import { ArchiveSubjectButton } from '@/components/subjects/ArchiveSubjectButton'
import { ApproveSubjectButton } from '@/components/subjects/ApproveSubjectButton'
import { ArchivedSubjectDialog } from '@/components/subjects/ArchivedSubjectDialog'
import { EditSubjectDialog } from '@/components/subjects/EditSubjectDialog'
import { PhotoReportButton } from '@/components/proofs/PhotoReportButton'
import { downloadSubjectAttendance } from '@/lib/download'
import { useNotifications } from '@/lib/notifications'
import { describeMutationError } from '@/lib/run-mutation'

const dayLabel = (iso: string | undefined, fallback: string) =>
  iso ? formatDisplayDate(iso) : fallback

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
        <div className="page-shell">
          <PageHeader
            back={{ href: '/faculty/subjects', label: 'Subjects' }}
            title={subject.name}
            description={subject.description || undefined}
            facts={[
              { label: 'Subject code', value: subject.code },
              { label: 'Status', value: archived ? 'Archived' : waiting ? 'Waiting for approval' : 'Active' },
              { label: 'Added', value: dayLabel(subject.createdAt, '—') },
              { label: 'Last updated', value: dayLabel(subject.updatedAt, '—') },
              ...(archived ? [{ label: 'Archived', value: dayLabel(subject.archivedAt ?? undefined, '—') }] : []),
            ]}
            actions={
              !archived ? (
                <>
                  {waiting ? <ApproveSubjectButton subject={subject} onApproved={onChanged} /> : null}
                  <Button variant="outline" onClick={() => setEditOpen(true)}>
                    <Pencil className="h-4 w-4" /> Edit catalog entry
                  </Button>
                  <ArchiveSubjectButton subject={subject} onArchived={onChanged} />
                </>
              ) : undefined
            }
          />

          <div className="mb-5">
            <SummaryStrip
              label="This subject"
              figures={[
                { label: 'Sections', value: sections.length, icon: <BookOpen />, hero: true },
                { label: 'Students', value: students, icon: <Users /> },
                { label: 'Professors teaching it', value: instructors.length, caption: instructors.length === 0 ? 'None yet' : undefined, icon: <GraduationCap /> },
              ]}
            />
          </div>

          <section aria-label="Downloads for this subject" className="mb-5 grid gap-4 md:grid-cols-2">
            <DocumentCard title="Every attendance record" description="All marks of every section of this subject, in one spreadsheet." icon={<FileSpreadsheet />}>
              <Button
                size="sm"
                onClick={() => {
                  void downloadSubjectAttendance(subject.id, subject.code).catch((error) =>
                    addNotification('error', 'Export failed', describeMutationError(error)),
                  )
                }}
              >
                <FileSpreadsheet className="h-3.5 w-3.5" /> All records CSV
              </Button>
            </DocumentCard>
            <DocumentCard title="Class photos" description="Time-stamped proof that classes met, gathered into one PDF." icon={<Images />}>
              <PhotoReportButton scope={{ subjectId: subject.id }} label={subject.code} text="Class photos PDF" />
            </DocumentCard>
          </section>

          <h2 className="mb-3 flex items-center gap-2.5 font-heading text-lg font-bold">
            <span aria-hidden="true" className="h-4 w-[3px] bg-golden" />
            Sections ({sections.length})
          </h2>
          <p className="mb-3 text-sm text-zinc-600 dark:text-zinc-400">
            Each section’s classes and attendance belong to its professor, so they are read-only here. Changes to the
            catalog entry are logged.
          </p>

          {sections.length === 0 ? (
            <div className="border border-dashed border-zinc-300 px-4 py-14 text-center dark:border-zinc-700">
              <p className="font-heading text-lg font-bold">No sections yet</p>
              <p className="mt-1 text-sm text-zinc-500">No professor has a section of this subject.</p>
            </div>
          ) : (
            <ul className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
              {sections.map((section) => (
                <li key={section.id} className="flex min-w-0 flex-col border border-zinc-200 border-t-[3px] border-t-maroon bg-white dark:border-zinc-800 dark:border-t-golden dark:bg-zinc-900">
                  <div className="flex items-start justify-between gap-3 p-4">
                    <div className="min-w-0">
                      <h3 className="break-words font-heading text-lg font-bold">{formatSectionHeading(section)}</h3>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        {[section.semester, section.course ? campusCourseName(section.course) : ''].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                    <p className="shrink-0 text-right">
                      <span className="block font-heading text-2xl font-bold leading-none">{section.studentCount}</span>
                      <span className="text-xs text-zinc-500">students</span>
                    </p>
                  </div>
                  <dl className="mx-4 space-y-2 border-t border-zinc-100 py-3 text-sm dark:border-zinc-800">
                    <div className="flex justify-between gap-4">
                      <dt className="text-zinc-500">Professor</dt>
                      <dd className="min-w-0 text-right">
                        <span className="block font-semibold">{section.teacherName}</span>
                        {section.teacherEmail ? <span className="block break-all text-xs text-zinc-500">{section.teacherEmail}</span> : null}
                        {section.teacherDepartment ? <span className="block text-xs text-zinc-500">Department {section.teacherDepartment}</span> : null}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt className="text-zinc-500">Meets</dt>
                      <dd className="text-right">
                        {section.schedule.length === 0
                          ? 'No schedule set'
                          : section.schedule.map((slot) => (
                              <span key={`${section.id}-${slot.day}-${slot.startTime}`} className="block">
                                {slot.day} {formatTimeRange(slot.startTime, slot.endTime)}
                                {slot.room ? ` · ${slot.room}` : ''}
                              </span>
                            ))}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt className="text-zinc-500">Room</dt>
                      <dd className="text-right">{section.room || '—'}</dd>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <dt className="text-zinc-500">Join code</dt>
                      <dd className="flex items-center gap-2">
                        <span className="text-right">
                          <span className="block font-mono font-bold">{section.enrollmentCode || '—'}</span>
                          <span className="block text-xs text-zinc-500">
                            {section.enrollmentCodeExpiry ? `Expires ${dayLabel(section.enrollmentCodeExpiry, '—')}` : 'No expiry set'}
                          </span>
                        </span>
                        {section.enrollmentCode ? (
                          <button
                            type="button"
                            aria-label={`Copy join code for ${formatSectionHeading(section)}`}
                            className="inline-flex min-h-11 min-w-11 items-center justify-center border border-zinc-200 text-zinc-500 hover:border-maroon hover:text-maroon md:min-h-8 md:min-w-8 dark:border-zinc-700"
                            onClick={() => void handleCopyCode(section.id, section.enrollmentCode ?? '')}
                          >
                            {copiedId === section.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                          </button>
                        ) : null}
                      </dd>
                    </div>
                  </dl>
                  <div className="mt-auto border-t border-zinc-200 p-4 dark:border-zinc-800">
                    <Button asChild className="w-full">
                      <Link href={`/faculty/sections/${section.id}`}>Inspect section</Link>
                    </Button>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <Button variant="outline" size="sm" asChild>
                        <Link href={`/faculty/subjects/${subject.id}/sessions?sectionId=${section.id}`}>Meetings</Link>
                      </Button>
                      <Button variant="outline" size="sm" asChild>
                        <Link href={`/faculty/sections/${section.id}?tab=documents`}>Documents</Link>
                      </Button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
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
