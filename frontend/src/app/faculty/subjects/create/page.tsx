'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { ArrowRight, BookOpen, Search } from 'lucide-react'
import { api, requestUserLogout } from '@/lib/api-client'
import { describeMutationError, useRunMutation } from '@/lib/run-mutation'
import type { Subject, User } from '@polycheck/shared'
import { Sidebar } from '@/components/layout/sidebar'
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

const CATALOG_DEBOUNCE_MS = 300

function CreateSubjectContent() {
  const router = useRouter()
  const [user, setUser] = useState<User | null>(null)

  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [description, setDescription] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const { run, isPending } = useRunMutation()
  const submitting = isPending('create')

  // Catalog-first (W5/D-A): search the institution catalog before inventing a
  // subject. Failures degrade to the manual form and never block it.
  const [catalogInput, setCatalogInput] = useState('')
  const [catalogQuery, setCatalogQuery] = useState('')
  const [catalog, setCatalog] = useState<Subject[]>([])
  const [catalogState, setCatalogState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [catalogRetry, setCatalogRetry] = useState(0)

  useEffect(() => {
    const cu = api.getCurrentUser()
    if (!cu || (cu.role !== 'teacher' && cu.role !== 'super_admin')) {
      router.push('/')
      return
    }
    setUser(cu)
  }, [router])

  useEffect(() => {
    const timer = window.setTimeout(() => setCatalogQuery(catalogInput), CATALOG_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [catalogInput])

  useEffect(() => {
    let active = true
    setCatalogState('loading')
    api
      .getSubjectCatalog(catalogQuery || undefined)
      .then((list) => {
        if (active) {
          setCatalog(list)
          setCatalogState('ready')
        }
      })
      .catch(() => {
        if (active) setCatalogState('error')
      })
    return () => {
      active = false
    }
  }, [catalogQuery, catalogRetry])

  if (!user) return null

  const isTeacher = user.role === 'teacher'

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

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-zinc-50 dark:bg-brand-black">
      <Sidebar user={user} onLogout={handleLogout} backHref="/faculty/subjects" backLabel="Back to Subjects" />

      <main className="flex-1 overflow-y-auto">
        <div className="p-8 max-w-3xl mx-auto">
          <h1 className="text-3xl font-heading font-bold text-maroon dark:text-white mb-8">
            {isTeacher ? 'Create Subject' : 'New Subject'}
          </h1>

          {isTeacher ? (
            <Card className="mb-6 border-l-4 border-l-golden">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-zinc-800 dark:text-zinc-100">
                  <Search className="w-5 h-5 text-maroon dark:text-golden" />
                  Already in the catalog?
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Subjects are managed by the institution. Pick one from the catalog to add your own
                  section for it.
                </p>
                <Input
                  id="catalog-search"
                  type="search"
                  value={catalogInput}
                  onChange={(event) => setCatalogInput(event.target.value)}
                  placeholder="Search by name or code"
                  className="rounded-none"
                  aria-label="Search the subject catalog"
                />
                {catalogState === 'loading' ? (
                  <p className="text-xs text-zinc-500 dark:text-zinc-400" aria-live="polite">
                    Searching the catalog…
                  </p>
                ) : catalogState === 'error' ? (
                  <p className="text-xs text-zinc-500 dark:text-zinc-400" aria-live="polite">
                    The catalog could not be loaded.{' '}
                    <button
                      type="button"
                      className="font-bold underline"
                      onClick={() => setCatalogRetry((key) => key + 1)}
                    >
                      Try again
                    </button>
                  </p>
                ) : catalog.length === 0 ? (
                  <p className="text-xs text-zinc-500 dark:text-zinc-400" aria-live="polite">
                    {catalogQuery
                      ? 'No subject matches that search — create it below.'
                      : 'The catalog is empty — create the first subject below.'}
                  </p>
                ) : (
                  <ul className="divide-y divide-zinc-100 dark:divide-zinc-800 border border-zinc-200 dark:border-zinc-700">
                    {catalog.map((subject) => (
                      <li key={subject.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                        <div className="min-w-0 flex-1 basis-48">
                          <p className="truncate text-sm font-bold text-zinc-800 dark:text-zinc-200">
                            {subject.name}
                          </p>
                          <p className="font-mono text-xs text-zinc-500 dark:text-zinc-400">{subject.code}</p>
                        </div>
                        <Button variant="outline" size="sm" asChild className="rounded-none">
                          <Link href={`/faculty/sections/create?subjectId=${subject.id}`}>
                            Use this subject — Add section
                            <ArrowRight className="ml-1 h-3.5 w-3.5" />
                          </Link>
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          ) : null}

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
                    Not in the list? Create it — the super admin will review.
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
              <Button type="submit" variant="default" disabled={submitting}>
                {submitting ? 'Creating…' : 'Create Subject'}
              </Button>
              <Button variant="ghost" asChild>
                <Link href="/faculty/subjects">Cancel</Link>
              </Button>
            </div>
          </form>
        </div>
      </main>
    </div>
  )
}

export default function CreateSubjectPage() {
  return <CreateSubjectContent />
}
