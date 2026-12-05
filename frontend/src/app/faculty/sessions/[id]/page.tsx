'use client'

import { useEffect, useState, useRef, useCallback } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import dynamic from 'next/dynamic'
import Image from 'next/image'
import { ClipboardList, ArrowLeft, QrCode, Timer, Play, StopCircle, Maximize, RefreshCw, Users, ChevronRight, Edit3, Copy, Download, Check, Send, School, Video, ShieldCheck, KeyRound, Radio, MonitorPlay, FileDown, FileSpreadsheet, FileText, CheckCircle2 } from 'lucide-react'
import { api, isNetworkFailure, ApiHttpError, requestUserLogout } from '@/lib/api-client'
import {
  ONLINE_CHECKPOINT_DEFAULT_MINUTES,
  formatDateTime,
  ONLINE_CHECKPOINT_MINUTE_CHOICES,
  ONLINE_START_GRACE_MINUTE_CHOICES,
  QR_GRACE_MINUTE_CHOICES,
  SCHOOL_QR_TIMING_DEFAULTS,
  schoolQrTimingFromSettings,
  withMinuteChoice,
  type SchoolQrTiming,
  QR_VALIDITY_MINUTE_CHOICES,
  nearestMinuteChoice,
  randomMeetingPin,
} from '@polycheck/shared'
import type { User, Session, AttendanceRecord, AttendanceStatus, EditableAttendanceStatus, Student, ProofOfClass } from '@polycheck/shared'
import { Sidebar } from '@/components/layout/sidebar'
import { FinderMark, LiveDot, Monogram, RateMeter } from '@/components/visual/visual'
import { ImportedLabel } from '@/components/attendance-import/ImportedLabel'
import { ClassProofPanel } from '@/components/proofs/ClassProofPanel'
import { MinuteChoices } from '@/components/sessions/MinuteChoices'
import { StatusChangeDialog } from '@/components/faculty/StatusChangeDialog'
import { AdminSessionInspector } from '@/components/admin/AdminSessionInspector'
import { downloadSessionAttendance } from '@/lib/download'
import { shareQr } from '@/lib/share-qr'
import { decodeTokenPayload, shortClassCode } from '@polycheck/shared'
import { deriveSessionStatus } from '@/lib/session-status'
import { editLockOf, useAttendanceEditWindow } from '@/lib/attendance-edit'
import { MeetingAttendancePanel } from '@/components/meetings/MeetingAttendancePanel'
import { useMeetingConnectResult } from '@/lib/meeting-connect-result'
import { describeMutationError } from '@/lib/run-mutation'
import { reviewQueueFor } from '@/lib/manual-status'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { LoadingSpinner } from '@/lib/hooks'
import { useTrustedNow } from '@/lib/hooks/use-trusted-now'
import { useNotifications } from '@/lib/notifications'
import { useRunMutation } from '@/lib/run-mutation'
import CampusMap from '@/components/CampusMap'
import { subscribeToSession } from '@/lib/realtime'
import { brandColors } from '@/lib/colors'
import { SessionRequestCoordinator } from '@/lib/session-request-coordinator'
import { OutageSimulator } from '@/components/dev/OutageSimulator'
import { StudentGovernanceActions } from '@/components/faculty/StudentGovernanceActions'
import { HologramOverlay } from '@/components/student/HologramOverlay'
import QRCode from 'qrcode'
import { InstitutionHeaderLines } from '@/components/branding/InstitutionHeaderLines'
import { ClassDetailsDialog } from '@/components/monitoring-form/ClassDetailsDialog'
import { ClassFormButton } from '@/components/monitoring-form/ClassFormButton'
import { DocumentCard } from '@/components/documents/DocumentCard'
import { SessionRoomCard } from '@/components/faculty/SessionRoomCard'
import { OnlineMeetingCard } from '@/components/faculty/OnlineMeetingCard'
import { formatDisplayDate, formatTimeOfDay, formatTimeRange } from '@polycheck/shared/utils'
import { useStickySide } from '@/lib/hooks/use-sticky-side'

// F2 radar opens as a cockpit dialog; maplibre and its worker chain load only
// when the teacher actually opens it.
const GeofenceRadarModal = dynamic(
  () => import('@/components/radar/GeofenceRadarModal'),
  {
    ssr: false,
    loading: () => (
      <div className="flex items-center justify-center p-10" role="status">
        <LoadingSpinner size="lg" />
        <span className="sr-only">Loading the check-in map…</span>
      </div>
    ),
  },
)

const STATUS_STYLES: Record<string, string> = {
  present: 'bg-golden text-maroon-dark',
  late: 'bg-maroon text-white',
  absent: 'bg-maroon-dark text-golden border border-golden',
  excused: 'bg-maroon text-golden border border-golden',
  pending: 'bg-zinc-200 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400',
  disputed: 'bg-maroon-dark text-golden border border-golden',
  incomplete: 'bg-white text-maroon-dark border border-dashed border-maroon dark:bg-transparent dark:text-golden dark:border-golden',
}

const DEFAULT_CHECKPOINT_VALIDITY_SECONDS = String(ONLINE_CHECKPOINT_DEFAULT_MINUTES * 60)
const DEFAULT_CHECKPOINT_GRACE_MINUTES = '0'
/** "10 min" for a timer saved in seconds. */
const timerText = (seconds: number) => `${Math.max(1, Math.round(seconds / 60))} min`

/** Roster words: "pending" is a student who has not scanned yet, so it says that. */
const rosterLabel = (status: string) =>
  status === 'pending' ? 'Not scanned' : status === 'all' ? 'All' : status.charAt(0).toUpperCase() + status.slice(1)

const getErrorMessage = (error: unknown) => error instanceof Error ? error.message : 'The request could not be completed.'

/** Shown in the QR prompts when the school has locked the QR timing to the handbook values. */
function SchoolTimingNote() {
  return (
    <p className="border border-golden/50 bg-golden/10 px-3 py-2 text-left text-xs text-zinc-700 dark:text-zinc-200">
      Your school sets these times (student handbook). They count from the moment you start the QR.
    </p>
  )
}

export default function SessionDetailPage() {
  const params = useParams()
  const router = useRouter()
  const id = params.id as string
  const { addNotification } = useNotifications()
  const [user, setUser] = useState<User | null>(null)
  const [session, setSession] = useState<Session | null>(null)
  const editWindow = useAttendanceEditWindow()
  useMeetingConnectResult()
  const [records, setRecords] = useState<AttendanceRecord[]>([])
  const stickySide = useStickySide()
  // A "Add proof" link lands here, once the class has loaded and the card exists.
  const showProofWhenAsked = useCallback((node: HTMLDivElement | null) => {
    if (node && window.location.hash === '#proof') node.scrollIntoView?.({ block: 'start' })
  }, [])
  const [enrolledStudents, setEnrolledStudents] = useState<Student[]>([])
  const [filter, setFilter] = useState<AttendanceStatus | 'all'>('all')
  const [proofsOfClass, setProofsOfClass] = useState<ProofOfClass[]>([])
  const [loading, setLoading] = useState(true)
  const [initializationError, setInitializationError] = useState<string | null>(null)
  const [refreshError, setRefreshError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null)
  const [qrError, setQrError] = useState<string | null>(null)
  const [copiedToken, setCopiedToken] = useState(false)
  const [showQrModal, setShowQrModal] = useState(false)
  const [showValidityPrompt, setShowValidityPrompt] = useState(false)
  const [checkpointTab, setCheckpointTab] = useState<'start' | 'end'>('start')
  const [showCheckpointPrompt, setShowCheckpointPrompt] = useState(false)
  const [checkpointValiditySeconds, setCheckpointValiditySeconds] = useState(DEFAULT_CHECKPOINT_VALIDITY_SECONDS)
  const [checkpointGraceMinutes, setCheckpointGraceMinutes] = useState(DEFAULT_CHECKPOINT_GRACE_MINUTES)
  const [checkpointPinRequired, setCheckpointPinRequired] = useState(false)
  const [checkpointPin, setCheckpointPin] = useState('')
  const [checkpointPinError, setCheckpointPinError] = useState('')
  const [regeneratingCheckpoint, setRegeneratingCheckpoint] = useState(false)
  const [startPinPlain, setStartPinPlain] = useState<string | null>(null)
  const [endPinPlain, setEndPinPlain] = useState<string | null>(null)
  const [validityMinutes, setValidityMinutes] = useState('15')
  // A status the professor pressed and has not confirmed yet.
  const [pendingStatus, setPendingStatus] = useState<{
    studentId: string
    studentName: string
    current: AttendanceStatus
    next: EditableAttendanceStatus
  } | null>(null)
  const [graceMinutes, setGraceMinutes] = useState('15')
  // Students may type or upload this class's QR code instead of scanning it live. Off unless the professor turns it on.
  const [allowCodeEntry, setAllowCodeEntry] = useState(false)
  // The school can switch the option off for everyone; until we know, assume it is available.
  const [codeEntryAvailable, setCodeEntryAvailable] = useState(true)
  // The school's QR timing (student handbook values). When locked, professors use exactly these.
  const [schoolTiming, setSchoolTiming] = useState<SchoolQrTiming>(SCHOOL_QR_TIMING_DEFAULTS)
  const [countdown, setCountdown] = useState('')
  const [lastUpdatedAt, setLastUpdatedAt] = useState(() => Date.now())
  const [refreshLabel, setRefreshLabel] = useState('Updated just now')
  const [realtimeConnected, setRealtimeConnected] = useState(false)
  const [redirecting, setRedirecting] = useState(false)
  const [generatingQr, setGeneratingQr] = useState(false)
  const [endingSession, setEndingSession] = useState(false)
  const [exportingFormat, setExportingFormat] = useState<'csv' | 'pdf' | null>(null)
  const { run, isPending } = useRunMutation()
  // F2 radar / F1 kiosk entry points.
  const [radarOpen, setRadarOpen] = useState(false)
  const [editingDetails, setEditingDetails] = useState(false)
  // Student detail & attendance management modal
  const [selectedStudent, setSelectedStudent] = useState<Student | null>(null)
  const [cardFlipped, setCardFlipped] = useState(false)
  // V4 anti-ghost-professor: captured teacher fix + pending override dialog.
  const teacherFixRef = useRef<{ latitude: number; longitude: number } | null>(null)
  const teacherConflictEpochRef = useRef(0)
  const [teacherLocationConflict, setTeacherLocationConflict] = useState<{
    distanceMeters: number
    allowedDistanceMeters: number
  } | null>(null)
  const requestInFlightRef = useRef(false)
  const queuedRefreshRef = useRef(false)
  const requestCoordinatorRef = useRef(new SessionRequestCoordinator())
  // Indirection so the refresh callback can re-run itself without recursion
  // (React Compiler cannot preserve memoization for self-referential callbacks).
  const refreshDataRef = useRef<() => Promise<boolean>>(async () => false)

  const runQueuedRefresh = useCallback(() => {
    if (!queuedRefreshRef.current) return
    queuedRefreshRef.current = false
    void refreshDataRef.current()
  }, [])

  const refreshData = useCallback(async ({ reconcile = false }: { reconcile?: boolean } = {}) => {
    if (!id) return false
    if (!reconcile && requestInFlightRef.current) {
      // An update (e.g. a realtime event) arrived while another request was in
      // flight; queue one trailing refresh so it is not permanently dropped.
      queuedRefreshRef.current = true
      return false
    }
    if (reconcile) requestCoordinatorRef.current.resetForReconciliation()
    else requestInFlightRef.current = true
    const readEpoch = requestCoordinatorRef.current.beginRead()
    setRefreshing(true)
    try {
      const [s, nextRecords, nextProofs] = await Promise.all([
        api.getSession(id),
        api.getAttendanceRecords(id),
        api.getProofsOfClass(id).catch((error) => {
          if (isNetworkFailure(error)) return [] as ProofOfClass[]
          throw error
        }),
      ])
      if (!requestCoordinatorRef.current.canCommitRead(readEpoch)) return false
      setSession(s)
      setRecords(nextRecords)
      setProofsOfClass(nextProofs)
      setValidityMinutes(String(Math.min(s.qrValidityMinutes || 15, 15)))
      setGraceMinutes(String(nearestMinuteChoice(s.gracePeriodMinutes ?? 15, QR_GRACE_MINUTE_CHOICES)))
      setRefreshError(null)
      setRefreshLabel('Updated just now')
      setLastUpdatedAt(Date.now())
      return true
    } catch (error) {
      if (requestCoordinatorRef.current.canCommitRead(readEpoch)) setRefreshError(getErrorMessage(error))
      return false
    } finally {
      if (!reconcile) requestInFlightRef.current = false
      setRefreshing(false)
      if (!reconcile) runQueuedRefresh()
    }
  }, [id, runQueuedRefresh])

  useEffect(() => {
    refreshDataRef.current = refreshData
  }, [refreshData])

  const initialize = useCallback(async () => {
    const cu = api.getCurrentUser()
    if (!cu || (cu.role !== 'teacher' && cu.role !== 'super_admin')) {
      setRedirecting(true)
      router.replace('/')
      return
    }
    if (!id || requestInFlightRef.current) return

    setUser(cu)
    setLoading(true)
    setInitializationError(null)
    setRedirecting(false)
    requestInFlightRef.current = true
    const readEpoch = requestCoordinatorRef.current.beginRead()
    try {
      const [nextSession, nextRecords, nextProofs] = await Promise.all([
        api.getSession(id),
        api.getAttendanceRecords(id),
        api.getProofsOfClass(id).catch((error) => {
          if (isNetworkFailure(error)) return [] as ProofOfClass[]
          throw error
        }),
      ])
      const section = await api.getSection(nextSession.sectionId)
      // An archived subject opens on its archive screen; nothing in it can be run.
      if (section.subjectArchivedAt) {
        setRedirecting(true)
        router.replace(`/faculty/subjects/${section.subjectId}`)
        return
      }
      if (cu.role === 'teacher' && section.teacherId !== cu.id) {
        setRedirecting(true)
        router.replace('/faculty')
        return
      }
      const students = await api.getSectionStudents(section.id)

      if (!requestCoordinatorRef.current.canCommitRead(readEpoch)) return
      setSession(nextSession)
      setRecords(nextRecords)
      setProofsOfClass(nextProofs)
      setValidityMinutes(String(Math.min(nextSession.qrValidityMinutes || 15, 15)))
      setGraceMinutes(String(nearestMinuteChoice(nextSession.gracePeriodMinutes ?? 15, QR_GRACE_MINUTE_CHOICES)))
      setEnrolledStudents(students as Student[])
      setRefreshLabel('Updated just now')
      setLastUpdatedAt(Date.now())
    } catch (error) {
      if (requestCoordinatorRef.current.canCommitRead(readEpoch)) setInitializationError(getErrorMessage(error))
    } finally {
      requestInFlightRef.current = false
      setLoading(false)
      runQueuedRefresh()
    }
  }, [id, router, runQueuedRefresh])

  useEffect(() => {
    void initialize()
  }, [initialize])

  const onlineMode = session?.mode === 'online'
  const qrToken = onlineMode
    ? checkpointTab === 'start'
      ? session?.startQrToken ?? null
      : session?.endQrToken ?? null
    : session?.qrToken ?? null
  useEffect(() => {
    let active = true
    setQrError(null)
    if (!qrToken) {
      setQrDataUrl(null)
      return () => { active = false }
    }

    void QRCode.toDataURL(qrToken, {
      width: 1024,
      margin: 3,
      errorCorrectionLevel: 'M',
      color: { dark: brandColors.black, light: brandColors.white },
    }).then((dataUrl) => {
      if (active) setQrDataUrl(dataUrl)
    }).catch((error) => {
      if (!active) return
      setQrDataUrl(null)
      setQrError(getErrorMessage(error))
    })

    return () => { active = false }
  }, [qrToken])

  useEffect(() => {
    if (!id) return
    return subscribeToSession(id, () => { void refreshData() }, setRealtimeConnected)
  }, [id, refreshData])

  // The school can switch typed or uploaded codes off for every class; the professor's choice then has no effect.
  useEffect(() => {
    let active = true
    api
      .getSettings()
      .then((rows) => {
        if (!active) return
        setCodeEntryAvailable(rows.find((row) => row.key === 'allow_code_entry')?.value !== 'false')
        setSchoolTiming(schoolQrTimingFromSettings(rows))
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!showValidityPrompt || !schoolTiming.locked) return
    setValidityMinutes(String(schoolTiming.validityMinutes))
    setGraceMinutes(String(schoolTiming.graceMinutes))
  }, [showValidityPrompt, schoolTiming])

  useEffect(() => {
    if (!session?.isActive || realtimeConnected) return
    const poll = setInterval(() => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return
      void refreshData()
    }, 10000)
    return () => clearInterval(poll)
  }, [session?.isActive, realtimeConnected, refreshData])

  useEffect(() => {
    const updateLabel = () => {
      const seconds = Math.floor((Date.now() - lastUpdatedAt) / 1000)
      if (seconds < 5) setRefreshLabel('Updated just now')
      else if (seconds < 60) setRefreshLabel(`Updated ${seconds}s ago`)
      else setRefreshLabel(`Updated ${Math.floor(seconds / 60)}m ago`)
    }
    updateLabel()
    const timer = setInterval(updateLabel, 5000)
    return () => clearInterval(timer)
  }, [lastUpdatedAt])

  const sessionIsActive = session?.isActive ?? false
  const qrTokenExpiresAt = onlineMode
    ? checkpointTab === 'start'
      ? session?.startTokenExpiresAt ?? null
      : session?.endTokenExpiresAt ?? null
    : session?.qrTokenExpiresAt ?? null
  const gracePeriodMinutes =
    (onlineMode
      ? checkpointTab === 'start'
        ? session?.startGraceMinutes
        : session?.endGraceMinutes
      : session?.gracePeriodMinutes) ?? 0
  // WEB-03: token expiry is a server-clock instant, so the countdown reads the
  // `/health`-corrected clock (the hook ticks once per second) instead of the
  // raw device clock — a device minutes off used to show an expired QR.
  const { nowMs, offsetMs } = useTrustedNow()
  const trustedNowMs = nowMs + (offsetMs ?? 0)
  useEffect(() => {
    if (!sessionIsActive || !qrTokenExpiresAt) {
      setCountdown('')
      return
    }
    const expiresAt = new Date(qrTokenExpiresAt).getTime()
    const diff = expiresAt - trustedNowMs
    if (diff <= 0) {
      const graceDiff = expiresAt + gracePeriodMinutes * 60 * 1000 - trustedNowMs
      setCountdown(graceDiff <= 0 ? 'Grace ended' : `Grace: ${String(Math.floor(graceDiff / 60000)).padStart(2, '0')}:${String(Math.floor((graceDiff % 60000) / 1000)).padStart(2, '0')}`)
      return
    }
    setCountdown(`${String(Math.floor(diff / 60000)).padStart(2, '0')}:${String(Math.floor((diff % 60000) / 1000)).padStart(2, '0')}`)
  }, [sessionIsActive, qrTokenExpiresAt, gracePeriodMinutes, trustedNowMs])

  if (loading) return (
    <div className="flex min-h-[70vh] flex-1 flex-col gap-4 bg-zinc-100 px-6 dark:bg-brand-black items-center justify-center" role="status" aria-live="polite">
      <LoadingSpinner size="lg" />
      <p className="text-sm font-semibold text-maroon-dark dark:text-golden">Loading session cockpit…</p>
    </div>
  )
  if (redirecting) return (
    <div className="flex min-h-[70vh] flex-1 bg-zinc-100 px-6 dark:bg-brand-black items-center justify-center" role="status" aria-live="polite">
      <LoadingSpinner size="lg" />
    </div>
  )
  if (initializationError) return (
    <main className="flex min-h-screen items-center justify-center bg-zinc-100 px-6 dark:bg-brand-black">
      <section className="w-full max-w-md border border-zinc-200 bg-white p-8 text-center dark:border-golden/15 dark:bg-surface-dark" role="alert">
        <p className="text-xs font-bold uppercase tracking-widest text-maroon dark:text-golden">Session unavailable</p>
        <h1 className="mt-2 font-heading text-2xl font-bold text-maroon-dark dark:text-white">The session cockpit couldn’t load</h1>
        <p className="mt-3 text-sm text-zinc-600 dark:text-zinc-400">{initializationError}</p>
        <Button className="mt-6" onClick={() => void initialize()}>Retry</Button>
      </section>
    </main>
  )
  if (!user || !session) return null
  const isTeacher = user.role === 'teacher'
  const sessionStatus = deriveSessionStatus(session)
  const editLock = editLockOf(session, editWindow.hours, editWindow.now)

  // The super admin gets the descriptive read-only inspector, never the live
  // cockpit: QR, PIN and overrides are professor tools.
  if (!isTeacher) {
    return <AdminSessionInspector user={user} sessionId={id} />
  }

  const presentCount = records.filter((r) => r.status === 'present').length
  const lateCount = records.filter((r) => r.status === 'late').length
  const absentCount = records.filter((r) => r.status === 'absent').length
  const excusedCount = records.filter((r) => r.status === 'excused').length
  const pendingCount = records.filter((r) => r.status === 'pending').length
  const disputedCount = records.filter((r) => r.status === 'disputed').length
  const incompleteCount = records.filter((r) => r.status === 'incomplete').length
  // Incomplete is an online class's live state (one of the two QR codes scanned). A face-to-face class shows it
  // only if an old record still carries it.
  const showIncomplete = onlineMode || incompleteCount > 0
  const studentMap = new Map(records.map((r) => [r.studentId, r]))

  // WEB-07: proof deletion is a destructive mutation — confirm, dedupe
  // double-clicks via the shared `useRunMutation` key, and surface failures.
  const handleDeleteProof = (proof: ProofOfClass) => {
    if (!window.confirm(`Delete the proof-of-class photo from ${proof.uploadedByStudentName}? This cannot be undone.`)) {
      return
    }
    void run(
      `proof:${proof.id}`,
      async () => {
        await api.deleteProofOfClass(proof.id)
        return api.getProofsOfClass(id)
      },
      {
        errorTitle: 'Could not delete proof',
        onSuccess: (nextProofs) => setProofsOfClass(nextProofs),
        success: { title: 'Proof deleted', message: 'The proof-of-class photo was removed.' },
      },
    )
  }

  const handleCopyToken = async (e?: React.MouseEvent) => {
    if (e) e.stopPropagation()
    if (!qrToken) return
    // The short code (K7MQ-2XPA) instead of the long QR text: easy to read out, type or send in a chat.
    const token = shortClassCode(qrToken)
    try {
      await navigator.clipboard.writeText(token)
      setCopiedToken(true)
      addNotification('success', `Class code ${token} copied`, 'Students can type it only if you allowed typing the code for this class (online classes always can). It needs internet on their phone.')
      setTimeout(() => setCopiedToken(false), 2500)
    } catch {
      addNotification('error', 'Copy Failed', 'Could not access system clipboard')
    }
  }

  // Shares the QR picture with the PIN and (when students may type it) the class code, e.g. to a Messenger group.
  const handleShareQr = async (e?: React.MouseEvent) => {
    if (e) e.stopPropagation()
    if (!qrDataUrl || !session) return
    const online = session.mode === 'online'
    const pin = online ? (checkpointTab === 'start' ? startPinPlain : endPinPlain) : null
    try {
      const outcome = await shareQr(qrDataUrl, {
        subjectName: session.subjectName,
        online,
        pin,
        code: qrToken && (online || decodeTokenPayload(qrToken)?.allowCodeEntry) ? shortClassCode(qrToken) : null,
      })
      if (outcome === 'copied') {
        addNotification('success', 'Ready to paste in Messenger', 'The QR picture and its text are copied. Paste them in the Messenger chat that just opened.')
      } else if (outcome === 'saved') {
        addNotification('success', 'QR picture saved', 'Attach the saved picture in the Messenger chat that just opened. The text is copied.')
      }
    } catch {
      addNotification('error', 'Share failed', 'Save the image instead and send it in Messenger.')
    }
  }

  const handleDownloadQr = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation()
    if (!qrDataUrl) return
    const link = document.createElement('a')
    link.href = qrDataUrl
    link.download = `polycheck-qr-${session?.subjectName.replace(/\s+/g, '_') || 'session'}.png`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    addNotification('success', 'QR Image Saved', 'Session QR code saved as PNG image')
  }

  const openCheckpointPrompt = (checkpoint: 'start' | 'end', options?: { regenerate?: boolean }) => {
    if (!session) return
    const remembered = checkpoint === 'start' ? startPinPlain : endPinPlain
    setCheckpointTab(checkpoint)
    const savedSeconds =
      (checkpoint === 'start' ? session.startQrValiditySeconds : session.endQrValiditySeconds) ??
      schoolTiming.onlineMinutes * 60
    const timerChoices = withMinuteChoice(ONLINE_CHECKPOINT_MINUTE_CHOICES, schoolTiming.onlineMinutes)
    const graceChoices = withMinuteChoice(ONLINE_START_GRACE_MINUTE_CHOICES, schoolTiming.onlineGraceMinutes)
    setCheckpointValiditySeconds(
      String(
        (schoolTiming.locked ? schoolTiming.onlineMinutes : nearestMinuteChoice(Math.round(savedSeconds / 60), timerChoices)) * 60,
      ),
    )
    setCheckpointGraceMinutes(
      String(
        checkpoint !== 'start'
          ? 0
          : schoolTiming.locked
            ? schoolTiming.onlineGraceMinutes
            : nearestMinuteChoice(session.startGraceMinutes ?? schoolTiming.onlineGraceMinutes, graceChoices),
      ),
    )
    setCheckpointPinRequired(false)
    setCheckpointPin(options?.regenerate && remembered ? remembered : '')
    setCheckpointPinError('')
    setRegeneratingCheckpoint(Boolean(options?.regenerate))
    setShowCheckpointPrompt(true)
  }

  const handleGenerateCheckpointQr = async () => {
    if (!session || generatingQr) return
    const validitySeconds = parseInt(checkpointValiditySeconds, 10)
    const grace = parseInt(checkpointGraceMinutes, 10)
    if (!Number.isInteger(validitySeconds) || validitySeconds < 60 || validitySeconds > 3600) {
      setCheckpointPinError('Pick how long the QR stays open (1 to 60 minutes).')
      return
    }
    if (checkpointTab === 'start' && (!Number.isInteger(grace) || grace < 0 || grace > 60)) {
      setCheckpointPinError('Grace must be between 0 and 60 minutes.')
      return
    }
    const pin = checkpointPin.trim()
    if (checkpointPinRequired && !/^\d{2,4}$/.test(pin)) {
      setCheckpointPinError('The meeting PIN must be 2–4 digits.')
      return
    }
    setCheckpointPinError('')
    setGeneratingQr(true)
    try {
      const updated = await api.generateCheckpointQrCode({
        sessionId: session.id,
        checkpoint: checkpointTab,
        validitySeconds,
        graceMinutes: checkpointTab === 'start' ? grace : undefined,
        pin: checkpointPinRequired ? pin : undefined,
        regenerate: regeneratingCheckpoint || undefined,
      })
      setSession(updated)
      if (checkpointTab === 'start') setStartPinPlain(checkpointPinRequired ? pin : null)
      else setEndPinPlain(checkpointPinRequired ? pin : null)
      setShowCheckpointPrompt(false)
      addNotification(
        'success',
        regeneratingCheckpoint ? 'Checkpoint QR regenerated' : 'Checkpoint QR generated',
        `${checkpointTab === 'start' ? 'Start-of-class' : 'End-of-class'} QR is open for ${timerText(validitySeconds)}${
          checkpointPinRequired ? ' · announce the PIN aloud' : ''
        }.`,
      )
      void refreshData()
    } catch (error) {
      setCheckpointPinError(getErrorMessage(error))
    } finally {
      setGeneratingQr(false)
    }
  }

  // One-shot classroom fix for the V4 in-person activation gate. Failure is
  // non-blocking: an absent fix keeps today's behavior (offline-first).
  const captureTeacherFix = () =>
    new Promise<{ latitude: number; longitude: number } | null>((resolve) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        resolve(null)
        return
      }
      const timer = window.setTimeout(() => resolve(null), 8000)
      navigator.geolocation.getCurrentPosition(
        (position) => {
          window.clearTimeout(timer)
          resolve({ latitude: position.coords.latitude, longitude: position.coords.longitude })
        },
        () => {
          window.clearTimeout(timer)
          resolve(null)
        },
        { timeout: 7500, maximumAge: 30_000, enableHighAccuracy: true },
      )
    })

  const handleGenerateQr = async (overrideTeacherLocation = false) => {
    const mins = parseInt(validityMinutes, 10)
    const grace = parseInt(graceMinutes, 10)
    if (isNaN(mins) || mins < 1 || mins > 15 || isNaN(grace) || grace < 0 || grace > 60) return
    setGeneratingQr(true)
    const mutationEpoch = requestCoordinatorRef.current.beginMutation()
    let mutationSettled = false
    try {
      let fix = teacherFixRef.current
      if (!fix) {
        fix = await captureTeacherFix()
        teacherFixRef.current = fix
        if (!fix) {
          addNotification(
            'info',
            'No Location Fix',
            'Activating without a location fix is allowed for offline use.',
          )
        }
      }
      const activated = await api.generateQrCode(
        session.id,
        mins,
        grace,
        fix
          ? {
              latitude: fix.latitude,
              longitude: fix.longitude,
              ...(overrideTeacherLocation ? { override: true } : {}),
            }
          : undefined,
        { allowCodeEntry: allowCodeEntry && codeEntryAvailable },
      )
      mutationSettled = true
      if (requestCoordinatorRef.current.commitMutation(mutationEpoch)) setSession(activated)
      setShowValidityPrompt(false)
      setTeacherLocationConflict(null)
      void refreshData()
      addNotification('success', 'QR Code Generated', `Session activated with ${mins}min validity and ${grace}min grace`)
    } catch (error) {
      if (
        overrideTeacherLocation === false &&
        error instanceof ApiHttpError &&
        error.code === 'teacher_location_outside_geofence'
      ) {
        // Surface the override decision instead of failing outright; the
        // pending mutation epoch is aborted on cancel/confirm.
        teacherConflictEpochRef.current = mutationEpoch
        setTeacherLocationConflict({
          distanceMeters: Math.round(error.distanceMeters ?? 0),
          allowedDistanceMeters: Math.round(error.allowedDistanceMeters ?? 150),
        })
        return
      }
      if (!mutationSettled) requestCoordinatorRef.current.abortMutation(mutationEpoch)
      addNotification('error', 'QR Generation Failed', getErrorMessage(error))
      setShowValidityPrompt(false)
      await refreshData({ reconcile: true })
    } finally {
      setGeneratingQr(false)
    }
  }

  const handleEndSession = async () => {
    const message = onlineMode
      ? 'End the class? Students who scanned both QR codes keep present or late; anyone who missed one is marked absent. (If you never opened the end-of-class QR, the start scan alone counts.)'
      : 'Mark all pending students as absent and end the session?'
    if (!confirm(message)) return
    setEndingSession(true)
    const mutationEpoch = requestCoordinatorRef.current.beginMutation()
    let mutationSettled = false
    try {
      const ended = await api.endSession(session.id)
      mutationSettled = true
      if (requestCoordinatorRef.current.commitMutation(mutationEpoch)) setSession(ended)
      void refreshData()
      addNotification('info', 'Session Ended', 'All pending students marked as absent')
    } catch (error) {
      if (!mutationSettled) requestCoordinatorRef.current.abortMutation(mutationEpoch)
      addNotification('error', 'Could Not End Session', getErrorMessage(error))
      await refreshData({ reconcile: true })
    } finally {
      setEndingSession(false)
    }
  }

  const handleExportAttendance = async (format: 'csv' | 'pdf') => {
    if (!session || exportingFormat) return
    setExportingFormat(format)
    try {
      await downloadSessionAttendance(session.id, `${session.subjectName}-${session.date}`, format)
      addNotification('success', 'Attendance exported', `The ${format.toUpperCase()} file has been saved.`)
    } catch (error) {
      addNotification('error', 'Export failed', describeMutationError(error))
    } finally {
      setExportingFormat(null)
    }
  }

  const handleSetStudentStatus = async (studentId: string, nextStatus: EditableAttendanceStatus) => {
    if (!session) return
    const existing = records.find((r) => r.studentId === studentId && r.sessionId === session.id)
    const student = enrolledStudents.find((s) => s.id === studentId)
    const now = new Date()
    await run(
      `status:${studentId}`,
      async () => {
        if (existing) {
          await api.updateAttendanceStatus(existing.id, nextStatus)
        } else {
          await api.addAttendanceRecord({
            id: crypto.randomUUID(),
            sessionId: session.id,
            sectionId: session.sectionId,
            studentId,
            studentName: student?.fullName ?? 'Unknown',
            timestamp: now.toISOString(),
            status: nextStatus,
            coordinates: { latitude: null, longitude: null },
            deviceId: 'manual',
            isSynced: true,
            syncedAt: now.toISOString(),
            manuallySet: true,
          })
        }
      },
      {
        errorTitle: 'Could not update the attendance status',
        onSuccess: () => {
          addNotification('info', 'Status Updated', `Student marked as ${nextStatus}`)
          void refreshData()
        },
      },
    )
  }

  const handleLogout = () => {
    void requestUserLogout().then((outcome) => {
      if (outcome.loggedOut) router.push('/')
    })
  }

  return (
    /* On phones the menu bar sits above the page; side by side it would squeeze the cockpit to nothing. */
    <div className="flex h-dvh flex-col bg-zinc-100 md:flex-row dark:bg-brand-black">
      <Sidebar user={user} onLogout={handleLogout} backHref="/faculty/sessions" backLabel="Back to Sessions" />
      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto">
        <div className="masthead flex flex-wrap items-center justify-between gap-3 border-b-[3px] border-golden px-4 py-4 text-white sm:px-6">
          <FinderMark pulse={session.isActive} className="-right-14 -top-24 -z-10 h-64 w-64 max-sm:opacity-70" />
          <div className="flex min-w-0 items-center gap-3">
            <Link href="/faculty/sessions" aria-label="Back to sessions" className="inline-flex min-h-11 min-w-11 items-center justify-center p-1 text-golden hover:bg-white/10">
              <ArrowLeft className="w-5 h-5" />
            </Link>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="break-words text-xl font-heading font-bold text-white sm:text-2xl">{session.subjectName}</h1>
                <span className="inline-flex items-center gap-1 border border-white/30 bg-black/25 px-2 py-0.5 text-xs font-bold">
                  {onlineMode ? (
                    <><Video className="w-3 h-3" aria-hidden="true" /> Online · No GPS</>
                  ) : (
                    <><School className="w-3 h-3" aria-hidden="true" /> In-Person</>
                  )}
                </span>
                {session.isActive ? (
                  <span className="inline-flex items-center gap-1.5 bg-golden px-2 py-0.5 text-xs font-bold text-maroon-dark">
                    <LiveDot className="text-maroon-dark dark:text-maroon-dark" />
                    Taking attendance
                  </span>
                ) : null}
              </div>
              <p className="mt-0.5 text-sm text-white/80">
                {formatDisplayDate(session.date)} · {formatTimeRange(session.startTime, session.endTime)}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setRadarOpen(true)}
              aria-label="Open the live check-in map"
              title="Live check-in map"
              className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 border border-white/35 bg-black/20 px-2.5 text-xs font-bold text-white transition-colors hover:border-golden hover:bg-white/10 md:min-h-10"
            >
              <Radio className="w-4 h-4 text-golden" aria-hidden="true" />
              <span className="max-lg:hidden">Radar</span>
            </button>
            <Link
              href={`/faculty/sessions/${id}/kiosk`}
              aria-label="Open projector view (kiosk mode)"
              title="Projector view (kiosk)"
              className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 border border-white/35 bg-black/20 px-2.5 text-xs font-bold text-white transition-colors hover:border-golden hover:bg-white/10 md:min-h-10"
            >
              <MonitorPlay className="w-4 h-4 text-golden" aria-hidden="true" />
              <span className="max-lg:hidden">Projector</span>
            </Link>
            <button
              type="button"
              onClick={() => void refreshData()}
              className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 border border-white/35 bg-black/20 px-2.5 text-xs font-bold text-white transition-colors hover:border-golden hover:bg-white/10 md:min-h-10 disabled:cursor-wait disabled:opacity-50"
              aria-label="Refresh session data"
              disabled={refreshing}
            >
              <RefreshCw className={`w-4 h-4 text-golden ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span className="max-lg:hidden">Refresh</span>
            </button>
          </div>
        </div>

        <div className="page-shell space-y-6">
          {refreshError ? (
            <div className="flex flex-col gap-3 border border-red-300 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200 sm:flex-row sm:items-center sm:justify-between" role="alert">
              <div>
                <p className="font-bold">Session data could not be refreshed.</p>
                <p className="mt-1 text-xs">{refreshError}</p>
              </div>
              <Button variant="outline" size="sm" onClick={() => void refreshData()} disabled={refreshing}>Retry refresh</Button>
            </div>
          ) : null}

          <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,28rem)_minmax(0,1fr)]">
          {/* Left: what the professor does during class. */}
          <div ref={stickySide} className="min-w-0 space-y-6 xl:sticky">

          {/* Completed sessions keep the final record only: no QR can be armed. */}
          {isTeacher && sessionStatus === 'completed' && (
            <div className="flex items-start gap-3 border border-zinc-200 border-t-[3px] border-t-maroon bg-white p-4 dark:border-zinc-800 dark:border-t-golden dark:bg-zinc-900">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-maroon dark:text-golden" aria-hidden="true" />
              <div className="min-w-0">
                <h2 className="font-heading text-base font-bold">Session completed</h2>
                <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400" data-testid="attendance-edit-state">
                  {editLock.recorded
                    ? 'Attendance is recorded. A mark changes now only when a student files a dispute or asks for an excuse.'
                    : editLock.deadline
                      ? `You can still correct marks until ${formatDateTime(editLock.deadline)}. After that attendance is recorded and only a dispute or an excuse can change it.`
                      : 'Attendance is final.'}{' '}
                  Download it under Downloads for this class.
                </p>
              </div>
            </div>
          )}

          {/* QR Code Card — in-person single check-in */}
          {isTeacher && !onlineMode && sessionStatus !== 'completed' && <Card className="dark:border-golden/15 dark:bg-surface-dark">
            <CardContent className="p-6">
              <div className="flex items-center gap-2 mb-4">
                <QrCode className="w-5 h-5 text-maroon dark:text-golden" />
                <h2 className="text-base font-bold dark:text-white">QR Code</h2>
              </div>
              <div className="flex flex-col items-center py-4">
                {qrError ? <p className="mb-4 text-sm text-red-600 dark:text-red-300" role="alert">QR image could not be rendered: {qrError}</p> : null}
                {qrDataUrl ? (
                  <>
                    <button
                      type="button"
                      className="cursor-pointer"
                      onClick={() => setShowQrModal(true)}
                      aria-label="Open session QR code in full screen"
                    >
                      <Image src={qrDataUrl} width={180} height={180} unoptimized alt="Scannable session QR code" />
                    </button>
                    {countdown && (
                      <p className={`text-sm mt-2 font-mono ${countdown === 'Grace ended' ? 'text-red-500' : 'text-zinc-500 dark:text-zinc-400'}`}>
                        {countdown.includes('Grace') ? countdown : `Expires in: ${countdown}`}
                      </p>
                    )}
                    <div className="mt-4 flex items-center justify-center gap-2 flex-wrap">
                      <Button
                        variant="outline"
                        size="sm"
                        className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider border-zinc-300 dark:border-zinc-700"
                        onClick={() => setShowQrModal(true)}
                      >
                        <Maximize className="w-3.5 h-3.5" /> Full Screen
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-maroon dark:text-golden border-maroon/30 dark:border-golden/30 hover:bg-maroon/10 dark:hover:bg-golden/10"
                        onClick={handleCopyToken}
                      >
                        {copiedToken ? <Check className="w-3.5 h-3.5 text-green-500" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedToken ? 'Copied!' : 'Copy class code'}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider border-zinc-300 dark:border-zinc-700"
                        onClick={handleDownloadQr}
                      >
                        <Download className="w-3.5 h-3.5 text-maroon dark:text-golden" /> Save Image
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        title="Send the QR picture and code to Messenger or another app"
                        className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider border-zinc-300 dark:border-zinc-700"
                        onClick={(event) => void handleShareQr(event)}
                      >
                        <Send className="w-3.5 h-3.5 text-maroon dark:text-golden" /> Share
                      </Button>
                    </div>
                  </>
                ) : session.isActive ? (
                  <p className="text-sm text-zinc-500 dark:text-zinc-400">Starting the class…</p>
                ) : (
                  <>
                    <p className="text-sm text-zinc-500 dark:text-zinc-400 mb-4">Start the class to show its QR code. The time counts from now.</p>
                    <Button className="bg-maroon hover:bg-maroon-dark dark:bg-golden dark:hover:bg-golden-dark dark:text-maroon-dark flex items-center gap-2" onClick={() => setShowValidityPrompt(true)}>
                      <Play className="w-4 h-4" /> Start class &amp; generate QR
                    </Button>
                  </>
                )}
              </div>
            </CardContent>
          </Card>}

          {/* QR Code Card — online dual checkpoints */}
          {isTeacher && onlineMode && sessionStatus !== 'completed' && (() => {
            const startArmed = Boolean(session.startQrToken)
            const endArmed = Boolean(session.endQrToken)
            const activeArmed = checkpointTab === 'start' ? startArmed : endArmed
            const announcedPin = checkpointTab === 'start' ? startPinPlain : endPinPlain
            const activeExpiry = checkpointTab === 'start' ? session.startTokenExpiresAt : session.endTokenExpiresAt
            // The countdown ticks once per second and reports when the whole
            // window (validity + grace) is over; rendering stays pure.
            const windowOpen = Boolean(activeExpiry) && countdown !== 'Grace ended'
            return (
              <Card className="dark:border-golden/15 dark:bg-surface-dark">
                <CardContent className="p-6">
                  <div className="flex items-center gap-2 mb-4">
                    <QrCode className="w-5 h-5 text-maroon dark:text-golden" />
                    <h2 className="text-base font-bold dark:text-white">Checkpoint QR Codes</h2>
                  </div>
                  <div className="grid grid-cols-2 gap-2 mb-4" role="tablist" aria-label="Attendance checkpoints">
                    {([
                      { key: 'start' as const, label: 'Step 1 · Start QR', armed: startArmed },
                      { key: 'end' as const, label: 'Step 2 · End QR', armed: endArmed },
                    ]).map((step) => (
                      <button
                        key={step.key}
                        type="button"
                        role="tab"
                        aria-selected={checkpointTab === step.key}
                        onClick={() => setCheckpointTab(step.key)}
                        className={`border px-3 py-2 text-xs font-bold uppercase tracking-wider transition-colors ${
                          checkpointTab === step.key
                            ? 'border-maroon bg-maroon text-white dark:border-golden dark:bg-golden dark:text-maroon-dark'
                            : 'border-zinc-300 bg-white text-zinc-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'
                        }`}
                      >
                        {step.label}
                        {step.armed ? <span className="ml-1 text-xs opacity-80">●</span> : null}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-col items-center py-2">
                    {qrError ? <p className="mb-4 text-sm text-red-600 dark:text-red-300" role="alert">QR image could not be rendered: {qrError}</p> : null}
                    {activeArmed && qrDataUrl ? (
                      <>
                        <button
                          type="button"
                          className="cursor-pointer"
                          onClick={() => setShowQrModal(true)}
                          aria-label="Open checkpoint QR code in full screen"
                        >
                          <Image src={qrDataUrl} width={180} height={180} unoptimized alt="Scannable checkpoint QR code" />
                        </button>
                        {countdown && (
                          <p className={`text-sm mt-2 font-mono ${countdown === 'Grace ended' ? 'text-red-500' : 'text-zinc-500 dark:text-zinc-400'}`}>
                            {countdown.includes('Grace') ? countdown : `Expires in: ${countdown}`}
                          </p>
                        )}
                        {announcedPin ? (
                          <div className="mt-3 flex items-center gap-2 border border-golden bg-maroon px-3 py-1.5">
                            <KeyRound className="w-3.5 h-3.5 text-golden" />
                            <span className="text-xs font-bold uppercase tracking-widest text-golden">
                              PIN {announcedPin} · announce aloud
                            </span>
                          </div>
                        ) : null}
                        <div className="mt-4 flex items-center justify-center gap-2 flex-wrap">
                          <Button
                            variant="outline"
                            size="sm"
                            className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider border-zinc-300 dark:border-zinc-700"
                            onClick={() => setShowQrModal(true)}
                          >
                            <Maximize className="w-3.5 h-3.5" /> Full Screen
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-maroon dark:text-golden border-maroon/30 dark:border-golden/30 hover:bg-maroon/10 dark:hover:bg-golden/10"
                            onClick={handleCopyToken}
                          >
                            {copiedToken ? <Check className="w-3.5 h-3.5 text-green-500" /> : <Copy className="w-3.5 h-3.5" />}
                            {copiedToken ? 'Copied!' : 'Copy class code'}
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider border-zinc-300 dark:border-zinc-700"
                            onClick={handleDownloadQr}
                          >
                            <Download className="w-3.5 h-3.5 text-maroon dark:text-golden" /> Save PNG
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            title="Send the QR picture, PIN and code to Messenger or another app"
                            className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider border-zinc-300 dark:border-zinc-700"
                            onClick={(event) => void handleShareQr(event)}
                          >
                            <Send className="w-3.5 h-3.5 text-maroon dark:text-golden" /> Share
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider border-zinc-300 dark:border-zinc-700"
                            onClick={() => openCheckpointPrompt(checkpointTab, { regenerate: true })}
                            disabled={!windowOpen}
                          >
                            <RefreshCw className="w-3.5 h-3.5" /> Regenerate
                          </Button>
                        </div>
                      </>
                    ) : (
                      <>
                        <p className="text-sm text-zinc-500 dark:text-zinc-400 mb-1 text-center max-w-md">
                          {checkpointTab === 'start'
                            ? 'Start the class to show the start-of-class QR. Students scan it once at the beginning of the lecture.'
                            : 'Generate the end-of-class QR in the final 5–10 minutes. Zero grace: late check-outs are rejected.'}
                        </p>
                        <Button
                          className="mt-3 bg-maroon hover:bg-maroon-dark dark:bg-golden dark:hover:bg-golden-dark dark:text-maroon-dark flex items-center gap-2"
                          onClick={() => openCheckpointPrompt(checkpointTab)}
                          disabled={checkpointTab === 'end' && !session.isActive}
                        >
                          <Play className="w-4 h-4" /> {checkpointTab === 'start' ? 'Start class & generate QR' : 'Generate End QR'}
                        </Button>
                        {checkpointTab === 'end' && !session.isActive ? (
                          <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
                            Arm Step 1 before generating the end-of-class QR.
                          </p>
                        ) : null}
                      </>
                    )}
                  </div>
                  <div className="mt-4 flex items-start gap-2 border border-dashed border-maroon/40 p-3 dark:border-golden/30">
                    <ShieldCheck className="mt-0.5 h-4 w-4 text-maroon dark:text-golden" />
                    <p className="text-xs leading-5 text-zinc-500 dark:text-zinc-400">
                      Online checkpoints collect no location (RA 10173). Students may scan from a second device or
                      upload a screenshot — the meeting PIN blocks forwarded screenshots.
                    </p>
                  </div>
                </CardContent>
              </Card>
            )
          })()}

          {/* End Session */}
          {isTeacher && session.isActive && (
            <Button className="w-full bg-red-700 hover:bg-red-800 text-white flex items-center gap-2 py-6" onClick={handleEndSession} disabled={endingSession}>
              <StopCircle className="w-5 h-5" /> {endingSession ? 'Ending Session…' : 'End Session'}
            </Button>
          )}

          {isTeacher && (
            <SessionRoomCard session={session} />
          )}
          {isTeacher && onlineMode && <OnlineMeetingCard session={session} onEdit={() => setEditingDetails(true)} />}

          {/* Session Info */}
          <Card className="dark:border-golden/15 dark:bg-surface-dark">
            <CardContent className="p-6">
              <div className="flex items-center gap-2 mb-4">
                <Timer className="w-5 h-5 text-maroon dark:text-golden" />
                <h2 className="text-base font-bold dark:text-white">Session Info</h2>
              </div>
              <div className="flex gap-6 flex-wrap">
                <div>
                  <p className="text-xs uppercase tracking-[0.5px] text-zinc-500 dark:text-zinc-400 mb-1">Status</p>
                  <Badge
                    className={
                      session.isActive
                        ? 'bg-green-500 text-white'
                        : sessionStatus === 'completed'
                          ? 'bg-zinc-800 text-zinc-100 dark:bg-zinc-200 dark:text-zinc-800'
                          : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400'
                    }
                  >
                    {session.isActive ? 'Active' : sessionStatus === 'completed' ? 'Completed' : 'Scheduled'}
                  </Badge>
                </div>
                {session.isActive && !onlineMode && session.qrValidityMinutes ? (
                  <div>
                    <p className="text-xs uppercase tracking-[0.5px] text-zinc-500 dark:text-zinc-400 mb-1">Grace period</p>
                    <p className="text-sm font-semibold dark:text-white">{session.qrValidityMinutes} min</p>
                  </div>
                ) : null}
                {onlineMode ? (
                  <>
                    <div>
                      <p className="text-xs uppercase tracking-[0.5px] text-zinc-500 dark:text-zinc-400 mb-1">Start checkpoint</p>
                      <p className="text-sm font-semibold dark:text-white">
                        {timerText(session.startQrValiditySeconds ?? Number(DEFAULT_CHECKPOINT_VALIDITY_SECONDS))}
                        {session.startGraceMinutes ? ` · absent after ${session.startGraceMinutes} more min` : ' · absent right after'}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs uppercase tracking-[0.5px] text-zinc-500 dark:text-zinc-400 mb-1">End checkpoint</p>
                      <p className="text-sm font-semibold dark:text-white">{timerText(session.endQrValiditySeconds ?? Number(DEFAULT_CHECKPOINT_VALIDITY_SECONDS))} · no grace</p>
                    </div>
                    <div>
                      <p className="text-xs uppercase tracking-[0.5px] text-zinc-500 dark:text-zinc-400 mb-1">Meeting PIN</p>
                      <p className="text-sm font-semibold dark:text-white">{session.pinRequired ? 'Required on armed checkpoints' : 'Not used'}</p>
                    </div>
                  </>
                ) : (
                  <div>
                    <p className="text-xs uppercase tracking-[0.5px] text-zinc-500 dark:text-zinc-400 mb-1">Grace Period</p>
                    <p className="text-sm font-semibold dark:text-white">{session.gracePeriodMinutes} min</p>
                  </div>
                )}
                <div>
                  <p className="text-xs uppercase tracking-[0.5px] text-zinc-500 dark:text-zinc-400 mb-1">Room</p>
                  <p className="text-sm font-semibold dark:text-white">{session.room || '—'}</p>
                </div>
              </div>
            </CardContent>
          </Card>

          </div>

          {/* Right: who is here, then the evidence and downloads. */}
          <div className="min-w-0 space-y-6">

          {/* Student Roster */}
          <Card className="dark:border-golden/15 dark:bg-surface-dark">
            <CardContent className="p-6">
              <div className="flex items-center gap-2 mb-2">
                <Users className="w-5 h-5 text-maroon dark:text-golden" />
                <h2 className="text-base font-bold dark:text-white">Student Roster</h2>
                <span className="text-xs text-zinc-500 dark:text-zinc-400">({enrolledStudents.length})</span>
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-3">{refreshLabel}</p>

              {/* How much of the class is in */}
              {enrolledStudents.length > 0 ? (
                <div className="mb-3">
                  <p className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
                    <span className="font-semibold dark:text-white">
                      {presentCount + lateCount} of {enrolledStudents.length} attended
                    </span>
                    <span className="font-heading text-lg font-bold dark:text-golden">
                      {Math.round(((presentCount + lateCount) / enrolledStudents.length) * 100)}%
                    </span>
                  </p>
                  <RateMeter rate={((presentCount + lateCount) / enrolledStudents.length) * 100} className="h-2.5" />
                </div>
              ) : null}

              {/* Summary */}
              <div className={`mb-4 grid grid-cols-2 gap-px border border-zinc-200 bg-zinc-200 sm:grid-cols-4 dark:border-zinc-800 dark:bg-zinc-800 ${showIncomplete ? '2xl:grid-cols-7' : '2xl:grid-cols-6'}`}>
                {[
                  { label: 'Present', value: presentCount, color: 'text-present' },
                  { label: 'Late', value: lateCount, color: 'text-maroon dark:text-red-300' },
                  ...(showIncomplete
                    ? [{ label: 'Incomplete', value: incompleteCount, color: 'text-maroon-dark dark:text-golden' }]
                    : []),
                  { label: 'Absent', value: absentCount, color: 'text-maroon-dark dark:text-red-400' },
                  { label: 'Excused', value: excusedCount, color: 'text-maroon dark:text-golden' },
                  { label: 'Not scanned', value: pendingCount, color: 'text-zinc-500 dark:text-zinc-400' },
                  { label: 'Disputed', value: disputedCount, color: 'text-maroon dark:text-golden' },
                ].map((s) => (
                  <div key={s.label} className={`bg-white py-2 text-center last:max-sm:col-span-2 last:sm:max-2xl:col-span-2 dark:bg-zinc-900 ${s.value === 0 ? '[&>p:first-child]:opacity-35' : ''}`}>
                    <p className={`font-heading text-2xl font-bold ${s.color}`}>{s.value}</p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">{s.label}</p>
                  </div>
                ))}
              </div>

              {onlineMode ? (
                <p className="mb-3 text-xs text-zinc-600 dark:text-zinc-400" data-testid="incomplete-explainer">
                  <strong>Incomplete</strong> means the student scanned one of the two QR codes. They become present (or
                  late) as soon as they scan the other, and absent if the class ends first.
                </p>
              ) : null}

              {/* Filters */}
              <div className="flex gap-2 mb-4 flex-wrap">
                {(['all', 'present', 'late', 'incomplete', 'absent', 'excused', 'pending', 'disputed'] as const)
                  .filter((f) => f !== 'incomplete' || showIncomplete)
                  .map((f) => (
                  <button
                    key={f}
                    className={`px-3 py-1 text-xs border ${filter === f ? 'bg-maroon dark:bg-golden border-maroon dark:border-golden text-white dark:text-maroon-dark' : 'bg-zinc-100 dark:bg-surface-dark border-zinc-300 dark:border-golden/15 text-zinc-500 dark:text-zinc-400'}`}
                    onClick={() => setFilter(f)}
                  >
                    {rosterLabel(f)}
                  </button>
                ))}
              </div>

              {/* Student List */}
              {enrolledStudents.length === 0 ? (
                <p className="text-center py-8 text-zinc-500 dark:text-zinc-400">No enrolled students.</p>
              ) : (
                <div className="space-y-1">
                  {enrolledStudents.map((student) => {
                    const record = studentMap.get(student.id)
                    const status = (record?.status ?? 'pending') as AttendanceStatus
                    if (filter !== 'all' && status !== filter) return null
                    return (
                      <button
                        key={student.id}
                        type="button"
                        className={`w-full min-h-11 flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 border-b border-zinc-100 dark:border-zinc-800 text-left ${isTeacher ? 'lift-row cursor-pointer' : 'cursor-default'}`}
                        onClick={() => {
                          if (isTeacher) {
                            setSelectedStudent(student)
                            setCardFlipped(false)
                          }
                        }}
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <Monogram name={student.fullName} size="sm" />
                          <div className="min-w-0">
                            <p className="break-words text-sm font-semibold dark:text-white">{student.fullName}</p>
                            <p className="text-xs text-zinc-500 dark:text-zinc-400">{student.studentId}</p>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          {onlineMode ? (
                            <span className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wider">
                              <span
                                className={`px-1.5 py-0.5 border ${
                                  record?.checkInStatus
                                    ? record.checkInStatus === 'late'
                                      ? 'border-maroon bg-maroon text-white'
                                      : 'border-golden bg-golden/20 text-maroon dark:text-golden'
                                    : 'border-zinc-300 text-zinc-400 dark:border-zinc-700'
                                }`}
                                title={record?.checkInTime ? `Check-in: ${formatTimeOfDay(record.checkInTime)}` : 'No check-in'}
                              >
                                In{record?.checkInStatus === 'late' ? ' · late' : record?.checkInStatus ? ' ✓' : ' —'}
                              </span>
                              <span
                                className={`px-1.5 py-0.5 border ${
                                  record?.checkOutStatus
                                    ? 'border-golden bg-golden text-maroon-dark'
                                    : 'border-zinc-300 text-zinc-400 dark:border-zinc-700'
                                }`}
                                title={record?.checkOutTime ? `Check-out: ${formatTimeOfDay(record.checkOutTime)}` : 'No check-out'}
                              >
                                Out{record?.checkOutStatus ? ' ✓' : ' —'}
                              </span>
                            </span>
                          ) : null}
                          <ImportedLabel importId={record?.importId} />
                          {record?.manuallySet && <Edit3 className="w-3.5 h-3.5 text-maroon dark:text-golden" />}
                          <span className={`px-2 py-0.5 text-xs font-semibold ${STATUS_STYLES[status] || STATUS_STYLES.pending}`}>
                            {rosterLabel(status)}
                          </span>
                          {isTeacher && <ChevronRight className="w-4 h-4 text-zinc-300 dark:text-zinc-600" />}
                        </div>
                      </button>
                    )
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Google Meet / Teams attendance: a report beside the class, never a mark. */}
          {isTeacher && (onlineMode || session.heldOnline) ? (
            <MeetingAttendancePanel session={session} students={enrolledStudents} />
          ) : null}

          {/* What can be downloaded from this class */}
          {isTeacher && sessionStatus !== 'scheduled' && (
            <section aria-labelledby="downloads-heading">
              <h2 id="downloads-heading" className="mb-3 flex items-center gap-2.5 font-heading text-base font-bold">
                <span aria-hidden="true" className="h-4 w-[3px] bg-golden" />
                Downloads for this class
              </h2>
              <div className="grid gap-4 md:grid-cols-2">
                {sessionStatus === 'completed' ? (
                  <DocumentCard
                    title="Attendance sheet"
                    description="Every student’s final status and check-in time."
                    icon={<FileSpreadsheet />}
                  >
                    <Button size="sm" disabled={exportingFormat !== null} onClick={() => void handleExportAttendance('pdf')}>
                      <FileText className="w-3.5 h-3.5" /> Export PDF
                    </Button>
                    <Button variant="outline" size="sm" disabled={exportingFormat !== null} onClick={() => void handleExportAttendance('csv')}>
                      <FileDown className="w-3.5 h-3.5" /> Export CSV
                    </Button>
                  </DocumentCard>
                ) : null}
                <DocumentCard
                  title="Class monitoring form"
                  description="Your class list with each check-in time where a signature would be. Add activities, teaching strategy and the online meeting in Class details."
                  icon={<ClipboardList />}
                >
                  <ClassFormButton sessionId={session.id} label={session.date} text="Download form" />
                  <Button variant="outline" size="sm" onClick={() => setEditingDetails(true)}>
                    Class details
                  </Button>
                </DocumentCard>
              </div>
            </section>
          )}

          {/* Proof that the class met: photos in the room, or screenshots of the online meeting. */}
          <Card id="proof" ref={showProofWhenAsked} className="scroll-mt-20 dark:border-golden/15 dark:bg-surface-dark">
            <CardContent className="p-6">
              <ClassProofPanel
                session={session}
                online={onlineMode || Boolean(session.heldOnline)}
                proofs={proofsOfClass}
                uploader={isTeacher ? user : undefined}
                onUploaded={async () => setProofsOfClass(await api.getProofsOfClass(session.id))}
                onDelete={isTeacher ? handleDeleteProof : undefined}
                isDeleting={(proof) => isPending(`proof:${proof.id}`)}
              />
            </CardContent>
          </Card>

          {/* Check-in map: face-to-face classes only (online classes collect no location). */}
          {!onlineMode ? (
            <Card className="dark:border-golden/15 dark:bg-surface-dark">
              <CardContent className="p-6">
                <CampusMap
                  session={session}
                  records={records}
                  isActive={session.isActive}
                  refreshLabel={refreshLabel}
                  students={enrolledStudents}
                />
              </CardContent>
            </Card>
          ) : null}

          </div>
          </div>

          {editingDetails && (
            <ClassDetailsDialog
              sessionId={session.id}
              label={`${session.date} · ${session.startTime}-${session.endTime}`}
              onClose={() => setEditingDetails(false)}
              onSaved={() => {
                addNotification('success', 'Class details saved', 'They will print on the monitoring form.')
                // The meeting link shown on this page may have changed.
                void refreshData()
              }}
            />
          )}
        </div>
      </div>

      <Dialog open={isTeacher && showValidityPrompt} onOpenChange={setShowValidityPrompt}>
        <DialogContent className="w-[92vw] max-h-[92vh] overflow-y-auto max-w-sm dark:bg-surface-dark dark:border-golden/15 p-8">
          <DialogHeader className="items-center text-center">
            <Timer className="w-10 h-10 text-maroon dark:text-golden mx-auto mb-3" />
            <DialogTitle className="dark:text-white">Start class</DialogTitle>
            <DialogDescription className="text-xs text-center">
              Within the grace period students are present. After it, scans count as late until the absent time; then check-in closes and the rest are absent.
            </DialogDescription>
          </DialogHeader>
            <div className="space-y-4 mb-6">
              {schoolTiming.locked ? <SchoolTimingNote /> : null}
              <MinuteChoices
                label="Grace period"
                hint="Counted from when you start the QR. Students who scan within this time are present."
                choices={schoolTiming.locked ? [schoolTiming.validityMinutes] : withMinuteChoice(QR_VALIDITY_MINUTE_CHOICES, schoolTiming.validityMinutes)}
                value={Number(validityMinutes)}
                disabled={schoolTiming.locked}
                onChange={(minutes) => setValidityMinutes(String(minutes))}
              />
              <MinuteChoices
                label="Considered absent after"
                hint="Counted after the grace period. Scans until then are late; after it students are absent. None: absent right after the grace period."
                choices={schoolTiming.locked ? [schoolTiming.graceMinutes] : withMinuteChoice(QR_GRACE_MINUTE_CHOICES, schoolTiming.graceMinutes)}
                value={Number(graceMinutes)}
                disabled={schoolTiming.locked}
                onChange={(minutes) => setGraceMinutes(String(minutes))}
              />
              {session.mode !== 'online' && codeEntryAvailable ? (
                <div className="flex items-start justify-between gap-4 border border-zinc-200 p-3 text-left dark:border-zinc-700">
                  <div>
                    <Label htmlFor="allow-code-entry" className="text-sm font-semibold">
                      Let students type or upload the code
                    </Label>
                    <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                      Off: students must scan the QR on the screen with the camera. On: they can also paste the
                      class code or upload a QR photo (they still need to be in the class area).
                    </p>
                  </div>
                  <Switch id="allow-code-entry" checked={allowCodeEntry} onCheckedChange={setAllowCodeEntry} />
                </div>
              ) : null}
            </div>
            <div className="flex gap-3">
              <Button variant="outline" className="flex-1" onClick={() => setShowValidityPrompt(false)}>Cancel</Button>
              <Button
                className="flex-1 bg-maroon hover:bg-maroon-dark dark:bg-golden dark:hover:bg-golden-dark dark:text-maroon-dark"
                onClick={() => void handleGenerateQr(false)}
                disabled={generatingQr}
              >
                {generatingQr ? 'Starting…' : 'Start class'}
              </Button>
            </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={isTeacher && teacherLocationConflict !== null}
        onOpenChange={(open) => {
          if (!open) {
            const epoch = teacherConflictEpochRef.current
            if (epoch) requestCoordinatorRef.current.abortMutation(epoch)
            teacherConflictEpochRef.current = 0
            setTeacherLocationConflict(null)
          }
        }}
      >
        <DialogContent className="w-[92vw] max-h-[92vh] overflow-y-auto max-w-sm dark:bg-surface-dark dark:border-golden/15 p-8" role="alertdialog">
          <DialogHeader className="items-center text-center">
            <ShieldCheck className="w-10 h-10 text-maroon dark:text-golden mx-auto mb-3" />
            <DialogTitle className="dark:text-white">Outside the class area</DialogTitle>
            <DialogDescription className="text-center text-sm">
              Your device is {teacherLocationConflict?.distanceMeters ?? 0} m from the classroom geofence (allowed:
              {' '}
              {teacherLocationConflict?.allowedDistanceMeters ?? 150} m). You can still activate in person — the
              confirmation is recorded in the institutional audit log.
            </DialogDescription>
          </DialogHeader>
          <div className="flex gap-3">
            <Button
              variant="outline"
              className="flex-1"
              onClick={() => {
                const epoch = teacherConflictEpochRef.current
                if (epoch) requestCoordinatorRef.current.abortMutation(epoch)
                teacherConflictEpochRef.current = 0
                setTeacherLocationConflict(null)
              }}
            >
              Cancel
            </Button>
            <Button
              className="flex-1 bg-maroon hover:bg-maroon-dark dark:bg-golden dark:hover:bg-golden-dark dark:text-maroon-dark"
              disabled={generatingQr}
              onClick={() => {
                const epoch = teacherConflictEpochRef.current
                if (epoch) requestCoordinatorRef.current.abortMutation(epoch)
                teacherConflictEpochRef.current = 0
                setTeacherLocationConflict(null)
                void handleGenerateQr(true)
              }}
            >
              {generatingQr ? 'Activating…' : 'Activate anyway'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={isTeacher && showQrModal && Boolean(qrDataUrl)} onOpenChange={setShowQrModal}>
        <DialogContent className="w-[92vw] max-h-[92vh] overflow-y-auto max-w-lg border-2 border-zinc-300 dark:border-zinc-800 p-8 flex flex-col items-center gap-6 shadow-2xl">
          {qrDataUrl && (
            <>
            <div className="text-center">
              <p className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                {onlineMode
                  ? `${checkpointTab === 'start' ? 'Start-of-class check-in' : 'End-of-class check-out'} QR`
                  : 'Class Session QR Code'}
              </p>
              <DialogTitle className="text-xl text-maroon dark:text-golden">{session.subjectName}</DialogTitle>
              <DialogDescription className="sr-only">
                Full-screen QR code for students to scan for this attendance session.
              </DialogDescription>
            </div>

            <div className="p-4 bg-white border border-zinc-200 shadow-inner">
              <Image src={qrDataUrl} width={340} height={340} unoptimized alt="Scannable session QR code" />
            </div>

            {qrToken && (onlineMode || decodeTokenPayload(qrToken)?.allowCodeEntry) ? (
              <p className="font-mono text-2xl font-bold tracking-[0.3em] text-maroon dark:text-golden" aria-label="Class code">
                {shortClassCode(qrToken)}
              </p>
            ) : null}

            {onlineMode && (checkpointTab === 'start' ? startPinPlain : endPinPlain) ? (
              <div className="flex items-center gap-2 border border-golden bg-maroon px-4 py-2">
                <KeyRound className="w-4 h-4 text-golden" />
                <span className="text-sm font-bold uppercase tracking-widest text-golden">
                  PIN {checkpointTab === 'start' ? startPinPlain : endPinPlain} · announce aloud
                </span>
              </div>
            ) : null}

            {countdown && (
              <p className={`text-sm font-mono font-bold tracking-widest uppercase ${countdown === 'Grace ended' ? 'text-red-500' : 'text-zinc-400'}`}>
                {countdown.includes('Grace') ? countdown : `Expires in: ${countdown}`}
              </p>
            )}

            <div className="flex items-center gap-3 w-full">
              <Button
                variant="outline"
                onClick={handleCopyToken}
                className="flex-1 rounded-none border-zinc-300 dark:border-zinc-700 text-xs font-bold uppercase tracking-widest text-maroon dark:text-golden"
              >
                {copiedToken ? <Check className="w-4 h-4 mr-2 text-green-500" /> : <Copy className="w-4 h-4 mr-2" />}
                {copiedToken ? 'Copied!' : 'Copy class code'}
              </Button>
              <Button
                onClick={handleDownloadQr}
                className="flex-1 rounded-none bg-maroon hover:bg-maroon-dark text-white text-xs font-bold uppercase tracking-widest"
              >
                <Download className="w-4 h-4 mr-2 text-maroon dark:text-golden" /> Save Image
              </Button>
            </div>
            <Button
              variant="outline"
              onClick={(event) => void handleShareQr(event)}
              className="w-full rounded-none border-zinc-300 dark:border-zinc-700 text-xs font-bold uppercase tracking-widest"
            >
              <Send className="w-4 h-4 mr-2 text-maroon dark:text-golden" /> Share to Messenger
            </Button>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={isTeacher && showCheckpointPrompt} onOpenChange={setShowCheckpointPrompt}>
        <DialogContent className="w-[92vw] max-h-[92vh] overflow-y-auto max-w-sm dark:bg-surface-dark dark:border-golden/15 p-8">
          <DialogHeader className="items-center text-center">
            <KeyRound className="w-10 h-10 text-maroon dark:text-golden mx-auto mb-3" />
            <DialogTitle className="dark:text-white">
              {regeneratingCheckpoint
                ? `Regenerate ${checkpointTab === 'start' ? 'start' : 'end'} QR`
                : checkpointTab === 'start'
                  ? 'Start class'
                  : 'Generate end QR'}
            </DialogTitle>
            <DialogDescription className="text-xs text-center">
              {checkpointTab === 'start'
                ? 'Students scan this when the online class starts. It stays open for the time you pick, with an optional late window.'
                : 'Students scan this when you finish teaching. Anyone who misses either QR code is marked absent.'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 mb-6">
            {schoolTiming.locked ? <SchoolTimingNote /> : null}
            <MinuteChoices
              label="QR timer"
              hint="The QR code stays open this long, counting down on screen."
              choices={schoolTiming.locked ? [schoolTiming.onlineMinutes] : withMinuteChoice(ONLINE_CHECKPOINT_MINUTE_CHOICES, schoolTiming.onlineMinutes)}
              value={Math.round(Number(checkpointValiditySeconds) / 60)}
              disabled={schoolTiming.locked}
              onChange={(minutes) => setCheckpointValiditySeconds(String(minutes * 60))}
            />
            {checkpointTab === 'start' ? (
              <MinuteChoices
                label="Considered absent after"
                hint="Optional, counted after the QR timer. Scans until then are late; after it students are absent."
                choices={schoolTiming.locked ? [schoolTiming.onlineGraceMinutes] : withMinuteChoice(ONLINE_START_GRACE_MINUTE_CHOICES, schoolTiming.onlineGraceMinutes)}
                value={Number(checkpointGraceMinutes)}
                disabled={schoolTiming.locked}
                onChange={(minutes) => setCheckpointGraceMinutes(String(minutes))}
              />
            ) : null}
            <div className="border border-zinc-200 p-3 dark:border-zinc-700">
              <label className="flex items-center gap-2 cursor-pointer text-xs font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-300">
                <input
                  type="checkbox"
                  checked={checkpointPinRequired}
                  onChange={(e) => {
                    setCheckpointPinRequired(e.target.checked)
                    if (!e.target.checked) setCheckpointPin('')
                  }}
                  className="h-4 w-4 accent-maroon"
                />
                Require meeting PIN
              </label>
              {checkpointPinRequired ? (
                <div className="mt-3 space-y-2">
                  <div className="flex items-center gap-2">
                    <Input
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={4}
                      value={checkpointPin}
                      onChange={(e) => setCheckpointPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      placeholder="2–4 digits"
                      className="w-full text-center font-bold tracking-[0.3em]"
                      aria-label="Meeting PIN"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setCheckpointPin(randomMeetingPin(3, (length) => crypto.getRandomValues(new Uint8Array(length))))}
                      className="shrink-0"
                    >
                      Auto
                    </Button>
                  </div>
                  <p className="text-xs leading-5 text-zinc-500 dark:text-zinc-400">
                    Announce this PIN verbally in the meeting. Screenshots cannot carry audio.
                  </p>
                </div>
              ) : null}
            </div>
            {checkpointPinError ? (
              <p className="text-xs font-semibold text-red-600 dark:text-red-300" role="alert">
                {checkpointPinError}
              </p>
            ) : null}
          </div>
          <div className="flex gap-3">
            <Button variant="outline" className="flex-1" onClick={() => setShowCheckpointPrompt(false)}>
              Cancel
            </Button>
            <Button
              className="flex-1 bg-maroon hover:bg-maroon-dark dark:bg-golden dark:hover:bg-golden-dark dark:text-maroon-dark"
              onClick={() => void handleGenerateCheckpointQr()}
              disabled={generatingQr}
            >
              {generatingQr
                ? 'Starting…'
                : regeneratingCheckpoint
                  ? 'Regenerate'
                  : checkpointTab === 'start'
                    ? 'Start class'
                    : 'Generate'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {pendingStatus ? (
        <StatusChangeDialog
          studentName={pendingStatus.studentName}
          context="this class meeting"
          current={pendingStatus.current}
          initial={pendingStatus.next}
          onClose={() => setPendingStatus(null)}
          onConfirm={(status) => {
            setPendingStatus(null)
            void handleSetStudentStatus(pendingStatus.studentId, status)
          }}
        />
      ) : null}

      {/* Student detail & attendance management modal */}
      <Dialog
        open={Boolean(selectedStudent)}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedStudent(null)
            setCardFlipped(false)
          }
        }}
      >
        <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto bg-white dark:bg-brand-black border border-zinc-200 dark:border-zinc-800 p-6">
          {selectedStudent && (
            <div className="space-y-5">
              <DialogHeader className="text-left">
                <DialogTitle className="text-xl font-heading font-bold text-maroon-dark dark:text-white flex items-center justify-between">
                  <span>{selectedStudent.fullName}</span>
                </DialogTitle>
                <DialogDescription className="text-xs text-zinc-500 dark:text-zinc-400">
                  Student Profile & Session Attendance Control
                </DialogDescription>
              </DialogHeader>

              {/* Flippable Virtual ID Card */}
              <div className="flex flex-col items-center">
                <div
                  className="relative w-full max-w-md aspect-[1.586/1] cursor-pointer group perspective-[2000px] select-none"
                  onClick={() => setCardFlipped(!cardFlipped)}
                  title="Click card to flip"
                >
                  <div
                    className={`w-full h-full relative transition-transform duration-700 [transform-style:preserve-3d] ${
                      cardFlipped ? '[transform:rotateY(180deg)]' : ''
                    }`}
                  >
                    {/* Front Face */}
                    <div className="absolute inset-0 w-full h-full [backface-visibility:hidden] bg-white dark:bg-id-paper-dark border-2 border-maroon dark:border-golden shadow-md overflow-hidden flex flex-col">
                      {/* Institution header */}
                      <div className="bg-maroon px-4 py-2 flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800">
                        <InstitutionHeaderLines
                          nameClassName="text-[10px] font-bold text-golden tracking-wider leading-none"
                          campusClassName="text-[8px] font-medium text-white/80 tracking-[2px] mt-0.5 leading-none"
                        />
                        <div className="w-7 h-7 bg-white/15 flex items-center justify-center">
                          <School className="w-4 h-4 text-white" />
                        </div>
                      </div>

                      {/* Body */}
                      <div className="flex-1 flex p-3 items-center gap-4 relative bg-id-paper dark:bg-id-paper-dark">
                        <div
                          className="absolute inset-0 opacity-[0.03] dark:opacity-[0.05] pointer-events-none"
                          style={{
                            backgroundImage: 'url(/brand-mark.png)',
                            backgroundPosition: 'center',
                            backgroundSize: 'contain',
                            backgroundRepeat: 'no-repeat',
                          }}
                        />
                        <div className="w-16 h-22 bg-maroon dark:bg-golden flex items-center justify-center shrink-0 border border-zinc-300 dark:border-zinc-800 shadow-sm">
                          <span className="text-xl font-heading font-bold text-white dark:text-maroon-dark">
                            {selectedStudent.fullName
                              .split(' ')
                              .map((w) => w[0])
                              .join('')
                              .slice(0, 2)
                              .toUpperCase()}
                          </span>
                        </div>
                        <div className="min-w-0 flex-1 flex flex-col justify-center">
                          <h3 className="truncate text-sm font-heading font-bold text-zinc-900 dark:text-white leading-tight uppercase">
                            {selectedStudent.fullName}
                          </h3>
                          <p className="text-xs font-mono font-bold text-maroon dark:text-golden mt-0.5">
                            {selectedStudent.studentId}
                          </p>
                          <hr className="my-2 border-zinc-200 dark:border-zinc-700" />
                          <div className="grid grid-cols-2 gap-2 text-left">
                            <div>
                              <p className="text-[7px] uppercase tracking-widest text-zinc-500 font-bold">Program</p>
                              <p className="text-[10px] font-bold text-zinc-900 dark:text-white truncate">
                                {selectedStudent.program || 'N/A'}
                              </p>
                            </div>
                            <div>
                              <p className="text-[7px] uppercase tracking-widest text-zinc-500 font-bold">Year Level</p>
                              <p className="text-[10px] font-bold text-zinc-900 dark:text-white">
                                {selectedStudent.yearLevel ? `Year ${selectedStudent.yearLevel}` : 'N/A'}
                              </p>
                            </div>
                            <div>
                              <p className="text-[7px] uppercase tracking-widest text-zinc-500 font-bold">Validity</p>
                              <p className="text-[10px] font-bold text-zinc-900 dark:text-white">2026-2027</p>
                            </div>
                          </div>
                        </div>
                      </div>
                      <HologramOverlay deviceId={selectedStudent.boundDeviceId} tone="light" />
                    </div>

                    {/* Back Face */}
                    <div className="absolute inset-0 w-full h-full [backface-visibility:hidden] [transform:rotateY(180deg)] bg-id-paper dark:bg-id-paper-dark border-2 border-maroon dark:border-golden shadow-md overflow-hidden flex flex-col">
                      {/* Magnetic Stripe */}
                      <div className="bg-zinc-950 h-8 w-full mt-3"></div>

                      {/* Content */}
                      <div className="flex-1 p-3 flex text-zinc-950 dark:text-zinc-50 gap-3 bg-id-paper dark:bg-id-paper-dark">
                        <div className="w-2/3 flex flex-col justify-between">
                          <div>
                            <p className="text-[8px] font-bold text-maroon dark:text-golden uppercase tracking-wider mb-0.5">Conditions of Use</p>
                            <p className="text-[7px] text-zinc-600 dark:text-zinc-400 leading-snug text-justify">
                              This ID card is non-transferable and must be presented upon entry to university premises. Return found card to OSA.
                            </p>
                          </div>
                          <div className="mt-auto">
                            <p className="text-[7px] uppercase tracking-widest text-zinc-500 font-bold">In case of emergency:</p>
                            <div className="border-b border-zinc-300 dark:border-zinc-700 h-3.5 mt-0.5"></div>
                          </div>
                        </div>

                        <div className="w-1/3 flex flex-col items-center justify-center border-l border-dashed border-zinc-300 dark:border-zinc-700 pl-3">
                          <div className="w-14 h-14 bg-white border border-zinc-300 dark:border-zinc-700 flex items-center justify-center p-1 shadow-sm">
                            <div className="grid grid-cols-5 grid-rows-5 w-full h-full gap-[1px]" aria-hidden="true">
                              {Array.from({ length: 25 }).map((_, i) => (
                                <div key={i} className={`bg-zinc-950 ${(i * 17 + 5) % 3 === 0 ? 'opacity-100' : 'opacity-0'}`}></div>
                              ))}
                            </div>
                          </div>
                          <p className="text-[6px] font-mono mt-1 text-zinc-400 dark:text-zinc-500 text-center tracking-widest uppercase">SCAN TO VERIFY</p>
                        </div>
                      </div>
                      <HologramOverlay deviceId={selectedStudent.boundDeviceId} tone="light" />
                    </div>
                  </div>
                </div>
                <p className="text-center text-xs text-zinc-500 dark:text-zinc-400 font-bold uppercase tracking-wider mt-2">
                  Click card to flip
                </p>
              </div>

              {/* Current Session Attendance Status Selector */}
              {(() => {
                const curRec = session
                  ? records.find((r) => r.studentId === selectedStudent.id && r.sessionId === session.id)
                  : null
                const curStatus = (curRec?.status ?? 'pending') as AttendanceStatus
                return (
                  <div className="border border-zinc-200 dark:border-zinc-800 p-4 bg-zinc-50/50 dark:bg-zinc-900/50 space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-xs font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
                          Current Session Status
                        </span>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                          Set attendance status for this meeting
                        </p>
                      </div>
                      <span className={`px-2.5 py-1 text-xs font-bold ${STATUS_STYLES[curStatus] || STATUS_STYLES.pending}`}>
                        {rosterLabel(curStatus)}
                      </span>
                    </div>

                    {onlineMode && curRec ? (
                      <div className="text-xs text-zinc-600 dark:text-zinc-400 bg-white dark:bg-zinc-800/80 p-2.5 border border-zinc-200 dark:border-zinc-700/60 flex items-center justify-between">
                        <span>
                          <strong>Check-in:</strong> {curRec.checkInTime ? formatTimeOfDay(curRec.checkInTime) : 'None'}
                          {curRec.checkInStatus === 'late' ? ' (Late)' : ''}
                        </span>
                        <span>
                          <strong>Check-out:</strong> {curRec.checkOutTime ? formatTimeOfDay(curRec.checkOutTime) : 'None'}
                        </span>
                      </div>
                    ) : null}

                    {editLock.recorded ? (
                      <p data-testid="attendance-recorded-note" className="border-l-[3px] border-maroon bg-maroon/[0.05] px-3 py-2 text-xs text-zinc-700 dark:border-golden dark:bg-golden/10 dark:text-zinc-300">
                        Attendance for this class is recorded, so marks can no longer be changed by hand. The student can file a dispute or ask for an excuse.
                      </p>
                    ) : (
                    <div className="grid grid-cols-3 gap-2 pt-1">
                      {(['present', 'late', 'absent'] as const).map((statusOption) => {
                        const isCurrent = curStatus === statusOption
                        const isBusy = isPending(`status:${selectedStudent.id}`)
                        return (
                          <Button
                            key={statusOption}
                            type="button"
                            size="sm"
                            variant={isCurrent ? 'default' : 'outline'}
                            disabled={isBusy}
                            aria-pressed={isCurrent}
                            onClick={() => {
                              if (isCurrent) return
                              const queue = reviewQueueFor(curStatus)
                              if (queue) {
                                addNotification(
                                  'info',
                                  'Resolve it in its queue',
                                  `This record is ${curStatus}. Change it from the ${queue} page.`,
                                )
                                return
                              }
                              setPendingStatus({
                                studentId: selectedStudent.id,
                                studentName: selectedStudent.fullName,
                                current: curStatus,
                                next: statusOption,
                              })
                            }}
                            className={`h-9 capitalize font-bold text-xs transition-all ${
                              isCurrent
                                ? statusOption === 'present'
                                  ? 'bg-golden text-maroon-dark hover:bg-golden-dark ring-2 ring-golden/50'
                                  : statusOption === 'late'
                                    ? 'bg-maroon text-white hover:bg-maroon-dark ring-2 ring-maroon/50'
                                    : 'bg-maroon-dark text-white hover:bg-black ring-2 ring-maroon-dark/50'
                                : 'hover:bg-zinc-100 dark:hover:bg-zinc-800'
                            }`}
                          >
                            {isBusy && isCurrent ? 'Saving…' : statusOption}
                          </Button>
                        )
                      })}
                    </div>
                    )}
                  </div>
                )
              })()}

              {/* Administrative Controls */}
              {isTeacher ? (
                <div className="border-t border-zinc-200 dark:border-zinc-800 pt-4 space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
                    Administrative Controls
                  </h4>
                  <div className="flex flex-col items-center">
                    <StudentGovernanceActions
                      student={selectedStudent}
                      sectionId={session?.sectionId || null}
                      permissions={user?.delegatedPermissions}
                      onChanged={async () => {
                        if (selectedStudent) {
                          const refreshed = await api.getStudent(selectedStudent.id)
                          if (refreshed) setSelectedStudent(refreshed)
                        }
                        void refreshData()
                      }}
                    />
                  </div>
                </div>
              ) : null}

              {/* Footer */}
              <div className="border-t border-zinc-200 dark:border-zinc-800 pt-4 flex items-center justify-between gap-3">
                {session?.sectionId ? (
                  <Link
                    href={`/faculty/students/${selectedStudent.id}?sectionId=${session.sectionId}`}
                    className="text-xs text-maroon dark:text-golden hover:underline font-semibold flex items-center gap-1"
                  >
                    Full profile & attendance history &rarr;
                  </Link>
                ) : (
                  <div />
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSelectedStudent(null)
                    setCardFlipped(false)
                  }}
                >
                  Close
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Mounted only while open so maplibre's chunk loads on demand. */}
      {radarOpen ? (
        <GeofenceRadarModal
          open={radarOpen}
          onOpenChange={setRadarOpen}
          session={session}
          records={records}
          students={enrolledStudents}
        />
      ) : null}

      {/* F7 demo surface — flag-gated; env defaults off in production builds. */}
      {process.env.NEXT_PUBLIC_ENABLE_OUTAGE_SIMULATOR === 'true' ? <OutageSimulator /> : null}
    </div>
  )
}
