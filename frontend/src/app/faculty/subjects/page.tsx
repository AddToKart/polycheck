'use client'

import { Suspense, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { Section } from '@polycheck/shared'
import Link from 'next/link'
import { Plus, ArrowRight } from 'lucide-react'

const SUBJECTS_PAGE_SIZE = 9
import { api, requestUserLogout } from '@/lib/api-client'
import type { User, Subject } from '@polycheck/shared'
import { Sidebar } from '@/components/layout/sidebar'
import { useScheduleMode } from '@/lib/hooks/use-schedule-mode'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { PaginationBar } from '@/components/ui/pagination-bar'
import { FilterToolbar } from '@/components/list/FilterToolbar'
import { ResultsBar, StatusTabs } from '@/components/list/ListParts'
import { sectionInTerm, type FilterDefinition } from '@/lib/list-filters'
import { listTerms } from '@polycheck/shared/utils'
import { ArchivedSubjectDialog } from '@/components/subjects/ArchivedSubjectDialog'
import { ApproveSubjectButton } from '@/components/subjects/ApproveSubjectButton'
import { useUrlFilters } from '@/lib/hooks/use-url-filters'
import { matchesQuery } from '@/lib/list-search'
import { archiveEvidencePurgeAt, courseShortLabel } from '@polycheck/shared'

const FILTER_SCHEMA = {
  view: { defaultValue: '', allowed: ['waiting', 'archived'] },
  q: { defaultValue: '' },
  course: { defaultValue: '' },
  sort: { defaultValue: '', allowed: ['name', 'newest'] },
  term: { defaultValue: '' },
  professorId: { defaultValue: '' },
} as const

/**
 * W4 admin payload: super-admin subject rows carry `createdBy` so a subject a
 * teacher created outside the catalog can be flagged for review. Teachers and
 * students never receive the field.
 */
interface SubjectWithCreator extends Subject {
  createdBy?: { id: string; fullName: string } | null
}

function daysUntilErasure(archivedAt: string, now = Date.now()) {
  return Math.max(0, Math.ceil((archiveEvidencePurgeAt(archivedAt).getTime() - now) / 86_400_000))
}

function SubjectsContent() {
  const router = useRouter()
  const filters = useUrlFilters(FILTER_SCHEMA)
  const { view, q, course, sort, term, professorId } = filters.values
  const showArchived = view === 'archived'
  const [archivedSubjects, setArchivedSubjects] = useState<Subject[]>([])
  const [openArchived, setOpenArchived] = useState<Subject | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [user, setUser] = useState<User | null>(null)
  const adminManaged = useScheduleMode(user?.role === 'teacher')
  const [subjects, setSubjects] = useState<Subject[]>([])
  const [sectionCounts, setSectionCounts] = useState<Record<string, number>>({})
  const [allSections, setAllSections] = useState<Section[]>([])
  const [sectionCourses, setSectionCourses] = useState<Record<string, string[]>>({})

  useEffect(() => {
    const init = async () => {
      const cu = api.getCurrentUser()
      if (!cu || (cu.role !== 'teacher' && cu.role !== 'super_admin')) {
        router.push('/')
        return
      }
      setUser(cu)
      const allSections = await api.getSections()
      setAllSections(allSections)
      const counts: Record<string, number> = {}
      const courses: Record<string, Set<string>> = {}
      for (const sec of allSections) {
        counts[sec.subjectId] = (counts[sec.subjectId] || 0) + 1
        const course = sec.course?.trim()
        if (course) (courses[sec.subjectId] ??= new Set()).add(course)
      }
      setSectionCounts(counts)
      setSectionCourses(
        Object.fromEntries(
          Object.entries(courses).map(([subjectId, set]) => [subjectId, [...set].sort()]),
        ),
      )
      const [current, archived] = await Promise.all([
        api.getSubjects(),
        // A failure here (or an older server) must not hide the current subjects.
        api.getArchivedSubjects().catch(() => []),
      ])
      setSubjects(current)
      setArchivedSubjects(archived.filter((subject) => subject.archivedAt))
    }
    init()
  }, [router, reloadKey])

  const [page, setPage] = useState(1)
  useEffect(() => {
    setPage(1)
  }, [view, q, course, sort, term, professorId])

  // Added by a professor and not yet shared with everyone.
  const waitingSubjects = useMemo(() => subjects.filter((subject) => subject.approvedAt === null), [subjects])
  const listed = showArchived ? archivedSubjects : view === 'waiting' ? waitingSubjects : subjects
  const visible = useMemo(() => {
    // Term and professor describe a subject's sections.
    const taught = new Set(
      allSections
        .filter(
          (section) =>
            (!term || sectionInTerm(section.semester, term)) && (!professorId || section.teacherId === professorId),
        )
        .map((section) => section.subjectId),
    )
    const matched = listed.filter(
      (subject) =>
        matchesQuery(q, [subject.name, subject.code, subject.description]) &&
        (!course || (sectionCourses[subject.id] ?? []).includes(course)) &&
        ((!term && !professorId) || showArchived || taught.has(subject.id)),
    )
    if (sort === 'name') return [...matched].sort((a, b) => a.name.localeCompare(b.name))
    if (sort === 'newest') return [...matched].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    return matched
  }, [listed, q, course, sort, sectionCourses, allSections, term, professorId, showArchived])
  const courseOptions = useMemo(
    () =>
      [...new Set(Object.values(sectionCourses).flat())]
        .sort()
        .map((code) => ({ value: code, label: courseShortLabel(code) || code })),
    [sectionCourses],
  )
  // This list starts on every term, so a subject without a class yet is never hidden.
  const definitions: FilterDefinition[] = showArchived
    ? []
    : [
        {
          kind: 'select',
          id: 'subject-term',
          label: 'Term',
          main: true,
          value: term,
          allLabel: 'All terms',
          options: listTerms(allSections.map((section) => section.semester)).map((item) => ({
            value: item.key,
            label: item.label,
          })),
          onChange: (value) => filters.setFilter('term', value),
        },
        {
          kind: 'select',
          id: 'subject-course',
          label: 'Course',
          main: true,
          value: course,
          allLabel: 'All courses',
          options: courseOptions,
          onChange: (value) => filters.setFilter('course', value),
        },
        ...(user?.role === 'super_admin'
          ? [
              {
                kind: 'select' as const,
                id: 'subject-professor',
                label: 'Professor',
                main: true,
                value: professorId,
                allLabel: 'All professors',
                options: [
                  ...new Map(
                    allSections.map((section) => [section.teacherId, { value: section.teacherId, label: section.teacherName }]),
                  ).values(),
                ].sort((left, right) => left.label.localeCompare(right.label)),
                onChange: (value: string) => filters.setFilter('professorId', value),
              },
            ]
          : []),
      ]
  const clearFilters = () => filters.setFilters({ q: '', course: '', sort: '', term: '', professorId: '' })

  const totalPages = Math.max(1, Math.ceil(visible.length / SUBJECTS_PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const pagedSubjects = useMemo(
    () => visible.slice((safePage - 1) * SUBJECTS_PAGE_SIZE, safePage * SUBJECTS_PAGE_SIZE),
    [visible, safePage]
  )

  if (!user) return null

  const isSuper = user.role === 'super_admin'

  const handleLogout = () => {
    void requestUserLogout().then((outcome) => {
      if (outcome.loggedOut) router.push('/')
    })
  }

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-background selection:bg-golden selection:text-maroon">
      <Sidebar user={user} onLogout={handleLogout} />

      <main className="flex-1 overflow-y-auto">
        <div className="p-8 md:p-12 max-w-6xl mx-auto">
          {/* Header */}
          <div className="flex flex-col md:flex-row items-start md:items-end justify-between mb-12 border-b border-zinc-200 dark:border-zinc-800 pb-8">
            <div>
              <p className="text-xs font-bold text-zinc-400 uppercase tracking-wider mb-3">
                {isSuper ? 'Global Directory' : 'Faculty Management'}
              </p>
              <h1 className="text-4xl md:text-5xl font-heading font-bold text-foreground tracking-tight">
                {isSuper ? 'All Subjects' : 'My Subjects'}
              </h1>
              <p className="text-sm font-medium text-zinc-500 mt-4 uppercase tracking-widest">
                {subjects.length} Subject{subjects.length !== 1 ? 's' : ''}
              </p>
            </div>
            <div className="mt-6 md:mt-0">
              {isSuper ? (
                <Button asChild className="rounded-none bg-maroon text-white hover:bg-maroon-dark uppercase tracking-widest font-bold text-xs h-12 px-6">
                  <Link href="/faculty/subjects/create">
                    <Plus className="w-4 h-4 mr-2" />
                    New Subject
                  </Link>
                </Button>
              ) : adminManaged ? (
                <p className="max-w-xs text-sm text-zinc-600 dark:text-zinc-400">Your classes come from your administrator.</p>
              ) : (
                <Button asChild className="rounded-none bg-maroon text-white hover:bg-maroon-dark uppercase tracking-widest font-bold text-xs h-12 px-6">
                  <Link href="/faculty/subjects/create">
                    <Plus className="w-4 h-4 mr-2" />
                    Add subject
                  </Link>
                </Button>
              )}
            </div>
          </div>

          <StatusTabs
            label="Show"
            className="mb-3"
            value={view}
            onChange={(value) => filters.setFilter('view', value)}
            tabs={[
              { value: '', label: 'Current', count: subjects.length },
              { value: 'waiting', label: 'Waiting for approval', count: waitingSubjects.length },
              { value: 'archived', label: 'Archived', count: archivedSubjects.length },
            ]}
          />
          <FilterToolbar
            label="Subject filters"
            search={{
              id: 'subject-search',
              value: q,
              onChange: (value) => filters.setFilter('q', value),
              placeholder: 'Name or code',
            }}
            filters={definitions}
            onClearAll={clearFilters}
          />
          <ResultsBar
            shown={visible.length}
            total={listed.length}
            noun="subject"
            sort={{
              id: 'subject-sort',
              value: sort,
              options: [
                { value: '', label: showArchived ? 'Recently archived' : 'Subject code' },
                { value: 'name', label: 'Name (A to Z)' },
                { value: 'newest', label: 'Newest first' },
              ],
              onChange: (value) => filters.setFilter('sort', value),
            }}
          />

          {/* Subjects Grid */}
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {pagedSubjects.map((subject) => {
              const sectionCount = sectionCounts[subject.id] ?? 0
              const courses = sectionCourses[subject.id] ?? []
              const creator = (subject as SubjectWithCreator).createdBy
              const teacherCreated = isSuper && creator && creator.id !== user.id
              return (
              <div
                key={subject.id}
                onClick={() =>
                  subject.archivedAt ? setOpenArchived(subject) : router.push(`/faculty/subjects/${subject.id}`)
                }
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' && event.key !== ' ') return
                  event.preventDefault()
                  if (subject.archivedAt) setOpenArchived(subject)
                  else router.push(`/faculty/subjects/${subject.id}`)
                }}
                role="button"
                tabIndex={0}
                aria-label={subject.archivedAt ? `${subject.name}, archived` : `Open ${subject.name}`}
                className="block group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon dark:focus-visible:ring-golden"
              >
                <Card className="rounded-none border-zinc-300/80 dark:border-zinc-800 border-l-4 border-l-maroon dark:border-l-golden hover:border-maroon dark:hover:border-golden transition-colors bg-zinc-50 dark:bg-zinc-900/50 flex flex-col h-full">
                  <CardHeader className="pb-4 pt-6 px-6">
                    <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
                      <span className="text-xs font-bold uppercase tracking-wider bg-zinc-200 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 px-2 py-1">
                        {subject.code}
                      </span>
                      <span className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                        {subject.archivedAt ? 'Archived' : `${sectionCount} Section${sectionCount !== 1 ? 's' : ''}`}
                      </span>
                    </div>
                    {subject.archivedAt && (
                      <p className="mb-2 text-xs font-bold uppercase tracking-wider text-maroon dark:text-golden">
                        {subject.evidencePurgedAt
                          ? 'Evidence erased, results kept'
                          : `Evidence erased in ${daysUntilErasure(subject.archivedAt)} days`}
                      </p>
                    )}
                    {teacherCreated && creator && (
                      <p className="mb-2 text-xs font-bold uppercase tracking-wider text-maroon dark:text-golden">
                        Added by {creator.fullName}
                      </p>
                    )}
                    {!subject.archivedAt && subject.approvedAt === null && (
                      <div className="mb-3 space-y-2">
                        <p className="inline-block bg-golden px-2 py-0.5 text-xs font-bold uppercase tracking-wider text-maroon-dark">
                          Waiting for approval
                        </p>
                        {isSuper ? (
                          <div>
                            <ApproveSubjectButton
                              subject={subject}
                              onApproved={() => setReloadKey((key) => key + 1)}
                              className="rounded-none"
                            />
                          </div>
                        ) : (
                          <p className="text-xs text-zinc-500 dark:text-zinc-400">
                            You can use it now. Other professors see it once the administrator approves it.
                          </p>
                        )}
                      </div>
                    )}
                    {courses.length > 0 && (
                      <p className="mb-2 text-xs font-bold uppercase tracking-wider text-zinc-400">
                        Courses: {courses.join(', ')}
                      </p>
                    )}
                    <CardTitle className="text-xl font-heading font-bold text-foreground group-hover:text-maroon dark:group-hover:text-golden transition-colors line-clamp-2 leading-tight">
                      {subject.name}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="px-6 pb-6 flex-1 flex flex-col">
                    {subject.description && (
                      <p className="text-sm text-zinc-500 dark:text-zinc-400 mb-6 flex-1 leading-relaxed line-clamp-3">
                        {subject.description}
                      </p>
                    )}

                    <div className="mt-auto">
                      <span className="w-full h-10 text-xs font-bold uppercase tracking-widest border border-zinc-300 dark:border-zinc-700 group-hover:bg-maroon group-hover:text-white group-hover:border-maroon dark:group-hover:bg-golden dark:group-hover:text-maroon dark:group-hover:border-golden transition-all flex items-center justify-center gap-2 rounded-none">
                        {subject.archivedAt ? 'Archive options' : 'View Sections'} <ArrowRight className="w-3 h-3" />
                      </span>
                    </div>
                  </CardContent>
                </Card>
              </div>
            )})}

            {view === 'waiting' && waitingSubjects.length === 0 && (
              <p className="col-span-full border border-dashed border-zinc-300 p-12 text-center text-sm text-zinc-500 dark:border-zinc-700">
                No subject is waiting for approval.
              </p>
            )}

            {listed.length > 0 && visible.length === 0 && (
              <p className="col-span-full border border-dashed border-zinc-300 p-12 text-center text-sm text-zinc-500 dark:border-zinc-700">
                No subject matches these filters.
              </p>
            )}

            {showArchived && archivedSubjects.length === 0 && (
              <p className="col-span-full border border-dashed border-zinc-300 p-12 text-center text-sm text-zinc-500 dark:border-zinc-700">
                Nothing is archived. Open a subject to archive it at the end of a semester.
              </p>
            )}

            {!showArchived && view !== 'waiting' && subjects.length === 0 && (
              <div className="col-span-full border border-dashed border-zinc-300 dark:border-zinc-700 p-16 text-center bg-zinc-50/50 dark:bg-zinc-900/20">
                <p className="text-xl font-heading font-bold text-zinc-400 mb-2">NO RECORDS FOUND</p>
                {!isSuper && <p className="text-xs uppercase tracking-widest text-zinc-500">Add a subject to begin monitoring attendance.</p>}
              </div>
            )}
          </div>

          {visible.length > 0 && (
            <PaginationBar
              page={safePage}
              totalPages={totalPages}
              totalItems={visible.length}
              pageSize={SUBJECTS_PAGE_SIZE}
              itemName="subjects"
              onPageChange={setPage}
              showNumbers
              className="mt-6 border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
            />
          )}
        </div>
      </main>
      <ArchivedSubjectDialog
        subject={openArchived}
        canManage={user.role === 'teacher' || user.role === 'super_admin'}
        onClose={() => setOpenArchived(null)}
        onRestored={() => {
          setOpenArchived(null)
          filters.setFilter('view', '')
          setReloadKey((key) => key + 1)
        }}
        onDeleted={() => {
          setOpenArchived(null)
          setReloadKey((key) => key + 1)
        }}
      />
    </div>
  )
}

export default function SubjectsPage() {
  return (
    <Suspense fallback={null}>
      <SubjectsContent />
    </Suspense>
  )
}
