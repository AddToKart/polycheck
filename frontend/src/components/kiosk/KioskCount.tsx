'use client'

import { capacityPct } from './KioskCapacityRing'

export interface KioskCountProps {
  verified: number
  capacity: number
}

/** How many students have checked in, in type a projector can show: the number, the share, and a bar. */
export default function KioskCount({ verified, capacity }: KioskCountProps) {
  const pct = capacityPct(verified, capacity)
  return (
    <div>
      <p
        data-testid="kiosk-capacity-text"
        className="font-heading text-[clamp(3.5rem,8vw,7rem)] font-bold leading-none tabular-nums text-white"
      >
        {verified} / {capacity}
      </p>
      <p className="mt-2 text-lg font-semibold uppercase tracking-widest text-golden">
        students checked in · {pct}%
      </p>
      <div
        data-testid="kiosk-capacity-ring"
        role="progressbar"
        aria-label={`${pct} percent of the class has checked in`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        className="mt-3 h-3 w-full overflow-hidden bg-maroon-dark"
      >
        <div className="h-full bg-golden" style={{ width: `${pct}%`, transition: 'width 0.8s ease' }} />
      </div>
    </div>
  )
}
