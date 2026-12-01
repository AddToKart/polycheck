'use client'

import { createContext, useContext } from 'react'

export const LandingContext = createContext<{
  hoveredIndex: number | null
  setHoveredIndex: (idx: number | null) => void
  exitingRoute: string | null
  setExitingRoute: (route: string | null) => void
}>({
  hoveredIndex: null,
  setHoveredIndex: () => {},
  exitingRoute: null,
  setExitingRoute: () => {},
})

export const useLanding = () => useContext(LandingContext)
