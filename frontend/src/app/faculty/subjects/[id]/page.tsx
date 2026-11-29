'use client'

import { useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft, Users, CalendarDays, Copy, Pencil, Plus } from 'lucide-react'
import { api, requestUserLogout } from '@/lib/api-client'
import { describeMutationError } from '@/lib/run-mutation'
import { ErrorDisplay } from '@/lib/hooks'
import type { User, Subject, Section } from '@polycheck/shared'
import { formatSectionHeading } from '@polycheck/shared/utils'
import { Sidebar } from '@/components/layout/sidebar'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { AttendanceReportExport } from '@/components/faculty/AttendanceReportExport'
import { ArchiveSubjectButton } from '@/components/subjects/ArchiveSubjectButton'
import { ArchivedSubjectDialog } from '@/components/subjects/ArchivedSubjectDialog'
import { EditSubjectDialog } from '@/components/subjects/EditSubjectDialog'

export default function SubjectDetailPage() {
  const params = useParams()
  const router = useRouter()
  const id = params.id as string
  const [user, setUser] = useState<User | null>(null)
  const [subject, setSubject] = useState<Subject | null>(null)
  const [sections, setSections] = useState<Section[]>([])
  const [copiedId, setCopiedId] = useState('')
  const [editOpen, setEditOpen] = useState(false)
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
        const subj = await api.getSubject(id)
        if (!subj) { router.push('/faculty/subjects'); return }
        if (!active) return
        setSubject(subj)
        let secs = (await api.getSections()).filter((s) => s.subjectId === id)
        if (user && user.role === 'teacher') {
          secs = secs.filter((s) => s.teacherId === user.id)
        }
        if (!active) return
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
  }, [id, router, user, reloadKey])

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

  if (!user || !subject) return null

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-zinc-50 dark:bg-brand-black">
      <Sidebar user={user} onLogout={handleLogout} backHref="/faculty/subjects" backLabel="Back to Subjects" />

      {/* An archived subject is shown behind the archive screen, with nothing in it usable. */}
      <main className={`flex-1 overflow-y-auto ${subject.archivedAt ? 'opacity-40' : ''}`} inert={Boolean(subject.archivedAt)}>
        <div className="p-8 max-w-6xl mx-auto">
          {/* Header */}
          <div className="flex flex-wrap items-center gap-4 mb-8">
            <Link href="/faculty/subjects" className="text-maroon dark:text-golden hover:underline text-sm flex items-center gap-1">
              <ArrowLeft className="w-4 h-4" /> Subjects
            </Link>
            <div className="min-w-0">
              <h1 className="text-2xl font-heading font-bold text-maroon-dark dark:text-white">{subject.name}</h1>
              <p className="text-sm text-zinc-500 dark:text-zinc-400">{subject.code}</p>
            </div>
            {!subject.archivedAt && canManageCatalog ? (
              <div className="ml-auto flex flex-wrap items-center gap-2">
                {user.role === 'super_admin' ? (
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-9 rounded-none text-[10px] font-bold uppercase tracking-widest"
                    onClick={() => setEditOpen(true)}
                  >
                    <Pencil className="mr-1 h-4 w-4" /> Edit
                  </Button>
                ) : null}
                <ArchiveSubjectButton subject={subject} onArchived={() => setReloadKey((key) => key + 1)} />
              </div>
            ) : null}
          </div>

          {/* Subject Info */}
          <Card className="mb-8 border-t-4 border-t-maroon dark:border-t-golden">
            <CardContent className="pt-6">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <p className="text-xs font-medium text-zinc-500 uppercase tracking-wider mb-1">Code</p>
                  <p className="text-sm font-bold text-zinc-800 dark:text-zinc-200">{subject.code}</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-zinc-500 uppercase tracking-wider mb-1">Sections</p>
                  <p className="text-sm font-bold text-zinc-800 dark:text-zinc-200">{sections.length}</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-zinc-500 uppercase tracking-wider mb-1">Description</p>
                  <p className="text-sm text-zinc-600 dark:text-zinc-400">{subject.description || '\u2014'}</p>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Sections */}
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h2 className="text-lg font-heading font-bold text-zinc-800 dark:text-zinc-100 flex items-center gap-2">
              <Users className="w-4 h-4 text-maroon dark:text-golden" />
              Sections
            </h2>
            {user.role === 'teacher' && (
              <Button variant="default" size="sm" className="text-[10px] font-bold uppercase tracking-widest rounded-none h-9" asChild>
                <Link href={`/faculty/sections/create?subjectId=${id}`}>
                  <Plus className="w-4 h-4 mr-1" /> Add Section
                </Link>
              </Button>
            )}
          </div>

          {sections.length === 0 ? (
            <div className="border border-dashed border-zinc-300 dark:border-zinc-700 p-16 text-center bg-zinc-50/50 dark:bg-zinc-900/20">
              <p className="text-xl font-heading font-bold text-zinc-400 mb-2">NO SECTIONS FOUND</p>
              <p className="text-xs uppercase tracking-widest text-zinc-500">Create a section to get started.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {sections.map((section) => (
                <Card key={section.id} className="rounded-none border-zinc-300/80 dark:border-zinc-800 border-l-4 border-l-maroon dark:border-l-golden hover:border-maroon dark:hover:border-golden transition-colors bg-zinc-50 dark:bg-zinc-900/50 flex flex-col h-full">
                  <CardHeader className="pb-4 pt-6 px-6">
                    <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-widest bg-zinc-200 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 px-2 py-1">
                        {formatSectionHeading(section)}
                      </span>
                      <span className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">
                        {section.studentCount} enrolled
                      </span>
                    </div>
                    <CardTitle className="text-xl font-heading font-bold text-foreground leading-tight">
                      {section.room}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="px-6 pb-6 flex-1 flex flex-col">
                    <div className="space-y-3 text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-6 flex-1 uppercase tracking-wider">
                      <div className="flex justify-between gap-3 border-b border-zinc-300/60 dark:border-zinc-800 pb-2">
                        <span className="text-zinc-400">Instructor</span>
                        <span className="text-foreground text-right">{section.teacherName}</span>
                      </div>
                      <div className="flex justify-between gap-3 border-b border-zinc-300/60 dark:border-zinc-800 pb-2">
                        <span className="text-zinc-400">Schedule</span>
                        <span className="text-foreground text-right">
                          {section.schedule.map((s) => `${s.day} ${s.startTime}-${s.endTime}${s.room ? ` (${s.room})` : ''}`).join(', ')}
                        </span>
                      </div>
                      <div className="flex flex-wrap justify-between items-center gap-2 pt-2">
                        <span className="text-zinc-400">Join Code</span>
                        <div className="flex items-center gap-2">
                          <span className="font-mono bg-zinc-200 dark:bg-zinc-800 px-2 py-1 text-foreground">{section.enrollmentCode}</span>
                          <button
                            onClick={(e) => { e.stopPropagation(); handleCopy(section.enrollmentCode!, section.id) }}
                            className="inline-flex min-h-11 min-w-11 items-center justify-center p-1 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-500 transition-colors md:min-h-0 md:min-w-0"
                            title="Copy Code"
                          >
                            {copiedId === section.id ? <span className="text-[10px] text-maroon dark:text-golden font-bold">COPIED</span> : <Copy className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="flex gap-2 mt-auto">
                      <Button
                        variant="default"
                        size="sm"
                        className="flex-1 text-[10px] font-bold uppercase tracking-widest rounded-none h-10"
                        asChild
                      >
                        <Link href={`/faculty/sections/${section.id}`}>
                          View
                        </Link>
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="flex-1 text-[10px] font-bold uppercase tracking-widest rounded-none h-10"
                        asChild
                      >
                        <Link href={`/faculty/subjects/${id}/sessions?sectionId=${section.id}`}>
                          <CalendarDays className="w-3 h-3 mr-1" />
                          Sessions
                        </Link>
                      </Button>
                    </div>
                    <div className="mt-3 border-t border-zinc-200/80 pt-3 dark:border-zinc-800">
                      <p className="mb-2 text-[10px] font-bold uppercase tracking-widest text-zinc-500 dark:text-zinc-400">
                        Attendance report
                      </p>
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
        canManage={canManageCatalog}
        onClose={() => router.push('/faculty/subjects?view=archived')}
        onRestored={() => setReloadKey((key) => key + 1)}
        onDeleted={() => router.replace('/faculty/subjects')}
      />
      {editOpen && subject ? (
        <EditSubjectDialog
          subject={subject}
          onClose={() => setEditOpen(false)}
          onSaved={(updated) => {
            setEditOpen(false)
            setSubject(updated)
          }}
        />
      ) : null}
    </div>
  )
}
