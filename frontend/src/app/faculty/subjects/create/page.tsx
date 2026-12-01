'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { BookOpen, Plus } from 'lucide-react'
import { api, requestUserLogout } from '@/lib/api-client'
import { describeMutationError, useRunMutation } from '@/lib/run-mutation'
import type { Subject, User } from '@polycheck/shared'
import { SubjectCatalogBrowser, useSubjectCatalog } from '@/components/subjects/SubjectCatalogBrowser'
import { PageHeader } from '@/components/list/ListParts'
import { Sidebar } from '@/components/layout/sidebar'
import { useScheduleMode } from '@/lib/hooks/use-schedule-mode'
import { ManagedByOffice } from '@/components/schedules/ManagedByOffice'
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { signedInAs, isStaff } from '@/lib/signed-in'
import { PageLoading } from '@/components/layout/PageLoading'

type Tab = 'catalog' | 'new'

const TABS: ReadonlyArray<readonly [Tab, string]> = [
  ['catalog', 'From catalog'],
  ['new', 'Create new'],
]

/** Codes are compared the way the server compares them: ignoring capitals and extra spaces. */
const comparableCode = (code: string) => code.trim().replace(/\s+/g, ' ').toLowerCase()

function CreateSubjectContent() {
  const router = useRouter()
  const [user, setUser] = useState<User | null>(signedInAs<User>(isStaff))
  const isTeacher = user?.role === 'teacher'
  const adminManaged = useScheduleMode(isTeacher)

  const [tab, setTab] = useState<Tab>('catalog')
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [description, setDescription] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const { run, isPending } = useRunMutation()
  const submitting = isPending('create')

  // Catalog-first (W5/D-A): a professor looks there before inventing a subject. A catalog that does not
  // load never blocks the form.
  const catalog = useSubjectCatalog(isTeacher)

  useEffect(() => {
    const cu = api.getCurrentUser()
    if (!cu || (cu.role !== 'teacher' && cu.role !== 'super_admin')) {
      router.push('/')
      return
    }
    setUser(cu)
  }, [router])

  if (!user) return <PageLoading />

  const typedCode = comparableCode(code)
  const existing: Subject | undefined = typedCode
    ? catalog.subjects.find((subject) => comparableCode(subject.code) === typedCode)
    : undefined
  const showForm = !isTeacher || tab === 'new'

  // A search that found nothing starts the new subject: with digits it was probably the code.
  const createFrom = (query: string) => {
    if (/\d/.test(query)) setCode(query)
    else setName(query)
    setTab('new')
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name || !code) return
    setFormError(null)
    await run(
      'create',
      () => api.createSubject({ name, code, description: description || undefined }),
      {
        errorTitle: 'Could not create subject',
        onError: (error) => {
          setFormError(describeMutationError(error, 'Unable to create the subject. Please check the details.'))
        },
        onSuccess: (subject) => {
          router.push(`/faculty/subjects/${subject.id}`)
        },
      },
    )
  }

  const handleLogout = () => {
    void requestUserLogout().then((outcome) => {
      if (outcome.loggedOut) router.push('/')
    })
  }

  if (adminManaged) {
    return (
      <div className="min-h-screen flex flex-col md:flex-row bg-zinc-50 dark:bg-brand-black">
        <Sidebar user={user} onLogout={handleLogout} backHref="/faculty/subjects" backLabel="Back to Subjects" />
        <main className="min-w-0 flex-1 p-4 sm:p-8">
          <div className="mx-auto max-w-2xl">
            <ManagedByOffice />
          </div>
        </main>
      </div>
    )
  }

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-zinc-50 dark:bg-brand-black">
      <Sidebar user={user} onLogout={handleLogout} backHref="/faculty/subjects" backLabel="Back to Subjects" />

      <main className="min-w-0 flex-1">
        <div className="page-shell">
          <PageHeader
            back={{ href: '/faculty/subjects', label: 'Subjects' }}
            title={isTeacher ? 'Add a subject' : 'New Subject'}
          />
          {isTeacher ? (
            <>
              <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">
                Pick a subject from the catalog and add your section. Create one only if it is not there.
              </p>
              <div role="tablist" aria-label="How to add the subject" className="mt-6 mb-5 flex border-b border-zinc-200 dark:border-zinc-800">
                {TABS.map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    role="tab"
                    id={`subject-tab-${value}`}
                    aria-selected={tab === value}
                    aria-controls={`subject-panel-${value}`}
                    onClick={() => setTab(value)}
                    className={`-mb-px min-h-11 border-b-2 px-4 text-xs font-bold uppercase tracking-widest transition-colors ${
                      tab === value
                        ? 'border-maroon text-maroon dark:border-golden dark:text-golden'
                        : 'border-transparent text-zinc-500 hover:text-maroon dark:hover:text-golden'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div className="mb-6" />
          )}

          {/* Kept mounted, so a search or half-typed form survives switching tabs. */}
          {isTeacher ? (
            <div id="subject-panel-catalog" role="tabpanel" aria-labelledby="subject-tab-catalog" hidden={tab !== 'catalog'}>
              <SubjectCatalogBrowser
                idPrefix="catalog"
                subjects={catalog.subjects}
                state={catalog.state}
                onRetry={catalog.retry}
                renderAction={(subject) => (
                  <Button variant="outline" size="sm" asChild className="min-h-11 rounded-none sm:min-h-9">
                    <Link
                      href={`/faculty/sections/create?subjectId=${subject.id}`}
                      aria-label={`Add section for ${subject.code} ${subject.name}`}
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add section
                    </Link>
                  </Button>
                )}
                renderNotFound={(query) => (
                  <Button size="sm" className="rounded-none" onClick={() => createFrom(query)}>
                    Create it as a new subject
                  </Button>
                )}
              />
            </div>
          ) : null}

          <div
            id="subject-panel-new"
            hidden={!showForm}
            {...(isTeacher ? { role: 'tabpanel', 'aria-labelledby': 'subject-tab-new' } : {})}
          >
          <form onSubmit={handleSubmit} className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-zinc-800 dark:text-zinc-100">
                  <BookOpen className="w-5 h-5 text-maroon" />
                  Subject Details
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-5">
                {isTeacher ? (
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    You can use it right away. Other professors see it after the administrator approves it.
                  </p>
                ) : null}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="name">Subject Name</Label>
                    <Input
                      id="name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      required
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="code">Code</Label>
                    <Input
                      id="code"
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                      placeholder="e.g. CCIS 3104"
                      required
                    />
                  </div>
                </div>
                {existing ? (
                  <div role="status" className="flex flex-wrap items-center justify-between gap-2 border border-maroon/40 p-3 text-sm text-zinc-700 dark:border-golden/40 dark:text-zinc-200">
                    <p className="min-w-0">
                      <span className="font-bold">{existing.code}</span> is already in the catalog: {existing.name}
                    </p>
                    <Button variant="outline" size="sm" asChild className="rounded-none">
                      <Link href={`/faculty/sections/create?subjectId=${existing.id}`}>Add a section instead</Link>
                    </Button>
                  </div>
                ) : null}

                <div className="space-y-2">
                  <Label htmlFor="description">Description (optional)</Label>
                  <textarea
                    id="description"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Brief description of the subject..."
                    className="flex min-h-[100px] w-full rounded-none border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/30 focus-visible:border-maroon resize-y"
                  />
                </div>
              </CardContent>
            </Card>

            {formError ? (
              <div role="alert" className="border-l-4 border-red-500 bg-red-50 px-4 py-3 text-sm text-red-800 dark:bg-red-950/30 dark:text-red-300">
                {formError}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" variant="default" disabled={submitting || Boolean(existing)}>
                {submitting ? 'Creating…' : 'Create Subject'}
              </Button>
              <Button variant="ghost" asChild>
                <Link href="/faculty/subjects">Cancel</Link>
              </Button>
            </div>
          </form>
          </div>
        </div>
      </main>
    </div>
  )
}

export default function CreateSubjectPage() {
  return <CreateSubjectContent />
}
