'use client'

import { useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { CalendarDays, Check, Copy, FileText, Plus, Users } from 'lucide-react'
import { api, requestUserLogout } from '@/lib/api-client'
import { describeMutationError } from '@/lib/run-mutation'
import { ErrorDisplay } from '@/lib/hooks'
import type { User, Subject, Section } from '@polycheck/shared'
import { formatSectionHeading, formatTimeRange } from '@polycheck/shared/utils'
import { Sidebar } from '@/components/layout/sidebar'
import { useScheduleMode } from '@/lib/hooks/use-schedule-mode'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/list/ListParts'
import { AdminSubjectInspector } from '@/components/admin/AdminSubjectInspector'
import { ArchiveSubjectButton } from '@/components/subjects/ArchiveSubjectButton'
import { ArchivedSubjectDialog } from '@/components/subjects/ArchivedSubjectDialog'
import { signedInAs, isStaff } from '@/lib/signed-in'
import { useRemembered } from '@/lib/remembered'
import { PageLoading } from '@/components/layout/PageLoading'

export default function SubjectDetailPage() {
  const params = useParams()
  const router = useRouter()
  const id = params.id as string
  const [user, setUser] = useState<User | null>(signedInAs<User>(isStaff))
  const adminManaged = useScheduleMode(user?.role === 'teacher')
  const [subject, setSubject] = useRemembered<Subject | null>(`subject:${id}`, null)
  const [sections, setSections, sectionsKnown] = useRemembered<Section[]>(`subject:${id}:sections`, [])
  const [copiedId, setCopiedId] = useState('')
  const [loadError, setLoadError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  // W5: the institution super admin curates the catalog; teachers keep
  // everything they had. Department-scoped admins stay read-only here.
  const canManageCatalog = user?.role === 'teacher' || user?.role === 'super_admin'

  useEffect(() => {
    const cu = api.getCurrentUser()
    if (!cu || (cu.role !== 'teacher' && cu.role !== 'super_admin')) {
      router.push('/')
      return
    }
    setUser(cu)
  }, [router])

  useEffect(() => {
    if (!id) return
    let active = true
    const fn = async () => {
      setLoadError(null)
      try {
        const [subj, everySection] = await Promise.all([api.getSubject(id), api.getSections()])
        if (!subj) { router.push('/faculty/subjects'); return }
        if (!active) return
        setSubject(subj)
        let secs = everySection.filter((s) => s.subjectId === id)
        if (user && user.role === 'teacher') {
          secs = secs.filter((s) => s.teacherId === user.id)
        }
        setSections(secs)
      } catch (error) {
        if (active) {
          setLoadError(describeMutationError(error, 'Unable to load this subject.'))
        }
      }
    }
    void fn()
    return () => {
      active = false
    }
  }, [id, router, user, reloadKey, setSubject, setSections])

  const handleLogout = () => {
    void requestUserLogout().then((outcome) => {
      if (outcome.loggedOut) router.push('/')
    })
  }

  const handleCopy = async (code: string, id: string) => {
    await navigator.clipboard.writeText(code)
    setCopiedId(id)
    setTimeout(() => setCopiedId(''), 2000)
  }

  if (loadError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-50 dark:bg-brand-black p-6">
        <Card className="w-full max-w-md">
          <CardContent className="p-8">
            <ErrorDisplay message={loadError} onRetry={() => setReloadKey((key) => key + 1)} />
          </CardContent>
        </Card>
      </div>
    )
  }

  if (!user || !subject || !sectionsKnown) return <PageLoading />

  // The super admin's Academic Catalog console gets its own descriptive,
  // extraction-focused inspector instead of the professor's classroom page.
  if (user.role === 'super_admin') {
    return (
      <AdminSubjectInspector
        user={user}
        subject={subject}
        sections={sections}
        onLogout={handleLogout}
        onChanged={() => setReloadKey((key) => key + 1)}
      />
    )
  }

  const canAddSection = user.role === 'teacher' && !adminManaged
  const addSectionHref = `/faculty/sections/create?subjectId=${id}`

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-zinc-50 dark:bg-brand-black">
      <Sidebar user={user} onLogout={handleLogout} backHref="/faculty/subjects" backLabel="Back to Subjects" />

      {/* An archived subject is shown behind the archive screen, with nothing in it usable. */}
      <main className={`min-w-0 flex-1 ${subject.archivedAt ? 'opacity-40' : ''}`} inert={Boolean(subject.archivedAt)}>
        <div className="page-shell">
          <PageHeader
            back={{ href: '/faculty/subjects', label: 'Subjects' }}
            title={subject.name}
            description={subject.description || subject.code}
            facts={[
              { label: 'Subject code', value: subject.code },
              { label: 'Your sections', value: sections.length },
              { label: 'Students enrolled', value: sections.reduce((sum, section) => sum + section.studentCount, 0) },
            ]}
            actions={
              <>
                {!subject.archivedAt && canManageCatalog ? (
                  <ArchiveSubjectButton subject={subject} onArchived={() => setReloadKey((key) => key + 1)} />
                ) : null}
                {canAddSection ? (
                  <Button asChild>
                    <Link href={addSectionHref}>
                      <Plus /> Add Section
                    </Link>
                  </Button>
                ) : null}
              </>
            }
          />

          <h2 className="mb-3 flex items-center gap-2.5 font-heading text-lg font-bold">
            <span aria-hidden="true" className="h-4 w-[3px] bg-golden" />
            Sections
          </h2>

          {sections.length === 0 ? (
            <div className="flex flex-col items-center gap-3 border border-dashed border-zinc-300 px-4 py-14 text-center dark:border-zinc-700">
              <Users className="h-8 w-8 text-zinc-400" aria-hidden="true" />
              <p className="font-heading text-lg font-bold">No sections yet</p>
              <p className="max-w-md text-sm text-zinc-600 dark:text-zinc-400">
                {adminManaged ? 'Your administrator has not assigned a section of this subject yet.' : 'Create a section to get started.'}
              </p>
            </div>
          ) : (
            <ul className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
              {sections.map((section) => (
                <li key={section.id} className="flex min-w-0 flex-col border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
                  <div className="flex items-start justify-between gap-3 border-t-[3px] border-t-maroon p-4 dark:border-t-golden">
                    <div className="min-w-0">
                      <h3 className="break-words font-heading text-xl font-bold">{formatSectionHeading(section)}</h3>
                      <p className="text-sm text-zinc-600 dark:text-zinc-400">{section.room || 'No room set'}</p>
                    </div>
                    <p className="shrink-0 text-right">
                      <span className="block font-heading text-3xl font-bold leading-none">{section.studentCount}</span>
                      <span className="text-xs text-zinc-500">students</span>
                    </p>
                  </div>

                  <dl className="mx-4 space-y-2 border-t border-zinc-100 py-3 text-sm dark:border-zinc-800">
                    <div className="flex justify-between gap-4">
                      <dt className="text-zinc-500">Meets</dt>
                      <dd className="text-right font-medium">
                        {section.schedule.length === 0
                          ? 'Not set'
                          : section.schedule.map((slot) => (
                              <span key={`${slot.day}-${slot.startTime}`} className="block">
                                {slot.day} {formatTimeRange(slot.startTime, slot.endTime)}
                                {slot.room ? ` · ${slot.room}` : ''}
                              </span>
                            ))}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <dt className="text-zinc-500">Join code</dt>
                      <dd className="flex items-center gap-2">
                        <span className="font-mono font-bold">{section.enrollmentCode || 'Off'}</span>
                        {section.enrollmentCode ? (
                          <button
                            type="button"
                            onClick={() => void handleCopy(section.enrollmentCode!, section.id)}
                            className="inline-flex min-h-11 min-w-11 items-center justify-center border border-zinc-200 text-zinc-600 hover:border-maroon hover:text-maroon md:min-h-8 md:min-w-8 dark:border-zinc-700 dark:text-zinc-300"
                            aria-label={`Copy the join code of ${formatSectionHeading(section)}`}
                            title="Copy code"
                          >
                            {copiedId === section.id ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                          </button>
                        ) : null}
                      </dd>
                    </div>
                  </dl>

                  <div className="mt-auto border-t border-zinc-200 p-4 dark:border-zinc-800">
                    <Button asChild className="w-full">
                      <Link href={`/faculty/sections/${section.id}`}>Open section</Link>
                    </Button>
                    <nav aria-label={`${formatSectionHeading(section)} shortcuts`} className="mt-2 grid grid-cols-3 gap-px bg-zinc-200 dark:bg-zinc-800">
                      {[
                        { label: 'Meetings', href: `/faculty/subjects/${id}/sessions?sectionId=${section.id}`, icon: CalendarDays },
                        { label: 'Students', href: `/faculty/sections/${section.id}?tab=students`, icon: Users },
                        { label: 'Documents', href: `/faculty/sections/${section.id}?tab=documents`, icon: FileText },
                      ].map((link) => (
                        <Link
                          key={link.label}
                          href={link.href}
                          className="flex min-h-11 flex-col items-center justify-center gap-1 bg-white py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 hover:text-maroon dark:bg-zinc-900 dark:text-zinc-300 dark:hover:text-golden"
                        >
                          <link.icon className="h-4 w-4" aria-hidden="true" />
                          {link.label}
                        </Link>
                      ))}
                    </nav>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </main>
      <ArchivedSubjectDialog
        subject={subject.archivedAt ? subject : null}
        canManage={canManageCatalog}
        onClose={() => router.push('/faculty/subjects?view=archived')}
        onRestored={() => setReloadKey((key) => key + 1)}
        onDeleted={() => router.replace('/faculty/subjects')}
      />
    </div>
  )
}
