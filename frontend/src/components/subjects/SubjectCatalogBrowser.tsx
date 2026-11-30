'use client'

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Search } from 'lucide-react'
import type { Subject } from '@polycheck/shared'
import { api } from '@/lib/api-client'
import { matchesQuery } from '@/lib/list-search'
import { Input } from '@/components/ui/input'
import { PaginationBar } from '@/components/ui/pagination-bar'

export const CATALOG_PAGE_SIZE = 10

const byCode = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })

export type CatalogState = 'loading' | 'ready' | 'error'

/** The whole catalog, loaded once; searching and paging then happen without waiting on the network. */
export function useSubjectCatalog(enabled = true) {
  const [subjects, setSubjects] = useState<Subject[]>([])
  const [state, setState] = useState<CatalogState>('loading')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    if (!enabled) return
    let active = true
    setState('loading')
    api
      .getSubjectCatalog()
      .then((list) => {
        if (!active) return
        setSubjects([...list].sort((left, right) => byCode.compare(left.code, right.code)))
        setState('ready')
      })
      .catch(() => {
        if (active) setState('error')
      })
    return () => {
      active = false
    }
  }, [enabled, reloadKey])

  const retry = useCallback(() => setReloadKey((key) => key + 1), [])
  return { subjects, state, retry }
}

export function SubjectTags({ subject }: { subject: Subject }) {
  const tags = [subject.mine ? 'Yours' : null, subject.approvedAt === null ? 'Waiting for approval' : null].filter(
    Boolean,
  )
  if (!tags.length) return null
  return (
    <span className="ml-2 inline-flex flex-wrap gap-1 align-middle">
      {tags.map((tag) => (
        <span
          key={tag}
          className="border border-maroon/40 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-maroon dark:border-golden/40 dark:text-golden"
        >
          {tag}
        </span>
      ))}
    </span>
  )
}

const CHIP =
  'inline-flex min-h-11 items-center border px-3 text-[11px] font-bold uppercase tracking-widest transition-colors sm:min-h-9'
const CHIP_ON = 'border-maroon bg-maroon text-white dark:border-golden dark:bg-golden dark:text-maroon-dark'
const CHIP_OFF =
  'border-zinc-300 bg-white text-zinc-600 hover:border-maroon dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300'

interface SubjectCatalogBrowserProps {
  idPrefix: string
  subjects: Subject[]
  state: CatalogState
  onRetry: () => void
  /** The button of one row. */
  renderAction: (subject: Subject) => ReactNode
  /** Offered when a search finds nothing. */
  renderNotFound?: (query: string) => ReactNode
}

/** A searchable, paged table of catalog subjects: code, subject and one button. */
export function SubjectCatalogBrowser({
  idPrefix,
  subjects,
  state,
  onRetry,
  renderAction,
  renderNotFound,
}: SubjectCatalogBrowserProps) {
  const [query, setQuery] = useState('')
  const [onlyMine, setOnlyMine] = useState(false)
  const [page, setPage] = useState(1)

  const mineCount = useMemo(() => subjects.filter((subject) => subject.mine).length, [subjects])
  const matched = useMemo(
    () =>
      subjects.filter((subject) => (!onlyMine || subject.mine) && matchesQuery(query, [subject.code, subject.name])),
    [subjects, query, onlyMine],
  )
  const totalPages = Math.max(1, Math.ceil(matched.length / CATALOG_PAGE_SIZE))
  const currentPage = Math.min(page, totalPages)
  const shown = matched.slice((currentPage - 1) * CATALOG_PAGE_SIZE, currentPage * CATALOG_PAGE_SIZE)

  return (
    <div>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" aria-hidden="true" />
        <Input
          id={`${idPrefix}-search`}
          type="search"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setPage(1)
          }}
          placeholder="Search by code or name"
          aria-label="Search the subject catalog"
          className="rounded-none pl-9"
        />
      </div>

      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Which subjects to show">
        {(
          [
            [false, `All (${subjects.length})`],
            [true, `My subjects (${mineCount})`],
          ] as const
        ).map(([mine, label]) => (
          <button
            key={label}
            type="button"
            aria-pressed={onlyMine === mine}
            onClick={() => {
              setOnlyMine(mine)
              setPage(1)
            }}
            className={`${CHIP} ${onlyMine === mine ? CHIP_ON : CHIP_OFF}`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="mt-3 border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        {state === 'loading' ? (
          <p className="p-8 text-center text-sm text-zinc-500" role="status">
            Loading the catalog…
          </p>
        ) : state === 'error' ? (
          <p className="p-8 text-center text-sm text-zinc-500" role="status">
            The catalog could not be loaded.{' '}
            <button type="button" className="font-bold underline" onClick={onRetry}>
              Try again
            </button>
          </p>
        ) : matched.length === 0 ? (
          <div className="space-y-3 p-8 text-center text-sm text-zinc-500" role="status">
            <p>
              {query.trim()
                ? 'No subject matches that search.'
                : onlyMine
                  ? 'You have not added or taught any catalog subject yet.'
                  : 'The catalog is empty.'}
            </p>
            {query.trim() ? renderNotFound?.(query.trim()) : null}
          </div>
        ) : (
          <table className="w-full table-fixed text-sm">
            <caption className="sr-only">Subjects in the catalog</caption>
            <thead className="max-sm:sr-only">
              <tr className="border-b border-zinc-200 bg-zinc-50 text-left dark:border-zinc-800 dark:bg-zinc-800/50">
                <th className="w-36 px-4 py-2.5 text-[10px] font-bold uppercase tracking-widest text-zinc-500">Code</th>
                <th className="px-4 py-2.5 text-[10px] font-bold uppercase tracking-widest text-zinc-500">Subject</th>
                <th className="w-48 px-4 py-2.5">
                  <span className="sr-only">Action</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((subject) => (
                <tr
                  key={subject.id}
                  className="border-b border-zinc-100 last:border-b-0 hover:bg-zinc-50 max-sm:block max-sm:px-4 max-sm:py-3 dark:border-zinc-800 dark:hover:bg-zinc-800/50"
                >
                  <td className="break-words px-4 py-3 align-middle font-mono text-xs font-bold text-maroon max-sm:block max-sm:p-0 dark:text-golden">
                    {subject.code}
                  </td>
                  <td className="break-words px-4 py-3 align-middle font-medium text-zinc-800 max-sm:block max-sm:p-0 max-sm:pt-1 dark:text-zinc-200">
                    {subject.name}
                    <SubjectTags subject={subject} />
                  </td>
                  <td className="px-4 py-3 text-right align-middle max-sm:block max-sm:p-0 max-sm:pt-2 max-sm:text-left">
                    {renderAction(subject)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {state === 'ready' && matched.length > CATALOG_PAGE_SIZE ? (
          <PaginationBar
            page={currentPage}
            totalPages={totalPages}
            onPageChange={setPage}
            totalItems={matched.length}
            pageSize={CATALOG_PAGE_SIZE}
            itemName="subjects"
          />
        ) : null}
      </div>
    </div>
  )
}
