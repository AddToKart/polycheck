'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, CheckCircle2, Download, ExternalLink, Info, Loader2, ShieldCheck } from 'lucide-react'
import {
  TAMPER_BROKEN_GUIDANCE,
  TAMPER_CHECK_BUTTON,
  TAMPER_CHECK_HOW,
  TAMPER_CHECK_STALE_HOURS,
  TAMPER_CHECK_SUMMARY,
  TAMPER_CHECK_TITLE,
  TAMPER_NOTHING_YET,
  TAMPER_UNPROTECTED,
  formatDateTime,
  formatClockTime,
  formatDisplayDate,
  tamperBreakReason,
  tamperCheckReport,
  tamperResultTitle,
  type LedgerLastCheck,
  type LedgerVerifyResult,
  type User,
} from '@polycheck/shared'
import { Button } from '@/components/ui/button'
import { Panel } from '@/components/layout/Panel'
import { api } from '@/lib/api-client'
import { saveBlob } from '@/lib/download'

const count = (value: number) => value.toLocaleString('en-US')

const statusOf = (result: LedgerVerifyResult) => result.status ?? (result.verified ? 'verified' : 'broken')

/**
 * The attendance tamper check ("ledger verify" in code), written for an administrator: what it does, when it last
 * ran and by whom, and for a failure which class and student, what to do, and a report to hand on.
 */
export function TamperCheckPanel({ user, onChecked }: { user: User; onChecked?: () => void }) {
  const [last, setLast] = useState<LedgerLastCheck | null>(null)
  const [lastLoaded, setLastLoaded] = useState(false)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState('')
  // A run made on this visit; until then the last stored run is shown.
  const [fresh, setFresh] = useState(false)
  // Worked out when the last check arrives, not on every render.
  const [stale, setStale] = useState(false)

  useEffect(() => {
    let live = true
    api
      .getLastLedgerCheck()
      .then((value) => {
        if (!live) return
        setLast(value)
        setStale(value !== null && Date.now() - new Date(value.checkedAt).getTime() > TAMPER_CHECK_STALE_HOURS * 3_600_000)
      })
      .catch(() => {
        // The page still works without it; the line just says it is unknown.
      })
      .finally(() => {
        if (live) setLastLoaded(true)
      })
    return () => {
      live = false
    }
  }, [])

  const run = useCallback(async () => {
    setRunning(true)
    setError('')
    try {
      const result = await api.verifyLedger()
      setLast({
        checkedAt: result.checkedAt ?? new Date().toISOString(),
        checkedBy: { id: user.id, name: user.fullName, role: user.role },
        result,
      })
      setFresh(true)
      setStale(false)
      onChecked?.()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The check could not finish.')
    } finally {
      setRunning(false)
    }
  }, [onChecked, user.fullName, user.id, user.role])

  const result = last?.result ?? null
  const status = result ? statusOf(result) : null
  // A stored failure stays on screen: it is evidence until someone checks again.
  const showResult = result !== null && (fresh || status === 'broken')

  const download = () => {
    if (!result) return
    const text = tamperCheckReport({ ...result, checkedAt: result.checkedAt ?? last?.checkedAt }, last?.checkedBy?.name)
    const day = (result.checkedAt ?? last?.checkedAt ?? new Date().toISOString()).slice(0, 10)
    saveBlob(new Blob([text], { type: 'text/plain;charset=utf-8' }), `tamper-check-${day}.txt`)
  }

  return (
    <Panel
      title={TAMPER_CHECK_TITLE}
      description={TAMPER_CHECK_SUMMARY}
      icon={<ShieldCheck />}
      className="mb-5"
      actions={
        <Button
          onClick={() => void run()}
          disabled={running}
          data-testid="verify-ledger-button"
          className="bg-maroon text-white hover:bg-maroon/90 dark:bg-golden dark:text-maroon-dark dark:hover:bg-golden/90"
        >
          {running ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" /> : <ShieldCheck className="h-4 w-4" />}
          {running ? 'Checking…' : TAMPER_CHECK_BUTTON}
        </Button>
      }
    >
      <p data-testid="tamper-last-check" className="text-sm text-zinc-700 dark:text-zinc-300">
        {!lastLoaded ? (
          <span className="text-zinc-500">Looking up the last check…</span>
        ) : last ? (
          <>
            Last checked <span className="font-semibold">{formatDateTime(last.checkedAt)}</span>
            {last.checkedBy ? <> by <span className="font-semibold">{last.checkedBy.name}</span></> : null}
            {result ? <> · {lastLineVerdict(result)}</> : null}
          </>
        ) : (
          'The records have never been checked. Run the check once to start a record of it.'
        )}
      </p>
      {stale && !running ? (
        <p className="mt-1 flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400">
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
          The last check was more than a day ago. Run it again to be sure nothing changed since.
        </p>
      ) : null}

      {running ? (
        <div role="status" className="mt-3 border border-zinc-200 bg-zinc-50 p-3 text-sm text-zinc-700 dark:border-zinc-800 dark:bg-zinc-950/40 dark:text-zinc-300">
          <p>Opening every attendance record and testing its seal. With many classes this can take a minute; nothing is changed.</p>
          <div className="mt-2 h-1 overflow-hidden bg-zinc-200 dark:bg-zinc-800" aria-hidden="true">
            <div className="h-full w-1/3 tamper-sweep bg-maroon dark:bg-golden" />
          </div>
        </div>
      ) : null}

      {!running && showResult && result ? (
        <ResultBox result={result} canOpenClass={user.role === 'super_admin'} onDownload={download} />
      ) : null}

      {error ? (
        <div role="alert" className="mt-3 border border-red-300 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
          <p>The check could not finish: {error}</p>
          <Button variant="outline" size="sm" className="mt-2 border-red-300 text-red-700 hover:bg-red-100 dark:border-red-900 dark:text-red-300" onClick={() => void run()}>
            Try again
          </Button>
        </div>
      ) : null}

      <details className="group mt-3 text-sm">
        <summary className="cursor-pointer select-none font-medium text-maroon hover:underline dark:text-golden">How does this work?</summary>
        <div className="mt-2 space-y-2 text-zinc-700 dark:text-zinc-300">
          {TAMPER_CHECK_HOW.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </div>
      </details>
    </Panel>
  )
}

function lastLineVerdict(result: LedgerVerifyResult): string {
  const status = statusOf(result)
  if (status === 'verified') return `${count(result.recordsChecked)} records intact`
  if (status === 'broken') return 'a changed or deleted record was found'
  return (result.unhashedRecords ?? 0) > 0 ? 'no protected records yet' : 'nothing to check yet'
}

function ResultBox({ result, canOpenClass, onDownload }: { result: LedgerVerifyResult; canOpenClass: boolean; onDownload: () => void }) {
  const status = statusOf(result)
  const unprotected = result.unhashedRecords ?? 0
  const took = result.durationMs !== undefined ? ` Took ${(result.durationMs / 1000).toFixed(1)} s.` : ''

  if (status === 'verified') {
    return (
      <div data-testid="ledger-verify-result" role="status" className="mt-3 flex gap-3 border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200">
        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
        <div>
          <p className="font-semibold">{tamperResultTitle(result)}</p>
          <p className="mt-0.5">
            <span className="font-semibold tabular-nums">{count(result.recordsChecked)}</span> records in{' '}
            <span className="font-semibold tabular-nums">{count(result.sessionsChecked)}</span> classes were checked, and none was changed or deleted after it was saved.{took}
          </p>
          {unprotected > 0 ? (
            <p className="mt-1 text-xs text-emerald-800 dark:text-emerald-300">
              {count(unprotected)} older {unprotected === 1 ? 'record was' : 'records were'} saved before tamper protection began and could not be checked.
            </p>
          ) : null}
        </div>
      </div>
    )
  }

  if (status === 'insufficient_data') {
    return (
      <div data-testid="ledger-verify-result" role="status" className="mt-3 flex gap-3 border border-zinc-300 bg-zinc-50 p-3 text-sm text-zinc-800 dark:border-zinc-700 dark:bg-zinc-950/40 dark:text-zinc-200">
        <Info className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
        <div>
          <p className="font-semibold">{tamperResultTitle(result)}</p>
          <p className="mt-0.5">
            {unprotected > 0 ? `${count(unprotected)} ${unprotected === 1 ? 'record' : 'records'}: ${TAMPER_UNPROTECTED}` : TAMPER_NOTHING_YET}
          </p>
        </div>
      </div>
    )
  }

  const broken = result.brokenAt
  const details = broken?.details
  const subject = [details?.subjectCode, details?.subjectName].filter(Boolean).join(' ')
  const facts: Array<[string, string]> = []
  if (subject) facts.push(['Subject', subject])
  if (details?.sectionName) facts.push(['Section', details.sectionName])
  if (details?.sessionDate)
    facts.push(['Class', `${formatDisplayDate(`${details.sessionDate}T12:00:00+08:00`, { year: true })}${details.startTime ? `, ${formatClockTime(details.startTime)}` : ''}`])
  if (details?.studentName) facts.push(['Student', `${details.studentName}${details.studentNumber ? ` (${details.studentNumber})` : ''}`])

  return (
    <div data-testid="ledger-verify-result" role="alert" className="mt-3 border border-red-400 bg-red-50 p-3 text-sm text-red-900 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200">
      <div className="flex gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-700 dark:text-red-400" aria-hidden="true" />
        <div className="min-w-0">
          <p className="font-semibold">{tamperResultTitle(result)}</p>
          <p className="mt-0.5">{tamperBreakReason(broken?.reason)}</p>
          {facts.length ? (
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
              {facts.map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-red-700 dark:text-red-300">{label}</dt>
                  <dd className="font-medium">{value}</dd>
                </div>
              ))}
            </dl>
          ) : null}
          <p className="mt-2 font-medium">{TAMPER_BROKEN_GUIDANCE}</p>
          <p className="mt-1 text-xs text-red-800 dark:text-red-300">
            The check stops at the first problem, so there may be more. {count(result.recordsChecked)} records were fine before it.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" onClick={onDownload} className="bg-red-700 text-white hover:bg-red-800" data-testid="tamper-download-report">
              <Download className="h-4 w-4" /> Download report
            </Button>
            {canOpenClass && broken?.sessionId ? (
              <Button asChild size="sm" variant="outline" className="border-red-300 text-red-800 hover:bg-red-100 dark:border-red-800 dark:text-red-200">
                <Link href={`/faculty/sessions/${encodeURIComponent(broken.sessionId)}`}>
                  <ExternalLink className="h-4 w-4" /> Open the class
                </Link>
              </Button>
            ) : null}
          </div>
          {broken ? (
            <details className="mt-2 text-xs text-red-800 dark:text-red-300">
              <summary className="cursor-pointer select-none">Record and class IDs</summary>
              <p className="mt-1 break-all">Record {broken.recordId || 'unknown'} · Class {broken.sessionId || 'unknown'} · {broken.reason}</p>
            </details>
          ) : null}
        </div>
      </div>
    </div>
  )
}
