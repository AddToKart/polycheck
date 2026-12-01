'use client'

import { useCallback, useRef } from 'react'

const GAP = 16

/**
 * Keeps a side column in view while the page beside it scrolls. Give the element a `sticky`
 * class for the widths where it sits beside the content; this chooses where it sticks. A column
 * shorter than the window stays at the top. A taller one scrolls with the page until its end is
 * on screen and stays there, so nothing in it is ever out of reach and there is no second
 * scrollbar.
 */
export function useStickySide<T extends HTMLElement = HTMLDivElement>() {
  const cleanup = useRef<(() => void) | null>(null)

  return useCallback((node: T | null) => {
    cleanup.current?.()
    cleanup.current = null
    if (!node) return
    const place = () => {
      // Only a column beside the content is placed here; a bar above it keeps its class's top.
      const beside = node.offsetWidth < (node.parentElement?.offsetWidth ?? 0) * 0.75
      node.style.top = beside ? `${Math.min(GAP, window.innerHeight - node.offsetHeight - GAP)}px` : ''
    }
    place()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(place) : null
    observer?.observe(node)
    window.addEventListener('resize', place)
    cleanup.current = () => {
      observer?.disconnect()
      window.removeEventListener('resize', place)
    }
  }, [])
}
