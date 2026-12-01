'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { AlertTriangle, FileDown, FileSpreadsheet, Loader2 } from 'lucide-react'
import {
  MONITORING_FORM_LIMITS,
  formatCampusDate,
  monitoringMonthLabel,
  type MonitoringFormClass,
  type MonitoringFormPreview,
  type User,
} from '@polycheck/shared'
import { api, requestUserLogout } from '@/lib/api-client'
import { downloadMonthlyMonitoringCsv, downloadMonthlyMonitoringForm } from '@/lib/download'
import {
  classTimeLabel,
  meetingChanged,
  meetingUpdate,
  monthChoices,
  savedMeeting,
  type MeetingDraft,
} from '@/lib/monitoring-form'
import { meetingLinkIssue } from '@/components/sessions/MeetingFields'
import { MonthClassRow } from '@/components/monitoring-form/MonthClassRow'
import { ClassProofDialog } from '@/components/proofs/ClassProofDialog'
import { LoadingSpinner, ErrorDisplay } from '@/lib/hooks'
import { useNotifications } from '@/lib/notifications'
import { describeMutationError } from '@/lib/run-mutation'
import { PageHeader } from '@/components/list/ListParts'
import { Sidebar } from '@/components/layout/sidebar'
import { ClassDetailsDialog } from '@/components/monitoring-form/ClassDetailsDialog'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { signedInAs, isStaff } from '@/lib/signed-in'
import { PageLoading } from '@/components/layout/PageLoading'

const CARD_CLASSES = 'mb-6 border-t-4 border-t-maroon dark:border-t-golden'

export default function MonitoringFormPage() {
  const params = useParams()
  const router = useRouter()
  const sectionId = params.id as string
  const { addNotification } = useNotifications()
  const [user, setUser] = useState<User | null>(signedInAs<User>(isStaff))
  const [preview, setPreview] = useState<MonitoringFormPreview | null>(null)
  const [month, setMonth] = useState<string | undefined>()
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [submitted, setSubmitted] = useState(() => formatCampusDate())
  const [attachSheets, setAttachSheets] = useState(true)
  const [downloading, setDownloading] = useState(false)
  const [editing, setEditing] = useState<MonitoringFormClass | null>(null)
  const [printedName, setPrintedName] = useState('')
  const [saving, setSaving] = useState(false)
  // Meetings typed on the rows and not saved yet, by class.
  const [drafts, setDrafts] = useState<Record<string, MeetingDraft>>({})
  const [savingMeetings, setSavingMeetings] = useState(false)
  const [proofFor, setProofFor] = useState<MonitoringFormClass | null>(null)
  const [downloadingCsv, setDownloadingCsv] = useState(false)
  // A slower answer for a month chosen earlier must not replace the newer one.
  const request = useRef(0)
  // Typed but unsaved text survives a reload of the same section, for example after editing one class.
  const filled = useRef(false)

  useEffect(() => {
    const current = api.getCurrentUser()
    if (!current || (current.role !== 'teacher' && current.role !== 'super_admin')) {
      router.push('/')
      return
    }
    setUser(current)
  }, [router])

  const load = useCallback(
    async (chosen?: string) => {
      const mine = ++request.current
      setLoading(true)
      setLoadError(null)
      try {
        const loaded = await api.getMonitoringForm(sectionId, chosen)
        if (mine !== request.current) return
        setPreview(loaded)
        setMonth(loaded.month)
        if (!filled.current) {
          filled.current = true
          setPrintedName(loaded.printedName ?? '')
        }
      } catch (error) {
        if (mine === request.current) {
          setLoadError(describeMutationError(error, 'The monitoring form could not be loaded.'))
        }
      } finally {
        if (mine === request.current) setLoading(false)
      }
    },
    [sectionId],
  )

  useEffect(() => {
    void load()
  }, [load])

  const logout = () => {
    void requestUserLogout().then((outcome) => {
      if (outcome.loggedOut) router.push('/')
    })
  }

  // Leaving the page would lose what was pasted, so the browser asks first.
  const unsaved = Object.keys(drafts).length > 0
  useEffect(() => {
    if (!unsaved) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [unsaved])

  if (!user) return <PageLoading />

  const canEdit = preview?.canEdit ?? false
  const changed = preview !== null && printedName.trim() !== (preview.printedName ?? '')
  const needsAttention = preview?.classes.filter((item) => item.warnings.length > 0).length ?? 0
  // Saved by older versions for the whole section; online classes without their own meeting still use it.
  const sectionMeeting = [preview?.onlinePlatform, preview?.meetingLink].filter(Boolean).join(' · ')

  const saveSettings = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!canEdit || saving || !changed) return
    setSaving(true)
    try {
      await api.saveMonitoringFormSettings(sectionId, { printedName })
      addNotification('success', 'Saved', 'Your forms will use this name.')
      filled.current = false
      await load(month)
    } catch (error) {
      addNotification('error', 'Could not save', describeMutationError(error))
    } finally {
      setSaving(false)
    }
  }

  const removeSavedMeeting = async () => {
    if (!canEdit || saving) return
    setSaving(true)
    try {
      await api.saveMonitoringFormSettings(sectionId, { onlinePlatform: null, meetingLink: null })
      addNotification('success', 'Removed', 'Each online class now prints only its own meeting.')
      await load(month)
    } catch (error) {
      addNotification('error', 'Could not remove it', describeMutationError(error))
    } finally {
      setSaving(false)
    }
  }

  const classes = preview?.classes ?? []
  const draftOf = (item: MonitoringFormClass) => drafts[item.sessionId] ?? savedMeeting(item)
  const changedClasses = classes.filter((item) => drafts[item.sessionId])
  const linkProblem = changedClasses.some((item) => {
    const draft = draftOf(item)
    return draft.online && Boolean(meetingLinkIssue(draft.meetingLink))
  })
  const onlineClasses = classes.filter((item) => draftOf(item).online)
  const missingLink = onlineClasses.filter((item) => !draftOf(item).meetingLink.trim() && !item.meetingLink)
  const withProof = classes.filter((item) => item.photoCount > 0).length

  const changeMeeting = (item: MonitoringFormClass, next: MeetingDraft) =>
    setDrafts((current) => {
      const rest = { ...current }
      if (meetingChanged(item, next)) rest[item.sessionId] = next
      else delete rest[item.sessionId]
      return rest
    })

  const copyMeeting = (from: MeetingDraft) => {
    for (const item of missingLink) {
      changeMeeting(item, { online: true, meetingLink: from.meetingLink, onlinePlatform: from.onlinePlatform })
    }
  }

  const saveMeetings = async () => {
    if (savingMeetings || linkProblem || !changedClasses.length) return
    setSavingMeetings(true)
    let saved = 0
    try {
      // One at a time: whatever already saved stays saved if a later one is refused.
      for (const item of changedClasses) {
        await api.saveClassDetails(item.sessionId, meetingUpdate(item, draftOf(item)))
        saved += 1
        setDrafts((current) => {
          const rest = { ...current }
          delete rest[item.sessionId]
          return rest
        })
      }
      addNotification('success', 'Meetings saved', `${saved} class${saved === 1 ? '' : 'es'} updated.`)
    } catch (error) {
      addNotification(
        'error',
        saved ? `Saved ${saved}, then one was refused` : 'Could not save',
        describeMutationError(error),
      )
    } finally {
      setSavingMeetings(false)
      if (saved) await load(month)
    }
  }

  const downloadCsv = async () => {
    if (!preview || downloadingCsv) return
    setDownloadingCsv(true)
    try {
      await downloadMonthlyMonitoringCsv(sectionId, `${preview.subjectCode}-${preview.courseSection}`, preview.month)
      addNotification('success', 'Monthly list downloaded', 'The CSV file has been saved.')
    } catch (error) {
      addNotification('error', 'Download failed', describeMutationError(error))
    } finally {
      setDownloadingCsv(false)
    }
  }

  const download = async () => {
    if (!preview || downloading) return
    setDownloading(true)
    try {
      await downloadMonthlyMonitoringForm(sectionId, `${preview.subjectCode}-${preview.courseSection}`, {
        month: preview.month,
        dateSubmitted: submitted,
        attachSheets,
      })
      addNotification('success', 'Monthly form downloaded', 'Check it, then print and sign.')
    } catch (error) {
      addNotification('error', 'Download failed', describeMutationError(error))
    } finally {
      setDownloading(false)
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-zinc-50 md:flex-row dark:bg-brand-black">
      <Sidebar user={user} onLogout={logout} backHref={`/faculty/sections/${sectionId}`} backLabel="Back to section" />
      <main className="min-w-0 flex-1">
        <div className="page-shell">
          <PageHeader
            back={{ href: `/faculty/sections/${sectionId}`, label: 'Back to section' }}
            title="Monthly monitoring form"
            description={
              preview
                ? `${preview.subjectCode} ${preview.subjectName} · ${preview.courseSection} · ${preview.semester}`
                : 'One month of classes on the Faculty Attendance Monitoring Form.'
            }
          />
          <p className="mb-5 max-w-3xl text-sm text-zinc-600 dark:text-zinc-400">
            The Faculty Attendance Monitoring Form for one month: one row for every class you held, each with its Class
            Monitoring Form. It is separate from the 7-day, 30-day and semester reports.
          </p>

          {loadError ? (
            <ErrorDisplay message={loadError} onRetry={() => void load(month)} />
          ) : !preview ? (
            <LoadingSpinner />
          ) : (
            <>
              <Card className={CARD_CLASSES}>
                <CardContent className="grid gap-4 p-4 sm:grid-cols-2 sm:p-6">
                  <div className="space-y-1">
                    <Label htmlFor="form-month">Month</Label>
                    <select
                      id="form-month"
                      disabled={unsaved}
                      value={month ?? preview.month}
                      onChange={(event) => {
                        setMonth(event.target.value)
                        void load(event.target.value)
                      }}
                      className="h-11 w-full rounded-none border border-zinc-300 bg-white px-2 text-base sm:text-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                    >
                      {monthChoices(preview.months, preview.month).map((value) => (
                        <option key={value} value={value}>
                          {monitoringMonthLabel(value)}
                        </option>
                      ))}
                    </select>
                    {unsaved ? (
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">Save or discard your changes to change month.</p>
                    ) : null}
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="form-submitted">Date submitted</Label>
                    <Input
                      id="form-submitted"
                      type="date"
                      value={submitted}
                      onChange={(event) => setSubmitted(event.target.value)}
                    />
                  </div>
                </CardContent>
              </Card>

              <Card className={CARD_CLASSES}>
                <CardHeader>
                  <CardTitle className="text-base text-zinc-800 dark:text-zinc-100">Names on the form</CardTitle>
                </CardHeader>
                <CardContent>
                  {canEdit ? (
                    <form onSubmit={saveSettings} className="space-y-1" noValidate>
                      <Label htmlFor="form-name">Your name as printed</Label>
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <Input
                          id="form-name"
                          value={printedName}
                          maxLength={MONITORING_FORM_LIMITS.facultyName}
                          placeholder="e.g. Prof. Juan A. Dela Cruz, CPA"
                          onChange={(event) => setPrintedName(event.target.value)}
                        />
                        <Button type="submit" className="shrink-0" disabled={saving || !changed}>
                          {saving ? 'Saving…' : 'Save'}
                        </Button>
                      </div>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        Used on all your sections. Left empty, your account name is printed.
                      </p>
                    </form>
                  ) : (
                    <p className="text-sm text-zinc-600 dark:text-zinc-300">Faculty: {preview.facultyName}</p>
                  )}
                  <div className="mt-4 border-t border-zinc-200 pt-3 text-sm text-zinc-600 dark:border-zinc-800 dark:text-zinc-300">
                    <p>Reviewed by: {preview.academicHeadName ?? 'blank line to write on'} (Head of Academic Programs)</p>
                    <p>Approved by: {preview.campusDirectorName ?? 'blank line to write on'} (Campus Director)</p>
                    <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                      An administrator sets these names in Institution Settings.
                    </p>
                  </div>
                </CardContent>
              </Card>

              <Card className={CARD_CLASSES}>
                <CardHeader>
                  <CardTitle className="text-base text-zinc-800 dark:text-zinc-100">
                    Classes held in {monitoringMonthLabel(preview.month)} ({preview.classes.length})
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {loading ? (
                    <p className="mb-3 text-sm text-zinc-500" role="status">
                      Loading…
                    </p>
                  ) : null}
                  {preview.notHeld > 0 ? (
                    <p className="mb-3 text-xs text-zinc-500 dark:text-zinc-400">
                      {preview.notHeld} scheduled class{preview.notHeld === 1 ? ' was' : 'es were'} not held, so the form
                      leaves {preview.notHeld === 1 ? 'it' : 'them'} out.
                    </p>
                  ) : null}
                  {preview.classes.length ? (
                    <dl className="mb-3 grid grid-cols-2 gap-px border border-zinc-200 bg-zinc-200 text-sm sm:grid-cols-4 dark:border-zinc-800 dark:bg-zinc-800">
                      {[
                        ['Face to face', classes.length - onlineClasses.length],
                        ['Online', onlineClasses.length],
                        ['Online without a link', missingLink.length],
                        ['With photos or proof', `${withProof} of ${classes.length}`],
                      ].map(([term, value]) => (
                        <div key={term} className="bg-white px-3 py-2 dark:bg-zinc-900">
                          <dt className="text-xs text-zinc-500 dark:text-zinc-400">{term}</dt>
                          <dd className="font-heading text-xl font-bold text-foreground">{value}</dd>
                        </div>
                      ))}
                    </dl>
                  ) : null}
                  <p className="mb-3 text-xs text-zinc-500 dark:text-zinc-400">
                    For each online class, paste its meeting link here and the platform fills in by itself. Face-to-face
                    classes print N/A. A class can be marked “Held online” only if no student checked in in the room.
                  </p>
                  {sectionMeeting ? (
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border border-zinc-200 p-3 text-xs text-zinc-600 dark:border-zinc-800 dark:text-zinc-300">
                      <p className="min-w-0 break-all">
                        Online classes without their own meeting use this section’s saved one: {sectionMeeting}
                      </p>
                      {canEdit ? (
                        <Button variant="outline" size="sm" disabled={saving} onClick={() => void removeSavedMeeting()}>
                          Remove
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                  {preview.classes.length === 0 ? (
                    <p className="py-6 text-center text-sm text-zinc-500">No classes were held this month.</p>
                  ) : (
                    <ul className="space-y-3">
                      {preview.classes.map((item) => {
                        const draft = draftOf(item)
                        const others = missingLink.some((other) => other.sessionId !== item.sessionId)
                        return (
                          <MonthClassRow
                            key={item.sessionId}
                            item={item}
                            draft={draft}
                            dirty={Boolean(drafts[item.sessionId])}
                            canEdit={canEdit}
                            onChange={(next) => changeMeeting(item, next)}
                            onCopyMeeting={
                              canEdit && draft.online && draft.meetingLink.trim() && !meetingLinkIssue(draft.meetingLink) && others
                                ? () => copyMeeting(draft)
                                : undefined
                            }
                            onDetails={() => setEditing(item)}
                            onProof={() => setProofFor(item)}
                          />
                        )
                      })}
                    </ul>
                  )}
                </CardContent>
              </Card>

              <Card className={CARD_CLASSES}>
                <CardContent className="space-y-4 p-4 sm:p-6">
                  <div className="flex items-start gap-3">
                    <Switch id="form-sheets" checked={attachSheets} onCheckedChange={setAttachSheets} />
                    <Label htmlFor="form-sheets" className="cursor-pointer">
                      Attach each class’s monitoring form
                      <span className="block text-xs font-normal text-zinc-500 dark:text-zinc-400">
                        Adds the full class lists after the table. Check-in times stand where signatures would be.
                      </span>
                    </Label>
                  </div>
                  {needsAttention > 0 ? (
                    <p className="flex items-start gap-1.5 text-sm text-amber-700 dark:text-amber-400">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      {needsAttention} class{needsAttention === 1 ? ' has' : 'es have'} something to check. You can still
                      download.
                    </p>
                  ) : null}
                  {changed ? (
                    <p className="text-sm text-amber-700 dark:text-amber-400">
                      Save your name first, or the download uses the old one.
                    </p>
                  ) : null}
                  {unsaved ? (
                    <p className="text-sm text-amber-700 dark:text-amber-400">
                      Save your meeting changes first, or the download uses the old ones.
                    </p>
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                  <Button
                    disabled={downloading || loading || preview.classes.length === 0 || !submitted}
                    onClick={() => void download()}
                  >
                    {downloading ? (
                      <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
                    ) : (
                      <FileDown className="h-4 w-4" />
                    )}
                    {downloading ? 'Preparing the PDF…' : 'Download monthly form (PDF)'}
                  </Button>
                  <Button
                    variant="outline"
                    disabled={downloadingCsv || loading || preview.classes.length === 0}
                    onClick={() => void downloadCsv()}
                  >
                    {downloadingCsv ? (
                      <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
                    ) : (
                      <FileSpreadsheet className="h-4 w-4" />
                    )}
                    Excel (CSV)
                  </Button>
                  </div>
                </CardContent>
              </Card>
              {unsaved ? (
                <div className="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-2 border border-golden bg-maroon-dark px-4 py-3 text-white shadow-lg">
                  <p className="text-sm font-semibold" role="status">
                    {changedClasses.length} class{changedClasses.length === 1 ? '' : 'es'} with unsaved changes
                    {linkProblem ? '. Fix the highlighted link first.' : ''}
                  </p>
                  <div className="flex gap-2">
                    <Button variant="ghost" className="text-white hover:bg-white/10 hover:text-white" disabled={savingMeetings} onClick={() => setDrafts({})}>
                      Discard
                    </Button>
                    <Button className="bg-golden font-bold text-maroon-dark hover:bg-golden/90" disabled={savingMeetings || linkProblem} onClick={() => void saveMeetings()}>
                      {savingMeetings ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" /> : null}
                      Save meetings
                    </Button>
                  </div>
                </div>
              ) : null}
            </>
          )}
        </div>
      </main>
      {proofFor && user ? (
        <ClassProofDialog
          session={{ id: proofFor.sessionId, sectionId, date: proofFor.date }}
          online={draftOf(proofFor).online}
          label={classTimeLabel(proofFor)}
          user={user}
          canEdit={canEdit}
          onClose={(changed) => {
            setProofFor(null)
            if (changed) void load(month)
          }}
        />
      ) : null}
      {editing ? (
        <ClassDetailsDialog
          sessionId={editing.sessionId}
          label={classTimeLabel(editing)}
          onClose={() => setEditing(null)}
          onSaved={() => void load(month)}
        />
      ) : null}
    </div>
  )
}
