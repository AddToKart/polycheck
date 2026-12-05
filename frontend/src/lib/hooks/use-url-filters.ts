'use client'

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import {
  activeFilterCount,
  defaultUrlFilters,
  filterSearchString,
  readUrlFilters,
  writeUrlFilters,
  type UrlFilterSchema,
  type UrlFilterValues,
} from '@/lib/url-filters'

/**
 * Changes the address without asking the server for the page again. A filter or search only changes the query
 * string of a page that renders in the browser, and `router.replace` would fetch the route from the server on every
 * change (one round trip per keystroke in a search box). Next keeps `useSearchParams` in step with the browser's own
 * `history.replaceState`. Falls back to the router where there is no browser history.
 */
export function replaceAddress(router: { replace: (url: string, options?: { scroll?: boolean }) => void }, url: string) {
  if (typeof window !== 'undefined' && typeof window.history?.replaceState === 'function') {
    window.history.replaceState(window.history.state, '', url)
    return
  }
  router.replace(url, { scroll: false })
}

/**
 * URL-synced filter state. The hook owns only the keys declared in `schema`;
 * unrelated query parameters are preserved so links such as
 * `/student/dashboard?tab=attendance&subjectId=...` round-trip cleanly.
 */
export function useUrlFilters<S extends UrlFilterSchema>(schema: S) {
  const searchParams = useSearchParams()
  const pathname = usePathname()
  const router = useRouter()
  const currentQuery = searchParams?.toString() ?? ''
  const values = readUrlFilters(schema, new URLSearchParams(currentQuery))

  const replace = (params: URLSearchParams) => {
    replaceAddress(router, `${pathname ?? ''}${filterSearchString(params)}`)
  }

  const setFilters = (patch: Partial<UrlFilterValues<S>>) => {
    const params = new URLSearchParams(currentQuery)
    const nextValues = { ...readUrlFilters(schema, params), ...patch } as UrlFilterValues<S>
    replace(writeUrlFilters(schema, nextValues, params))
  }

  const setFilter = (key: keyof S & string, value: string) => {
    setFilters({ [key]: value } as Partial<UrlFilterValues<S>>)
  }

  const clearAll = () => {
    const params = new URLSearchParams(currentQuery)
    replace(writeUrlFilters(schema, defaultUrlFilters(schema), params))
  }

  return {
    values,
    setFilter,
    setFilters,
    clearAll,
    activeCount: activeFilterCount(schema, values),
  }
}
