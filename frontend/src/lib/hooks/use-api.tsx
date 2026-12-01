import { FiguresSkeleton, RowsSkeleton } from '@/components/visual/visual'
import { useState, useCallback, useEffect, useRef } from 'react'

interface UseApiState<T, Args extends unknown[]> {
  data: T | null
  loading: boolean
  error: string | null
  execute: (...args: Args) => Promise<T | null>
  reset: () => void
}

export function useApi<T, Args extends unknown[]>(
  apiFn: (...args: Args) => T | null | Promise<T | null>,
  ...args: Args
): UseApiState<T, Args> {
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const argsRef = useRef(args)
  const requestIdRef = useRef(0)
  const mountedRef = useRef(true)

  useEffect(() => {
    argsRef.current = args
  }, [args])

  useEffect(
    () => () => {
      mountedRef.current = false
    },
    [],
  )

  const execute = useCallback(async (...executeArgs: Args) => {
    const requestId = ++requestIdRef.current
    setLoading(true)
    setError(null)
    try {
      const result = await apiFn(...(executeArgs.length ? executeArgs : argsRef.current))
      if (mountedRef.current && requestId === requestIdRef.current) setData(result)
      return result
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'An error occurred'
      if (mountedRef.current && requestId === requestIdRef.current) setError(msg)
      return null
    } finally {
      if (mountedRef.current && requestId === requestIdRef.current) setLoading(false)
    }
  }, [apiFn])

  const reset = useCallback(() => {
    requestIdRef.current += 1
    setData(null)
    setLoading(false)
    setError(null)
  }, [])

  return { data, loading, error, execute, reset }
}

/**
 * Waiting for data. A small one is a spinner; anything bigger draws the outline of what is coming,
 * so the page does not jump when it arrives.
 */
export function LoadingSpinner({ size = 'md', className = '' }: { size?: 'sm' | 'md' | 'lg', className?: string }) {
  if (size === 'sm') {
    return (
      <div role="status" className={`flex items-center justify-center ${className}`}>
        <span className="sr-only">Loading</span>
        <div aria-hidden="true" className="w-4 h-4 border-2 border-maroon/20 border-t-maroon dark:border-golden/20 dark:border-t-golden rounded-full animate-spin" />
      </div>
    )
  }
  return (
    <div role="status" className={`w-full space-y-4 ${className}`}>
      <span className="sr-only">Loading</span>
      <div aria-hidden="true" className="space-y-4">
        {size === 'lg' ? <FiguresSkeleton /> : null}
        <RowsSkeleton rows={size === 'lg' ? 5 : 3} />
      </div>
    </div>
  )
}

export function ErrorDisplay({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center p-8 text-center">
      <p className="text-maroon-dark dark:text-golden font-bold text-sm mb-2">Something went wrong</p>
      <p className="text-xs text-zinc-500 mb-4">{message}</p>
      {onRetry && (
        <button onClick={onRetry} className="text-xs uppercase tracking-wider font-bold text-maroon dark:text-golden hover:underline">
          Try Again
        </button>
      )}
    </div>
  )
}
