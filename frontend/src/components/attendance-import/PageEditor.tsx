'use client'

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { Crop, EyeOff, RotateCw, Sparkles, Trash2, Undo2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { boxFromDrag, renderPage, turnEdits, type Box, type PageEdits } from '@/lib/attendance-import/page-image'

export interface ImportPage {
  page: number
  /** The picture as it arrived. It stays in this tab and is never uploaded unprepared. */
  source: string
  edits: PageEdits
  read: boolean
}

interface Props {
  page: ImportPage
  busy: boolean
  disabledReason?: string
  onChange: (edits: PageEdits) => void
  onRead: (preparedImage: string) => void
  onRemove: () => void
}

type Tool = 'cover' | 'crop'

const percent = (value: number) => `${value * 100}%`
const boxStyle = (box: Box) => ({
  left: percent(box.x),
  top: percent(box.y),
  width: percent(box.width),
  height: percent(box.height),
})

/** Turn, crop and cover a page, then send exactly what is shown. */
export function PageEditor({ page, busy, disabledReason, onChange, onRead, onRemove }: Props) {
  const [tool, setTool] = useState<Tool>('cover')
  const [turnedSource, setTurnedSource] = useState(page.source)
  const [drag, setDrag] = useState<{ from: { x: number; y: number }; to: { x: number; y: number } } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [preparing, setPreparing] = useState(false)
  const surface = useRef<HTMLDivElement>(null)
  const { rotation } = page.edits

  useEffect(() => {
    let current = true
    renderPage(page.source, { rotation, covers: [] })
      .then((result) => current && setTurnedSource(result))
      .catch((cause: Error) => current && setError(cause.message))
    return () => {
      current = false
    }
  }, [page.source, rotation])

  const point = (event: ReactPointerEvent) => {
    const bounds = surface.current!.getBoundingClientRect()
    return { x: (event.clientX - bounds.left) / bounds.width, y: (event.clientY - bounds.top) / bounds.height }
  }

  const finishDrag = () => {
    if (!drag) return
    const box = boxFromDrag(drag.from, drag.to)
    setDrag(null)
    if (!box) return
    onChange(
      tool === 'cover' ? { ...page.edits, covers: [...page.edits.covers, box] } : { ...page.edits, crop: box },
    )
  }

  const send = async () => {
    setError(null)
    setPreparing(true)
    try {
      onRead(await renderPage(page.source, page.edits))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The page could not be prepared.')
    } finally {
      setPreparing(false)
    }
  }

  const pending = drag ? boxFromDrag(drag.from, drag.to) : null
  const hasEdits = page.edits.covers.length > 0 || Boolean(page.edits.crop)

  return (
    <div className="border border-zinc-200 dark:border-zinc-700 p-3">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="mr-auto text-sm font-bold text-zinc-800 dark:text-zinc-100">
          Page {page.page}
          {page.read && <span className="ml-2 text-xs font-medium text-green-700 dark:text-green-400">Read</span>}
        </span>
        <Button type="button" size="sm" variant="outline" onClick={() => onChange(turnEdits(page.edits))}>
          <RotateCw /> Turn
        </Button>
        <Button
          type="button"
          size="sm"
          variant={tool === 'cover' ? 'default' : 'outline'}
          aria-pressed={tool === 'cover'}
          onClick={() => setTool('cover')}
        >
          <EyeOff /> Cover
        </Button>
        <Button
          type="button"
          size="sm"
          variant={tool === 'crop' ? 'default' : 'outline'}
          aria-pressed={tool === 'crop'}
          onClick={() => setTool('crop')}
        >
          <Crop /> Crop
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!hasEdits}
          onClick={() =>
            onChange(
              page.edits.covers.length > 0
                ? { ...page.edits, covers: page.edits.covers.slice(0, -1) }
                : { rotation: page.edits.rotation, covers: [] },
            )
          }
        >
          <Undo2 /> Undo
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onRemove} aria-label={`Remove page ${page.page}`}>
          <Trash2 />
        </Button>
      </div>
      <p className="mb-2 text-xs text-zinc-500 dark:text-zinc-400">
        {tool === 'cover'
          ? 'Drag over signatures, grades and anything attendance does not need. Covered areas are blacked out before sending.'
          : 'Drag around the table. Everything outside the dashed line is cut off before sending.'}
      </p>
      <div
        ref={surface}
        role="img"
        aria-label={`Page ${page.page}. Drag to ${tool === 'cover' ? 'cover an area' : 'crop'}.`}
        // Hidden overflow keeps the shading around a crop inside the picture.
        className="relative mx-auto w-fit max-w-full cursor-crosshair touch-none select-none overflow-hidden"
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId)
          const start = point(event)
          setDrag({ from: start, to: start })
        }}
        onPointerMove={(event) => drag && setDrag({ ...drag, to: point(event) })}
        onPointerUp={finishDrag}
        onPointerCancel={() => setDrag(null)}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- a local data URL being edited */}
        <img src={turnedSource} alt="" draggable={false} className="block max-h-[60vh] max-w-full" />
        {page.edits.covers.map((box, index) => (
          <div key={index} className="pointer-events-none absolute bg-black" style={boxStyle(box)} />
        ))}
        {page.edits.crop && (
          <div
            className="pointer-events-none absolute border-2 border-dashed border-golden shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]"
            style={boxStyle(page.edits.crop)}
          />
        )}
        {pending && (
          <div
            className={`pointer-events-none absolute ${tool === 'cover' ? 'bg-black/70' : 'border-2 border-dashed border-golden'}`}
            style={boxStyle(pending)}
          />
        )}
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center justify-end gap-3">
        {disabledReason && <span className="text-xs text-zinc-500 dark:text-zinc-400">{disabledReason}</span>}
        <Button type="button" disabled={busy || preparing || Boolean(disabledReason)} onClick={() => void send()}>
          <Sparkles /> {busy ? 'Reading twice…' : page.read ? 'Read this page again' : 'Read this page with AI'}
        </Button>
      </div>
    </div>
  )
}
