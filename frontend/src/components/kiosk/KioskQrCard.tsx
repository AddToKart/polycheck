'use client'

import Image from 'next/image'
import { qrRingProgress } from './KioskQrRing'

export interface KioskQrCardProps {
  qrDataUrl: string | null
  /** Remaining validity in milliseconds; null when nothing is armed. */
  remainingMs: number | null
  /** Full validity window in milliseconds. */
  totalMs: number | null
  /** e.g. "04:32". */
  countdownLabel?: string | null
  /** A CSS length for the square QR, e.g. `min(70vh, 50vw)`. */
  size: string
}

/**
 * The projector's QR code, as large as the screen allows: a big white square with a generous quiet zone (the
 * blank border a scanner needs), a draining bar under it for the time left, and the countdown in large type.
 */
export default function KioskQrCard({ qrDataUrl, remainingMs, totalMs, countdownLabel, size }: KioskQrCardProps) {
  const progress = remainingMs === null || totalMs === null ? 0 : qrRingProgress(remainingMs, totalMs)
  const low = progress < 0.2
  return (
    <figure className="m-0 flex flex-col items-center gap-4" style={{ width: size }}>
      <div className="bg-white p-[4%] shadow-2xl" style={{ width: size, height: size }}>
        {qrDataUrl ? (
          <Image
            src={qrDataUrl}
            width={1024}
            height={1024}
            unoptimized
            priority
            alt="Scannable session QR code"
            className="h-full w-full object-contain"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <p className="px-6 text-center text-lg font-bold uppercase tracking-widest text-zinc-400">
              QR not started yet
            </p>
          </div>
        )}
      </div>
      <div
        data-testid="kiosk-qr-ring"
        role="progressbar"
        aria-label="Time left on this QR code"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress * 100)}
        className="h-3 w-full overflow-hidden bg-maroon-dark"
      >
        <div
          className={low ? 'h-full bg-red-400' : 'h-full bg-golden'}
          style={{ width: `${progress * 100}%`, transition: 'width 1s linear, background-color 0.4s ease' }}
        />
      </div>
      {countdownLabel ? (
        <figcaption className="flex items-baseline gap-3 text-zinc-100">
          <span className="text-sm font-semibold uppercase tracking-widest">QR valid for</span>
          <span
            data-testid="kiosk-qr-countdown"
            className={`text-4xl font-bold tabular-nums tracking-wider ${low ? 'text-red-300' : 'text-golden'}`}
          >
            {countdownLabel}
          </span>
        </figcaption>
      ) : null}
    </figure>
  )
}
