'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { AlertTriangle, ArrowLeft, ClipboardList, FileDown, Loader2, Pencil } from 'lucide-react'
import {
  MONITORING_FORM_LIMITS,
  formatCampusDate,
  monitoringMonthLabel,
  type MonitoringFormClass,
  type MonitoringFormPreview,
  type User,
} from '@polycheck/shared'
import { api, requestUserLogout } from '@/lib/api-client'
import { downloadMonthlyMonitoringForm } from '@/lib/download'
import { attendanceLine, classTimeLabel, monthChoices } from '@/lib/monitoring-form'
import { LoadingSpinner, ErrorDisplay } from '@/lib/hooks'
import { useNotifications } from '@/lib/notifications'
import { describeMutationError } from '@/lib/run-mutation'
import { Sidebar } from '@/components/layout/sidebar'
import { ClassDetailsDialog } from '@/components/monitoring-form/ClassDetailsDialog'
import { ClassFormButton } from '@/components/monitoring-form/ClassFormButton'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'

const CARD_CLASSES = 'mb-6 border-t-4 border-t-maroon dark:border-t-golden'

export default function MonitoringFormPage() {
  const params = useParams()
  const router = useRouter()
  const sectionId = params.id as string
  const { addNotification } = useNotifications()
  const [user, setUser] = useState<User | null>(null)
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

  if (!user) return null

  const canEdit = preview?.canEdit ?? false
  const changed = preview !== null && printedName.trim() !== (preview.printedName ?? '')
  const needsAttention = preview?.classes.filter((item) => item.warnings.length > 0).length ?? 0
  // Saved by older versions for the whole section; online classes without their own meeting still use it.
  const savedMeeting = [preview?.onlinePlatform, preview?.meetingLink].filter(Boolean).join(' · ')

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
      <main className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-4xl p-4 sm:p-8">
          <Link
            href={`/faculty/sections/${sectionId}`}
            className="mb-4 inline-flex min-h-11 items-center gap-1 text-sm text-maroon hover:underline md:min-h-0 dark:text-golden"
          >
            <ArrowLeft className="h-4 w-4" /> Back to section
          </Link>
          <h1 className="mb-1 flex items-center gap-2 font-heading text-3xl font-bold text-maroon-dark dark:text-white">
            <ClipboardList className="h-7 w-7 shrink-0" /> Monthly monitoring form
          </h1>
          {preview ? (
            <p className="mb-2 text-sm text-zinc-600 dark:text-zinc-300">
              {preview.subjectCode} {preview.subjectName} · {preview.courseSection} · {preview.semester}
            </p>
          ) : null}
          <p className="mb-6 text-sm text-zinc-500 dark:text-zinc-400">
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
                  <p className="mb-3 text-xs text-zinc-500 dark:text-zinc-400">
                    Online or face to face comes from each class. Paste an online class’s meeting link in its Class
                    details; face-to-face classes print N/A.
                  </p>
                  {savedMeeting ? (
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border border-zinc-200 p-3 text-xs text-zinc-600 dark:border-zinc-800 dark:text-zinc-300">
                      <p className="min-w-0 break-all">
                        Online classes without their own meeting use this section’s saved one: {savedMeeting}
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
                      {preview.classes.map((item) => (
                        <li key={item.sessionId} className="border border-zinc-200 p-3 dark:border-zinc-800">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-zinc-800 dark:text-zinc-100">
                                {classTimeLabel(item)}
                              </p>
                              <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-300">{attendanceLine(item)}</p>
                              <p className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                                <span className="border border-maroon/40 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-maroon dark:border-golden/40 dark:text-golden">
                                  {(item.online ?? item.mode === 'online') ? 'Online delivery' : 'Face to face'}
                                </span>
                                {(item.online ?? item.mode === 'online') ? (
                                  <span className="min-w-0 break-all">
                                    {item.platform ?? 'No platform yet'}
                                    {item.meetingLink ? ` · ${item.meetingLink}` : ' · no link yet'}
                                  </span>
                                ) : (
                                  <span>{item.room ?? ''}</span>
                                )}
                              </p>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              {canEdit ? (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  aria-label={`Class details (${item.date} ${item.startTime})`}
                                  onClick={() => setEditing(item)}
                                >
                                  <Pencil className="h-3.5 w-3.5" /> Class details
                                </Button>
                              ) : null}
                              <ClassFormButton sessionId={item.sessionId} label={item.date} text="Class form" />
                              <Button variant="ghost" size="sm" asChild>
                                <Link href={`/faculty/sessions/${item.sessionId}`}>Open class</Link>
                              </Button>
                            </div>
                          </div>
                          {item.warnings.length ? (
                            <ul className="mt-2 space-y-1">
                              {item.warnings.map((warning) => (
                                <li
                                  key={warning}
                                  className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-400"
                                >
                                  <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> {warning}
                                </li>
                              ))}
                            </ul>
                          ) : null}
                        </li>
                      ))}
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
                </CardContent>
              </Card>
            </>
          )}
        </div>
      </main>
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
