'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft, FileSpreadsheet, ImagePlus, Loader2, Undo2 } from 'lucide-react'
import {
  AI_SHEET_NOTICE_CONFIRMATION,
  AI_SHEET_NOTICE_POINTS,
  AI_SHEET_NOTICE_VERSION,
  ATTENDANCE_IMPORT_LIMITS as LIMITS,
  formatSectionHeading,
  type AttendanceImportCapabilities,
  type AttendanceImportHistoryEntry,
  type AttendanceImportPreview,
  type AttendanceImportProblem,
  type Section,
  type User,
} from '@polycheck/shared'
import { api, requestUserLogout } from '@/lib/api-client'
import { describeMutationError } from '@/lib/run-mutation'
import { ErrorDisplay, LoadingSpinner } from '@/lib/hooks'
import { useNotifications } from '@/lib/notifications'
import { Sidebar } from '@/components/layout/sidebar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { PageEditor, type ImportPage } from '@/components/attendance-import/PageEditor'
import { TableCheck } from '@/components/attendance-import/TableCheck'
import { ReviewPanel } from '@/components/attendance-import/ReviewPanel'
import {
  addReading,
  analyzeInput,
  applyAnalysis,
  buildPlan,
  chooseSession,
  draftFromFile,
  emptyDraft,
  includedTables,
  setCell,
  updateTable,
  type ImportDraft,
} from '@/lib/attendance-import/draft'
import { loadPhoto, NO_EDITS, PageImageError } from '@/lib/attendance-import/page-image'
import { formatDateTime } from '@polycheck/shared/utils'

type Step = 'file' | 'pages' | 'check' | 'review' | 'done'

const STEP_LABELS: Array<[Step, string]> = [
  ['file', 'File'],
  ['pages', 'Read pages'],
  ['check', 'Check the sheet'],
  ['review', 'Review and save'],
]
const PREVIEW_DELAY_MS = 400
const panel = 'border border-zinc-200 bg-white p-4 dark:border-zinc-700 dark:bg-zinc-900 sm:p-6'

const marksSaved = (entry: { createdRecords: number; updatedRecords: number; createdSessions: number }) =>
  `${entry.createdRecords} new, ${entry.updatedRecords} changed, ${entry.createdSessions} past classes created`

export default function ImportAttendancePage() {
  const sectionId = useParams().id as string
  const router = useRouter()
  const { addNotification } = useNotifications()
  const [user, setUser] = useState<User | null>(null)
  const [section, setSection] = useState<Section | null>(null)
  const [capabilities, setCapabilities] = useState<AttendanceImportCapabilities | null>(null)
  const [history, setHistory] = useState<AttendanceImportHistoryEntry[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)

  const [step, setStep] = useState<Step>('file')
  const [draft, setDraft] = useState<ImportDraft | null>(null)
  const [pages, setPages] = useState<ImportPage[]>([])
  const [activeTable, setActiveTable] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [consent, setConsent] = useState(false)
  const [weekOne, setWeekOne] = useState('')
  const [preview, setPreview] = useState<AttendanceImportPreview | null>(null)
  const [checking, setChecking] = useState(false)
  const [reviewError, setReviewError] = useState<string | null>(null)
  const [previewRound, setPreviewRound] = useState(0)
  const [saved, setSaved] = useState<string | null>(null)
  const [undoing, setUndoing] = useState<AttendanceImportHistoryEntry | null>(null)
  const previewRequest = useRef(0)

  const refreshHistory = useCallback(
    () => api.getAttendanceImports(sectionId).then(setHistory),
    [sectionId],
  )

  useEffect(() => {
    const current = api.getCurrentUser()
    if (!current) {
      router.replace('/')
      return
    }
    let active = true
    Promise.all([api.getSection(sectionId), api.getAttendanceImportCapabilities(sectionId), api.getAttendanceImports(sectionId)])
      .then(([loadedSection, loadedCapabilities, loadedHistory]) => {
        if (!active) return
        setUser(current)
        setSection(loadedSection)
        setCapabilities(loadedCapabilities)
        setHistory(loadedHistory)
      })
      .catch((cause) => active && setLoadError(describeMutationError(cause, 'Could not open the import page.')))
    return () => {
      active = false
    }
  }, [router, sectionId])

  // Leaving now would lose the teacher's checking work.
  const unsaved = Boolean(draft) && step !== 'done'
  useEffect(() => {
    if (!unsaved) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [unsaved])

  // The review follows every choice the teacher makes.
  useEffect(() => {
    if (step !== 'review' || !draft) return
    const request = ++previewRequest.current
    setChecking(true)
    const timer = setTimeout(() => {
      api
        .previewAttendanceImport(sectionId, buildPlan(draft))
        .then((result) => {
          if (request !== previewRequest.current) return
          setPreview(result)
          setChecking(false)
        })
        .catch((cause) => {
          if (request !== previewRequest.current) return
          setPreview(null)
          setChecking(false)
          setReviewError(describeMutationError(cause, 'Could not check the file against your records.'))
        })
    }, PREVIEW_DELAY_MS)
    return () => clearTimeout(timer)
  }, [step, draft, sectionId, previewRound])

  const change = (next: (current: ImportDraft) => ImportDraft) => {
    setReviewError(null)
    // The shown preview no longer matches, so it cannot be saved until the new one arrives.
    if (step === 'review') setChecking(true)
    setDraft((current) => (current ? next(current) : current))
  }

  const reset = () => {
    setDraft(null)
    setPages([])
    setPreview(null)
    setError(null)
    setReviewError(null)
    setWeekOne('')
    setSaved(null)
    setConsent(false)
    setStep('file')
  }

  const work = async (label: string, task: () => Promise<void>) => {
    if (busy) return
    setBusy(label)
    setError(null)
    try {
      await task()
    } catch (cause) {
      setError(describeMutationError(cause))
    } finally {
      setBusy(null)
    }
  }

  const chooseFile = (file: File) =>
    work('file', async () => {
      if (file.size > LIMITS.fileBytes) throw new PageImageError('That file is larger than 8 MB.')
      const result = await api.readAttendanceImportFile(sectionId, file, file.name)
      const next = draftFromFile(result)
      const filePages = result.pages.map((page) => ({ page: page.page, source: page.dataUrl, edits: NO_EDITS, read: false }))
      setPages(result.source === 'excel' || result.source === 'csv' ? [] : filePages)
      if (next.tables.length === 0) {
        setDraft(next)
        setStep('pages')
      } else {
        const analysis = await api.analyzeAttendanceImport(sectionId, analyzeInput(next, { keepLayouts: false }))
        const analysed = applyAnalysis(next, analysis)
        setDraft(analysed)
        setActiveTable(analysed.tables[0].id)
        setStep('check')
      }
      for (const warning of result.warnings) addNotification('warning', 'Check this file', warning)
    })

  const addPhotos = (files: File[]) =>
    work('photos', async () => {
      const room = LIMITS.aiPages - pages.length
      if (files.length > room) throw new PageImageError(`One import can have at most ${LIMITS.aiPages} pages.`)
      const start = Math.max(0, ...pages.map((page) => page.page))
      const added: ImportPage[] = []
      for (const [index, file] of files.entries()) {
        added.push({ page: start + index + 1, source: await loadPhoto(file), edits: NO_EDITS, read: false })
      }
      setPages((current) => [...current, ...added])
      setDraft((current) => current ?? emptyDraft(files[0].name, 'scan'))
      setStep('pages')
    })

  const readPage = (page: ImportPage, image: string) =>
    work(`page-${page.page}`, async () => {
      const reading = await api.readAttendanceImportPage(sectionId, {
        imageDataUrl: image,
        pageNumber: page.page,
        // The version of the text shown here, so nobody agrees to wording they have not seen.
        noticeVersion: AI_SHEET_NOTICE_VERSION,
      })
      setPages((current) => current.map((entry) => (entry.page === page.page ? { ...entry, read: true } : entry)))
      setDraft((current) => (current ? addReading(current, reading, image) : current))
      setCapabilities((current) =>
        current
          ? { ...current, aiReading: { ...current.aiReading, pagesUsedToday: reading.pagesUsedToday } }
          : current,
      )
    })

  const toCheck = () =>
    work('analyze', async () => {
      if (!draft) return
      // Pages read since the last visit get first guesses; tables already set up keep theirs.
      const fresh = draft.tables.filter((table) => table.include && table.layout.meetingColumns.length === 0)
      let next = draft
      if (fresh.length > 0) {
        const analysis = await api.analyzeAttendanceImport(sectionId, {
          tables: fresh.map(({ id, label, rows }) => ({ id, label, rows })),
          headerRows: Object.fromEntries(fresh.filter((t) => t.layout.headerRow >= 0).map((t) => [t.id, t.layout.headerRow])),
        })
        next = applyAnalysis(next, analysis)
        next = { ...next, needsWeekOne: draft.needsWeekOne || analysis.needsWeekOne }
      }
      setDraft(next)
      setActiveTable((current) => (next.tables.some((t) => t.id === current) ? current : (next.tables[0]?.id ?? null)))
      setStep('check')
    })

  const changeHeaderRow = (tableId: string, headerRow: number) =>
    work('analyze', async () => {
      const table = draft?.tables.find((entry) => entry.id === tableId)
      if (!table) return
      const analysis = await api.analyzeAttendanceImport(sectionId, {
        tables: [{ id: table.id, label: table.label, rows: table.rows }],
        headerRows: { [tableId]: headerRow },
        ...(weekOne ? { weekOneDate: weekOne } : {}),
      })
      change((current) =>
        updateTable(current, tableId, (entry) => ({ ...entry, layout: analysis.layouts[tableId] })),
      )
    })

  const fillWeeks = () =>
    work('analyze', async () => {
      if (!draft || !weekOne) return
      const analysis = await api.analyzeAttendanceImport(sectionId, analyzeInput(draft, { keepLayouts: false, weekOneDate: weekOne }))
      change((current) => applyAnalysis(current, analysis))
      addNotification('info', 'Dates filled in', 'Check every date below against your sheet.')
    })

  const toReview = () =>
    work('analyze', async () => {
      if (!draft) return
      // The symbols must come from the columns the teacher actually chose.
      const analysis = await api.analyzeAttendanceImport(sectionId, analyzeInput(draft, { keepLayouts: true }))
      setDraft({ ...applyAnalysis(draft, analysis), needsWeekOne: draft.needsWeekOne })
      setPreview(null)
      setReviewError(null)
      setStep('review')
    })

  const save = () =>
    work('save', async () => {
      if (!draft || !preview?.canSave) return
      try {
        const result = await api.saveAttendanceImport(sectionId, buildPlan(draft), preview.checksum)
        setSaved(marksSaved(result))
        setStep('done')
        await refreshHistory()
      } catch (cause) {
        setReviewError(describeMutationError(cause, 'Nothing was saved. Try again.'))
        setPreview(null)
        setPreviewRound((round) => round + 1)
      }
    })

  const undo = (entry: AttendanceImportHistoryEntry) =>
    work('undo', async () => {
      const result = await api.undoAttendanceImport(sectionId, entry.id)
      setUndoing(null)
      addNotification(
        result.keptRecords > 0 ? 'warning' : 'success',
        'Import undone',
        `${result.removedRecords} removed, ${result.restoredRecords} restored, ${result.removedSessions} classes removed.${
          result.keptRecords > 0 ? ` ${result.keptRecords} changed since the import were kept.` : ''
        }`,
      )
      await refreshHistory()
      if (step === 'done') reset()
    })

  const goToProblem = (problem: AttendanceImportProblem) => {
    if (problem.tableId) setActiveTable(problem.tableId)
    setStep('check')
  }

  const handleLogout = async () => {
    const outcome = await requestUserLogout()
    if (outcome.loggedOut) router.push('/')
  }

  if (loadError) return <ErrorDisplay message={loadError} onRetry={() => window.location.reload()} />
  if (!user || !section || !capabilities) return <LoadingSpinner />

  const ai = capabilities.aiReading
  const table = draft?.tables.find((entry) => entry.id === activeTable) ?? draft?.tables[0]
  const hasPages = pages.length > 0
  const included = draft ? includedTables(draft) : []
  const readBlocked = !ai.enabled
    ? ai.reason
    : !consent
      ? 'Tick the box above first.'
      : ai.pagesUsedToday >= ai.pagesPerDay
        ? `Today's limit of ${ai.pagesPerDay} pages is used up.`
        : undefined

  const filePicker = (id: string, label: string, accept: string, multiple: boolean, onFiles: (files: File[]) => void) => (
    <>
      <input
        id={id}
        type="file"
        accept={accept}
        multiple={multiple}
        className="peer sr-only"
        disabled={Boolean(busy)}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? [])
          event.target.value = ''
          if (files.length > 0) onFiles(files)
        }}
      />
      <label
        htmlFor={id}
        className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 border border-maroon bg-maroon px-4 text-sm font-medium text-white hover:bg-maroon-dark peer-focus-visible:ring-2 peer-focus-visible:ring-golden peer-disabled:opacity-50"
      >
        {label}
      </label>
    </>
  )

  return (
    <div className="flex min-h-screen flex-col bg-zinc-50 dark:bg-brand-black md:flex-row">
      <Sidebar user={user} onLogout={handleLogout} backHref={`/faculty/sections/${sectionId}`} backLabel="Back to Section" />
      <main className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-8">
          <header>
            <Link
              href={`/faculty/sections/${sectionId}`}
              className="inline-flex items-center gap-1 text-sm text-maroon hover:underline dark:text-golden"
            >
              <ArrowLeft className="h-4 w-4" /> Section
            </Link>
            <h1 className="mt-2 text-2xl font-heading font-bold text-maroon-dark dark:text-white">Import attendance</h1>
            <p className="text-sm text-zinc-500 dark:text-zinc-400">{formatSectionHeading(section)}</p>
          </header>

          {step !== 'done' && (
            <ol className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-bold uppercase tracking-wider">
              {STEP_LABELS.filter(([key]) => key !== 'pages' || hasPages).map(([key, label], index) => (
                <li
                  key={key}
                  aria-current={step === key ? 'step' : undefined}
                  className={step === key ? 'text-maroon dark:text-golden' : 'text-zinc-400'}
                >
                  {index + 1}. {label}
                </li>
              ))}
            </ol>
          )}

          {error && (
            <p role="alert" className="border border-red-600 bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
              {error}
            </p>
          )}
          {busy && busy !== 'undo' && (
            <p role="status" className="flex items-center gap-2 text-sm text-zinc-600 dark:text-zinc-300">
              <Loader2 className="h-4 w-4 animate-spin" />
              {busy.startsWith('page-') ? 'Reading the page twice and comparing. This can take a minute.' : 'Working…'}
            </p>
          )}

          {step === 'file' && (
            <>
              <section className={panel}>
                <div className="grid gap-6 md:grid-cols-2">
                  <div>
                    <h2 className="flex items-center gap-2 font-bold text-zinc-800 dark:text-zinc-100">
                      <FileSpreadsheet className="h-5 w-5" /> Excel, CSV or PDF
                    </h2>
                    <p className="my-2 text-sm text-zinc-500 dark:text-zinc-400">
                      Up to 8 MB. Excel is the most accurate. A PDF made on a computer is read as text; a scanned PDF
                      needs AI reading.
                    </p>
                    {filePicker('import-file', 'Choose file', '.xlsx,.csv,.tsv,.txt,.pdf,.xls', false, (files) => void chooseFile(files[0]))}
                  </div>
                  <div>
                    <h2 className="flex items-center gap-2 font-bold text-zinc-800 dark:text-zinc-100">
                      <ImagePlus className="h-5 w-5" /> Photos of a sheet
                    </h2>
                    <p className="my-2 text-sm text-zinc-500 dark:text-zinc-400">
                      {ai.enabled
                        ? 'Take each page flat, in good light, with the whole table visible. You can cover and crop before anything is sent.'
                        : ai.reason}
                    </p>
                    {ai.enabled &&
                      filePicker('import-photos', 'Add photos', 'image/jpeg,image/png,image/webp', true, (files) => void addPhotos(files))}
                  </div>
                </div>
                <p className="mt-4 text-xs text-zinc-500 dark:text-zinc-400">
                  Nothing is recorded until you review it and press Save. PolyCheck does not keep your file.
                </p>
              </section>

              <section className={panel} aria-label="Earlier imports">
                <h2 className="mb-2 font-bold text-zinc-800 dark:text-zinc-100">Earlier imports</h2>
                {history.length === 0 ? (
                  <p className="text-sm text-zinc-500">None yet.</p>
                ) : (
                  <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
                    {history.map((entry) => (
                      <li key={entry.id} className="flex flex-wrap items-center gap-3 py-2">
                        <div className="min-w-0 flex-1 basis-56">
                          <p className="truncate text-sm font-medium text-zinc-800 dark:text-zinc-100">{entry.fileName}</p>
                          <p className="text-xs text-zinc-500">
                            {formatDateTime(entry.createdAt)} ·{' '}
                            {entry.createdByName}
                            {entry.aiModel ? ` · read by AI (${entry.aiModel})` : ''}
                          </p>
                          <p className="text-xs text-zinc-500">{marksSaved(entry)}</p>
                        </div>
                        {entry.undoneAt ? (
                          <span className="text-xs font-bold uppercase text-zinc-400">Undone</span>
                        ) : (
                          <Button type="button" size="sm" variant="outline" onClick={() => setUndoing(entry)}>
                            <Undo2 /> Undo
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}

          {step === 'pages' && draft && (
            <section className={`${panel} space-y-4`}>
              <div className="border-2 border-maroon p-3 dark:border-golden">
                <h2 className="text-sm font-bold text-zinc-800 dark:text-zinc-100">Before a page is sent for AI reading</h2>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-zinc-600 dark:text-zinc-300">
                  {AI_SHEET_NOTICE_POINTS.map((point) => (
                    <li key={point}>{point}</li>
                  ))}
                </ul>
                {ai.enabled && (
                  <>
                    <p className="mt-2 text-sm text-zinc-800 dark:text-zinc-100">
                      Pages go to <strong>{ai.provider}</strong> (model {ai.model}). Used today: {ai.pagesUsedToday} of{' '}
                      {ai.pagesPerDay}.
                    </p>
                    <label className="mt-2 flex items-start gap-3 text-sm font-medium text-zinc-800 dark:text-zinc-100">
                      <input
                        type="checkbox"
                        className="mt-0.5 h-5 w-5 shrink-0"
                        checked={consent}
                        onChange={(event) => setConsent(event.target.checked)}
                      />
                      {AI_SHEET_NOTICE_CONFIRMATION}
                    </label>
                  </>
                )}
              </div>
              {pages.map((page) => (
                <PageEditor
                  key={page.page}
                  page={page}
                  busy={busy === `page-${page.page}`}
                  disabledReason={readBlocked ?? (busy && busy !== `page-${page.page}` ? 'Wait for the current step.' : undefined)}
                  onChange={(edits) =>
                    setPages((current) => current.map((entry) => (entry.page === page.page ? { ...entry, edits } : entry)))
                  }
                  onRead={(image) => void readPage(page, image)}
                  onRemove={() => {
                    setPages((current) => current.filter((entry) => entry.page !== page.page))
                    setDraft((current) =>
                      current && current.source === 'scan'
                        ? { ...current, tables: current.tables.filter((t) => t.id !== `page-${page.page}`) }
                        : current,
                    )
                  }}
                />
              ))}
              {ai.enabled &&
                pages.length < LIMITS.aiPages &&
                filePicker('import-more-photos', 'Add more photos', 'image/jpeg,image/png,image/webp', true, (files) => void addPhotos(files))}
              <div className="flex flex-wrap justify-between gap-3">
                <Button type="button" variant="outline" onClick={reset} disabled={Boolean(busy)}>
                  Start over
                </Button>
                <Button type="button" disabled={Boolean(busy) || included.length === 0} onClick={() => void toCheck()}>
                  Next: check the sheet
                </Button>
              </div>
            </section>
          )}

          {step === 'check' && draft && table && (
            <section className={`${panel} space-y-4`}>
              <div role="tablist" aria-label="Sheets and pages" className="flex flex-wrap gap-2">
                {draft.tables.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    role="tab"
                    aria-selected={entry.id === table.id}
                    onClick={() => setActiveTable(entry.id)}
                    className={`min-h-11 border px-3 text-sm md:min-h-9 ${
                      entry.id === table.id
                        ? 'border-maroon bg-maroon text-white'
                        : 'border-zinc-300 text-zinc-600 dark:border-zinc-700 dark:text-zinc-300'
                    } ${entry.include ? '' : 'line-through opacity-60'}`}
                  >
                    {entry.label}
                    {draft.source === 'scan' && draft.reviewedTableIds.includes(entry.id) ? ' ✓' : ''}
                  </button>
                ))}
              </div>
              {draft.tables.length > 1 && (
                <label className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-200">
                  <input
                    type="checkbox"
                    className="h-5 w-5"
                    checked={table.include}
                    onChange={(event) =>
                      change((current) => updateTable(current, table.id, (t) => ({ ...t, include: event.target.checked })))
                    }
                  />
                  Import {table.label}
                </label>
              )}
              {draft.needsWeekOne && (
                <div className="flex flex-wrap items-end gap-3 bg-zinc-100 p-3 dark:bg-zinc-800">
                  <label className="text-sm text-zinc-700 dark:text-zinc-200">
                    Your sheet uses week numbers. Week 1 started on
                    <input
                      type="date"
                      className="ml-2 h-9 border border-zinc-300 bg-white px-2 text-sm dark:border-zinc-700 dark:bg-zinc-900"
                      value={weekOne}
                      onChange={(event) => setWeekOne(event.target.value)}
                    />
                  </label>
                  <Button type="button" size="sm" disabled={!weekOne || Boolean(busy)} onClick={() => void fillWeeks()}>
                    Fill in the dates
                  </Button>
                  <span className="basis-full text-xs text-zinc-500">
                    This resets the column choices to the suggestions, then dates them.
                  </span>
                </div>
              )}
              {table.include ? (
                <TableCheck
                  key={table.id}
                  table={table}
                  schedule={draft.schedule}
                  scan={draft.source === 'scan'}
                  reviewed={draft.reviewedTableIds.includes(table.id)}
                  problems={(preview?.problems ?? []).filter((problem) => problem.tableId === table.id)}
                  onTable={(update) => change((current) => updateTable(current, table.id, update))}
                  onCell={(row, column, value) => change((current) => setCell(current, table.id, row, column, value))}
                  onHeaderRow={(row) => void changeHeaderRow(table.id, row)}
                  onReviewed={(reviewed) =>
                    change((current) => ({
                      ...current,
                      reviewedTableIds: reviewed
                        ? [...new Set([...current.reviewedTableIds, table.id])]
                        : current.reviewedTableIds.filter((id) => id !== table.id),
                    }))
                  }
                />
              ) : (
                <p className="text-sm text-zinc-500">{table.label} is left out of this import.</p>
              )}
              <div className="flex flex-wrap justify-between gap-3">
                <div className="flex flex-wrap gap-3">
                  <Button type="button" variant="outline" onClick={reset} disabled={Boolean(busy)}>
                    Start over
                  </Button>
                  {hasPages && (
                    <Button type="button" variant="outline" onClick={() => setStep('pages')} disabled={Boolean(busy)}>
                      Back to pages
                    </Button>
                  )}
                </div>
                <Button type="button" disabled={Boolean(busy) || included.length === 0} onClick={() => void toReview()}>
                  Next: review
                </Button>
              </div>
            </section>
          )}

          {step === 'review' && draft && (
            <section className={`${panel} space-y-4`}>
              <Button type="button" variant="outline" onClick={() => setStep('check')} disabled={Boolean(busy)}>
                <ArrowLeft /> Back to the sheet
              </Button>
              <ReviewPanel
                draft={draft}
                preview={preview}
                checking={checking}
                saving={busy === 'save'}
                error={reviewError}
                onSymbol={(symbol, mark) =>
                  change((current) => {
                    const symbols = { ...current.symbols }
                    if (mark) symbols[symbol] = mark
                    else delete symbols[symbol]
                    return { ...current, symbols }
                  })
                }
                onStudent={(key, choice) =>
                  change((current) => {
                    const studentChoices = { ...current.studentChoices }
                    if (choice) studentChoices[key] = choice
                    else delete studentChoices[key]
                    return { ...current, studentChoices }
                  })
                }
                onConflict={(key, choice) =>
                  change((current) => ({ ...current, conflictChoices: { ...current.conflictChoices, [key]: choice } }))
                }
                onAllNoCheckIn={(useFile) => change((current) => ({ ...current, useFileForNoCheckIn: useFile }))}
                onSession={(date, session) => change((current) => chooseSession(current, date, session))}
                onFix={goToProblem}
                onSave={() => void save()}
              />
            </section>
          )}

          {step === 'done' && (
            <section className={`${panel} space-y-3`}>
              <h2 className="text-lg font-heading font-bold text-maroon-dark dark:text-white">Attendance saved</h2>
              <p role="status" className="text-sm text-zinc-600 dark:text-zinc-300">
                {saved}. These marks are labelled “Imported by teacher”.
              </p>
              <div className="flex flex-wrap gap-3">
                <Button asChild>
                  <Link href={`/faculty/sections/${sectionId}`}>Back to the section</Link>
                </Button>
                <Button type="button" variant="outline" onClick={reset}>
                  Import another file
                </Button>
                {history[0] && !history[0].undoneAt && (
                  <Button type="button" variant="outline" onClick={() => setUndoing(history[0])}>
                    <Undo2 /> Undo this import
                  </Button>
                )}
              </div>
            </section>
          )}
        </div>
      </main>

      <Dialog open={undoing !== null} onOpenChange={(open) => !open && !busy && setUndoing(null)}>
        <DialogContent className="max-w-md rounded-none">
          <DialogHeader>
            <DialogTitle>Undo this import?</DialogTitle>
            <DialogDescription>{undoing?.fileName}</DialogDescription>
          </DialogHeader>
          <p className="mt-3 text-sm text-zinc-600 dark:text-zinc-300">
            Marks it added are removed and marks it changed go back. Anything changed after the import, including a
            student&rsquo;s excuse or dispute, is kept. Empty classes it created are removed.
          </p>
          {error && (
            <p role="alert" className="mt-3 text-sm text-red-600">
              {error}
            </p>
          )}
          <div className="mt-5 flex justify-end gap-3">
            <Button type="button" variant="outline" onClick={() => setUndoing(null)} disabled={Boolean(busy)}>
              Cancel
            </Button>
            <Button type="button" variant="destructive" disabled={Boolean(busy)} onClick={() => undoing && void undo(undoing)}>
              {busy === 'undo' ? 'Undoing…' : 'Undo import'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
