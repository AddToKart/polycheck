import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const session = vi.hoisted(() => ({ user: null as null | { id: string } }))
vi.mock('@/lib/api-client', () => ({ api: { getCurrentUser: () => session.user } }))

import { forgetRememberedPages, useRemembered } from './remembered'

describe('useRemembered', () => {
  afterEach(cleanup)

  beforeEach(() => {
    session.user = { id: 'teacher-1' }
    forgetRememberedPages()
  })

  it('tells "still loading" apart from "nothing there"', () => {
    const { result } = renderHook(() => useRemembered<string[]>('subjects', []))
    expect(result.current[2]).toBe(false)

    act(() => result.current[1]([]))

    expect(result.current[0]).toEqual([])
    expect(result.current[2]).toBe(true)
  })

  it('shows what a page last had when it is opened again', () => {
    const first = renderHook(() => useRemembered<string[]>('subjects', []))
    act(() => first.result.current[1](['CCIS 3104']))
    first.unmount()

    const again = renderHook(() => useRemembered<string[]>('subjects', []))

    expect(again.result.current[0]).toEqual(['CCIS 3104'])
    expect(again.result.current[2]).toBe(true)
  })

  it('never hands one account what another account saw', () => {
    const first = renderHook(() => useRemembered<string[]>('subjects', []))
    act(() => first.result.current[1](['CCIS 3104']))
    first.unmount()
    session.user = { id: 'teacher-2' }

    const other = renderHook(() => useRemembered<string[]>('subjects', []))

    expect(other.result.current[0]).toEqual([])
    expect(other.result.current[2]).toBe(false)
  })

  it('drops everything at sign-out', () => {
    const first = renderHook(() => useRemembered<string[]>('subjects', []))
    act(() => first.result.current[1](['CCIS 3104']))
    first.unmount()

    session.user = null
    window.dispatchEvent(new Event('polycheck-auth-changed'))
    session.user = { id: 'teacher-1' }

    expect(renderHook(() => useRemembered<string[]>('subjects', [])).result.current[2]).toBe(false)
  })

  it('keeps the rows on screen while a new filter loads, only when asked to', () => {
    const kept = renderHook(({ key }) => useRemembered<string[]>(key, [], { keepPrevious: true }), {
      initialProps: { key: 'report:all' },
    })
    act(() => kept.result.current[1](['row']))
    kept.rerender({ key: 'report:late' })
    expect(kept.result.current[0]).toEqual(['row'])

    const cleared = renderHook(({ key }) => useRemembered<string[]>(key, []), { initialProps: { key: 'section:a' } })
    act(() => cleared.result.current[1](['row']))
    cleared.rerender({ key: 'section:b' })
    expect(cleared.result.current[0]).toEqual([])
    expect(cleared.result.current[2]).toBe(false)
  })
})
