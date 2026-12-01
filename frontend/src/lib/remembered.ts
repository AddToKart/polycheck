'use client'

import { useCallback, useState, type Dispatch, type SetStateAction } from 'react'
import { api } from '@/lib/api-client'

/**
 * What this tab last showed, so a page you go back to is there at once and refreshes quietly.
 * Memory only: nothing is written to the device, every entry belongs to the signed-in account,
 * and all of it is dropped at sign-out.
 */
const pages = new Map<string, unknown>()
const LIMIT = 200

const scoped = (key: string) => `${api.getCurrentUser?.()?.id ?? 'signed-out'}|${key}`

export function forgetRememberedPages() {
  pages.clear()
}

export function recall<T>(key: string): { value: T } | null {
  const id = scoped(key)
  return pages.has(id) ? { value: pages.get(id) as T } : null
}

export function remember<T>(key: string, value: T) {
  const id = scoped(key)
  pages.delete(id)
  pages.set(id, value)
  if (pages.size > LIMIT) pages.delete(pages.keys().next().value as string)
}

if (typeof window !== 'undefined') {
  window.addEventListener('polycheck-auth-changed', () => {
    if (!api.getCurrentUser?.()) pages.clear()
  })
}

interface Slot<T> {
  key: string
  value: T
  known: boolean
}

/**
 * `useState` for data a page loads. The third value is `false` until there is something to show,
 * either remembered or just loaded. Until then draw a loading outline, never an empty list.
 *
 * With `keepPrevious`, a change of key (a new filter) leaves what is on screen in place while the
 * new answer is on its way.
 */
export function useRemembered<T>(
  key: string,
  empty: T,
  { keepPrevious = false }: { keepPrevious?: boolean } = {},
): [T, Dispatch<SetStateAction<T>>, boolean] {
  const read = (): Slot<T> => {
    const found = recall<T>(key)
    return found ? { key, value: found.value, known: true } : { key, value: empty, known: false }
  }
  const [slot, setSlot] = useState<Slot<T>>(read)
  let current = slot
  if (slot.key !== key) {
    const next = read()
    current = !next.known && keepPrevious ? { ...slot, key } : next
    setSlot(current)
  }

  const set = useCallback<Dispatch<SetStateAction<T>>>(
    (next) => {
      setSlot((previous) => {
        const base = previous.key === key ? previous.value : (recall<T>(key)?.value as T)
        const value = typeof next === 'function' ? (next as (old: T) => T)(base) : next
        remember(key, value)
        return { key, value, known: true }
      })
    },
    [key],
  )

  return [current.value, set, current.known]
}
