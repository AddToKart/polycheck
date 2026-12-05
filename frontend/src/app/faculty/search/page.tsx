'use client'

import { Suspense, useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { api, requestUserLogout } from '@/lib/api-client'
import { describeMutationError } from '@/lib/run-mutation'
import { createLatestRequestGuard, runLatest } from '@/lib/latest-request'
import type { User, Student, Subject, Section, Session } from '@polycheck/shared'
import { formatDisplayDate, formatSectionHeading, formatTimeRange } from '@polycheck/shared/utils'
import { PageHeader } from '@/components/list/ListParts'
import { Sidebar } from '@/components/layout/sidebar'
import { CodeTile, DateTile, EmptyState, LiveDot, Monogram } from '@/components/visual/visual'
import { Input } from '@/components/ui/input'
import { Search, Users, BookOpen, CalendarCheck, GraduationCap, X } from 'lucide-react'
import { signedInAs, isStaff } from '@/lib/signed-in'
import { PageLoading } from '@/components/layout/PageLoading'
import { useRemembered } from '@/lib/remembered'
import { replaceAddress } from '@/lib/hooks/use-url-filters'

type SearchResult = {
  students: Student[]
  sections: Section[]
  sessions: Session[]
}

const EMPTY_RESULTS: SearchResult = { students: [], sections: [], sessions: [] }
const SEARCH_DEBOUNCE_MS = 300

function SearchPageInner() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const initialQ = searchParams.get('q') ?? ''

  const [user, setUser] = useState<User | null>(signedInAs<User>(isStaff))
  const [query, setQuery] = useState(initialQ)
  const [results, setResults] = useState<SearchResult>(EMPTY_RESULTS)
  const [searched, setSearched] = useState(false)
  const [subjects, setSubjects] = useRemembered<Subject[]>('search:subjects', [])
  const [searchError, setSearchError] = useState<string | null>(null)
  const [subjectsError, setSubjectsError] = useState<string | null>(null)
  const [subjectsRetry, setSubjectsRetry] = useState(0)

  // Monotonic request guard: a slow response for an older query must never
  // overwrite the results of the query the user typed last.
  const searchGuardRef = useRef(createLatestRequestGuard())
  const debounceRef = useRef<number | undefined>(undefined)
  const committedQueryRef = useRef('')

  useEffect(() => {
    const cu = api.getCurrentUser()
    if (!cu || (cu.role !== 'teacher' && cu.role !== 'super_admin')) { router.push('/'); return }
    setUser(cu)
  }, [router])

  useEffect(() => {
    let active = true
    setSubjectsError(null)
    const fn = async () => {
      try {
        const s = await api.getSubjects()
        if (active) setSubjects(s)
      } catch (error) {
        if (active) {
          setSubjectsError(describeMutationError(error, 'Subject names could not be loaded.'))
        }
      }
    }
    void fn()
    return () => { active = false }
  }, [subjectsRetry, setSubjects])

  const runSearch = useCallback(async (raw: string) => {
    const term = raw.trim()
    if (!term) {
      searchGuardRef.current.invalidate()
      setResults(EMPTY_RESULTS)
      setSearched(false)
      setSearchError(null)
      return
    }
    const { stale, result, error } = await runLatest(searchGuardRef.current, () => api.search(term))
    if (stale) return
    if (error) {
      setSearchError(describeMutationError(error, 'Search failed. Please try again.'))
      return
    }
    if (!result) return
    setResults(result)
    setSearched(true)
    setSearchError(null)
    committedQueryRef.current = term
    replaceAddress(router, `/faculty/search?q=${encodeURIComponent(term)}`)
  }, [router])

  // URL-driven searches (deep links, back/forward) run immediately; the
  // committed-query ref keeps our own `router.replace` from re-querying.
  useEffect(() => {
    if (!initialQ) return
    if (committedQueryRef.current === initialQ) return
    setQuery(initialQ)
    committedQueryRef.current = initialQ
    void runSearch(initialQ)
  }, [initialQ, runSearch])

  useEffect(() => () => {
    clearTimeout(debounceRef.current)
  }, [])

  const handleSearch = (value: string) => {
    setQuery(value)
    clearTimeout(debounceRef.current)
    if (!value.trim()) {
      // Invalidate any in-flight response so it cannot repopulate the list.
      searchGuardRef.current.invalidate()
      setResults(EMPTY_RESULTS)
      setSearched(false)
      setSearchError(null)
      return
    }
    // The server needs two characters; one would only come back as an error.
    if (value.trim().length < 2) return
    debounceRef.current = window.setTimeout(() => {
      debounceRef.current = undefined
      void runSearch(value)
    }, SEARCH_DEBOUNCE_MS)
  }

  const totalResults = results.students.length + results.sections.length + results.sessions.length

  const handleLogout = () => {
    void requestUserLogout().then((outcome) => {
      if (outcome.loggedOut) router.push('/')
    })
  }

  if (!user) return <PageLoading />

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-zinc-50 dark:bg-brand-black">
      <Sidebar user={user} onLogout={handleLogout} />

      <main className="min-w-0 flex-1">
        <div className="page-shell">
          <PageHeader title="Global Search" description="Find a student, subject, section or class meeting." />
          <div className="mb-6">
            <div className="relative">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-zinc-400" />
              <Input
                id="global-search-input"
                value={query}
                onChange={(e) => handleSearch(e.target.value)}
                placeholder="Search students, subjects, sections, sessions…"
                className="pl-12 pr-10 h-12 rounded-none border-zinc-300 dark:border-zinc-700 focus-visible:ring-maroon/30 focus-visible:border-maroon"
                autoFocus
              />
              {query && (
                <button
                  onClick={() => handleSearch('')}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-foreground"
                  aria-label="Clear search"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {/* Results summary */}
          {searchError ? (
            <div
              role="alert"
              className="mb-6 flex flex-wrap items-center justify-between gap-3 border-l-4 border-red-500 bg-red-50 px-4 py-3 text-sm text-red-800 dark:bg-red-950/30 dark:text-red-300"
            >
              <p>{searchError}</p>
              <button
                type="button"
                className="text-xs font-bold uppercase tracking-wider underline"
                onClick={() => void runSearch(query)}
              >
                Retry
              </button>
            </div>
          ) : null}
          {subjectsError ? (
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-l-4 border-amber-500 bg-amber-50 px-4 py-3 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
              <p>{subjectsError}</p>
              <button
                type="button"
                className="text-xs font-bold uppercase tracking-wider underline"
                onClick={() => setSubjectsRetry((key) => key + 1)}
              >
                Retry
              </button>
            </div>
          ) : null}
          {searched && query && (
            <p className="text-xs font-bold uppercase tracking-wider text-zinc-400 mb-6">
              {totalResults === 0 ? `No results for "${query}"` : `${totalResults} result${totalResults !== 1 ? 's' : ''} for "${query}"`}
            </p>
          )}

          {!searched && (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {[
                { icon: <Users />, title: 'Students', how: 'Type a name or a student number.' },
                { icon: <BookOpen />, title: 'Subjects', how: 'Type a subject name or its code.' },
                { icon: <GraduationCap />, title: 'Sections', how: 'Type a section, course or room.' },
                { icon: <CalendarCheck />, title: 'Class meetings', how: 'Type a subject or a date.' },
              ].map((tip, index) => (
                <div
                  key={tip.title}
                  className="reveal flex items-center gap-3 border border-t-[3px] border-zinc-200 border-t-maroon bg-white p-4 dark:border-zinc-800 dark:border-t-golden/60 dark:bg-zinc-900"
                  style={{ '--reveal-index': index } as CSSProperties}
                >
                  <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center bg-maroon text-golden [&_svg]:h-5 [&_svg]:w-5">
                    {tip.icon}
                  </span>
                  <span className="min-w-0">
                    <span className="block font-heading text-base font-bold">{tip.title}</span>
                    <span className="block text-xs text-zinc-600 dark:text-zinc-400">{tip.how}</span>
                  </span>
                </div>
              ))}
              <p className="col-span-full pt-2 text-center text-sm text-zinc-500">
                Start typing to search across students, subjects, sections, and sessions.
              </p>
            </div>
          )}

          {/* Students */}
          {results.students.length > 0 && (
            <section className="mb-8">
              <div className="flex items-center gap-2 mb-3 pb-2 border-b border-zinc-200 dark:border-zinc-800">
                <Users className="w-4 h-4 text-maroon dark:text-golden" />
                <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-500">Students ({results.students.length})</h2>
              </div>
              <div className="space-y-1">
                {results.students.map((s) => (
                  <Link
                    key={s.id}
                    href={`/faculty/students/${s.id}`}
                    className="lift-row flex items-center gap-4 p-3 bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 hover:border-maroon/30 dark:hover:border-golden/30 transition-colors group"
                  >
                    <Monogram name={s.fullName} />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-foreground group-hover:text-maroon dark:group-hover:text-golden transition-colors truncate">{s.fullName}</p>
                      <p className="break-words text-xs text-zinc-400">{s.studentId} · {s.program}</p>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {/* Sections */}
          {results.sections.length > 0 && (
            <section className="mb-8">
              <div className="flex items-center gap-2 mb-3 pb-2 border-b border-zinc-200 dark:border-zinc-800">
                <BookOpen className="w-4 h-4 text-maroon dark:text-golden" />
                <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-500">Sections ({results.sections.length})</h2>
              </div>
              <div className="space-y-1">
                {results.sections.map((sec) => {
                  const subj = subjects.find(s => s.id === sec.subjectId)
                  return (
                    <Link
                      key={sec.id}
                      href={`/faculty/sections/${sec.id}`}
                      className="lift-row flex items-center gap-4 p-3 bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 hover:border-maroon/30 dark:hover:border-golden/30 transition-colors group"
                    >
                      <CodeTile code={subj?.code ?? '—'} />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold text-foreground group-hover:text-maroon dark:group-hover:text-golden transition-colors truncate">
                          {subj?.name ?? 'Unknown Subject'}
                        </p>
                        <p className="break-words text-xs text-zinc-400">
                          {subj?.code} · {formatSectionHeading(sec)}{sec.room ? ` · ${sec.room}` : ''}
                        </p>
                      </div>
                    </Link>
                  )
                })}
              </div>
            </section>
          )}

          {/* Sessions */}
          {results.sessions.length > 0 && (
            <section className="mb-8">
              <div className="flex items-center gap-2 mb-3 pb-2 border-b border-zinc-200 dark:border-zinc-800">
                <CalendarCheck className="w-4 h-4 text-maroon dark:text-golden" />
                <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-500">Sessions ({results.sessions.length})</h2>
              </div>
              <div className="space-y-1">
                {results.sessions.map((sess) => (
                  <Link
                    key={sess.id}
                    href={`/faculty/sessions/${sess.id}`}
                    className="lift-row flex items-center gap-4 p-3 bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 hover:border-maroon/30 dark:hover:border-golden/30 transition-colors group"
                  >
                    <DateTile date={sess.date} />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-foreground group-hover:text-maroon dark:group-hover:text-golden transition-colors truncate">
                        {sess.subjectName}
                      </p>
                      <p className="break-words text-xs text-zinc-400">
                        {formatDisplayDate(sess.date)} · {formatTimeRange(sess.startTime, sess.endTime)}{sess.room ? ` · ${sess.room}` : ''}
                        {sess.isActive && (
                          <span className="ml-2 inline-flex items-center gap-1 text-xs font-bold text-green-600 dark:text-green-400 uppercase tracking-wider">
                            <LiveDot />
                            Active
                          </span>
                        )}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {searched && totalResults === 0 && query && (
            <EmptyState icon={<Search />} title="No results found" message="Try a different name, student ID, subject code, or date." />
          )}
        </div>
      </main>
    </div>
  )
}

export default function SearchPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <SearchPageInner />
    </Suspense>
  )
}
