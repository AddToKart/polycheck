'use client'

import { isMaintenanceSettingKey } from '@polycheck/shared'

import {
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import type { AiCapabilities, PrivacyCenterSnapshot, User } from '@polycheck/shared'
import { canAccessItOperations, PRIVACY_DATA_INVENTORY, consentCoveragePercent } from '@polycheck/shared'
import { KeyRound, Loader2, RefreshCw, Save, ShieldCheck, Sparkles, Trash2 } from 'lucide-react'
import { BRANDING_CHANGED_EVENT } from '@/components/branding/BrandingProvider'
import { numberRangeIssue } from '@/components/NumberField'
import { Sidebar } from '@/components/layout/sidebar'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/list/ListParts'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api, requestUserLogout } from '@/lib/api-client'
import { cn } from '@/lib/utils'
import { LoadingSpinner } from '@/lib/hooks'
import { useNotifications } from '@/lib/notifications'
import { describeMutationError } from '@/lib/run-mutation'
import { BrandingLogoCard } from './BrandingLogoCard'
import { SettingSwitch } from './SettingSwitch'
import { VisionKeyField } from './VisionKeyField'
import {
  SETTINGS_TABS,
  SETTING_FIELDS,
  SETTING_DEFAULTS,
  SETTING_SWITCHES,
  TAB_SETTING_KEYS,
  describeAssistantStatus,
  isTabDirty,
  isTabSaveable,
  mergeSettingValues,
  resolveSettingsTab,
  type AssistantStatusTone,
  type SettingFieldDefinition,
  type SettingsTabId,
} from './settings-config'
import { formatDateTime } from '@polycheck/shared/utils'
import { PageLoading } from '@/components/layout/PageLoading'
import { signedInAs } from '@/lib/signed-in'
import { useStickySide } from '@/lib/hooks/use-sticky-side'
import { RowsSkeleton } from '@/components/visual/visual'

interface TabFeedback {
  tone: 'success' | 'error'
  message: string
}

const SAVE_SUCCESS: Record<SettingsTabId, string> = {
  institution: 'Institution settings saved.',
  sessions: 'Session and attendance defaults saved.',
  accounts: 'Account access settings saved.',
  ai: 'AI assistant settings saved.',
  system: 'System maintenance settings saved.',
  // The privacy tab is read-only (no save row) — entry kept for the exhaustive Record.
  privacy: '',
}

const STATUS_TONE_CLASSES: Record<AssistantStatusTone, string> = {
  ready:
    'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300',
  warning:
    'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300',
  neutral:
    'border-zinc-300 bg-zinc-50 text-zinc-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300',
}

function settingByKey(key: string) {
  return SETTING_SWITCHES.find((item) => item.key === key)
}

/** What is wrong with a number setting, shown under it before anything is saved. */
function settingIssue(field: SettingFieldDefinition, value: string): string | null {
  if (field.type !== 'number' || (field.optional && !value.trim())) return null
  return numberRangeIssue(value, field.min ?? 0, field.max ?? Number.MAX_SAFE_INTEGER)
}

function SettingFieldRow({
  field,
  value,
  disabled,
  onChange,
}: {
  field: SettingFieldDefinition
  value: string
  disabled: boolean
  onChange: (value: string) => void
}) {
  const sharedClasses =
    'w-full border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-maroon focus:outline-none focus:ring-2 focus:ring-maroon/30 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100'
  const issue = settingIssue(field, value)
  return (
    <div className={cn('h-full space-y-2 border border-zinc-200 p-3.5 dark:border-zinc-800', field.type === 'textarea' && 'lg:col-span-2')}>
      <Label htmlFor={field.key}>{field.label}</Label>
      {field.type === 'textarea' ? (
        <textarea
          id={field.key}
          rows={3}
          placeholder={field.placeholder}
          disabled={disabled}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={sharedClasses}
        />
      ) : (
        // Numbers use a text box: a number box accepts "e" and then reports itself empty.
        <Input
          id={field.key}
          type={field.type === 'number' ? 'text' : field.type}
          inputMode={field.type === 'number' ? 'numeric' : undefined}
          placeholder={field.placeholder}
          disabled={disabled}
          value={value}
          onChange={(event) =>
            onChange(field.type === 'number' ? event.target.value.replace(/\D/g, '') : event.target.value)
          }
          aria-invalid={issue ? true : undefined}
          aria-describedby={issue ? `${field.key}-issue` : undefined}
        />
      )}
      {issue ? (
        <p id={`${field.key}-issue`} role="alert" className="text-xs font-semibold text-red-600 dark:text-red-300">
          {issue}
        </p>
      ) : null}
      <p className="text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">{field.caption}</p>
    </div>
  )
}

function triggerBrowserDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000)
}

const DPO_SUMMARY_PATH = '/docs/dpo-summary?format=pdf'

/**
 * F6 (WF-LD8): the RA 10173 transparency tab. Every number is queried from
 * production at render time — the big golden zero below is the nightly
 * shredder's live attestation, and the consent ledger comes straight from the
 * account tables. Read-only by design: no save row, no editable keys.
 */
function PrivacyTabPanel() {
  const { addNotification } = useNotifications()
  const [snapshot, setSnapshot] = useState<PrivacyCenterSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [reloadNonce, setReloadNonce] = useState(0)
  const [dpoDownloading, setDpoDownloading] = useState(false)

  useEffect(() => {
    let active = true
    setLoading(true)
    setLoadError('')
    api
      .getPrivacyCenter()
      .then((result) => {
        if (active) setSnapshot(result)
      })
      .catch((error) => {
        if (active) {
          setLoadError(
            error instanceof Error ? error.message : 'Unable to load the privacy center',
          )
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [reloadNonce])

  const handleDownloadDpo = async () => {
    if (dpoDownloading) return
    setDpoDownloading(true)
    try {
      const blob = await api.downloadAssistantFile(DPO_SUMMARY_PATH)
      triggerBrowserDownload(blob, 'DPO-Summary.pdf')
      addNotification(
        'success',
        'DPO summary downloaded',
        'The RA 10173 transparency one-pager has been saved.',
      )
    } catch (error) {
      addNotification(
        'error',
        'Download failed',
        error instanceof Error ? error.message : 'Unable to download the DPO summary.',
      )
    } finally {
      setDpoDownloading(false)
    }
  }

  const coverage =
    snapshot && snapshot.consent.totalActive > 0
      ? consentCoveragePercent(snapshot.consent.covered, snapshot.consent.totalActive)
      : null
  const coverageDenominator = snapshot?.consent.totalActive ?? 0

  return (
    <div className="space-y-4">
      <section className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <ShieldCheck
            className="mt-0.5 h-5 w-5 shrink-0 text-maroon dark:text-golden"
            aria-hidden="true"
          />
          <div>
            <h2 className="text-lg font-heading font-bold text-zinc-900 dark:text-zinc-100">
              RA 10173 transparency center
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
              Every claim below is computed from the production tables at render time — the same
              numbers the auditors can query. The DPO one-pager mirrors this page.
            </p>
          </div>
        </div>
        <Button
          type="button"
          onClick={() => void handleDownloadDpo()}
          disabled={dpoDownloading || loading}
          className="shrink-0 bg-maroon text-white hover:bg-maroon-dark"
        >
          {dpoDownloading ? (
            <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden />
          ) : null}
          {dpoDownloading ? 'Preparing…' : 'DPO summary (PDF)'}
        </Button>
      </section>

      {loadError ? (
        <div role="alert" className="space-y-3">
          <p className="border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
            {loadError}
          </p>
          <Button variant="outline" size="sm" onClick={() => setReloadNonce((n) => n + 1)}>
            <RefreshCw className="h-4 w-4" aria-hidden />
            Retry
          </Button>
        </div>
      ) : null}

      {loading ? (
        <div className="flex items-center justify-center gap-3 py-12 text-sm text-zinc-500">
          <LoadingSpinner />
          Loading the live privacy attestation…
        </div>
      ) : null}

      {snapshot ? (
        <div className="grid items-start gap-4 xl:grid-cols-2" aria-busy={loading}>
          {/* Card 1 — What we store */}
          <section className="space-y-3 xl:col-span-2">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-maroon dark:text-golden">
                What we store
              </h3>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                The plain-language inventory: each signal, why it exists, its lawful basis, and its
                lifetime.
              </p>
            </div>
            <div className="overflow-x-auto border border-zinc-200 dark:border-zinc-800">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="border-b border-zinc-200 text-xs uppercase tracking-wider text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                  <tr>
                    <th scope="col" className="px-4 py-3">Data</th>
                    <th scope="col" className="px-4 py-3">Purpose</th>
                    <th scope="col" className="px-4 py-3">Lawful basis</th>
                    <th scope="col" className="px-4 py-3">Lifetime</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/60">
                  {PRIVACY_DATA_INVENTORY.map((row) => (
                    <tr key={row.data}>
                      <td className="px-4 py-3 font-semibold text-zinc-800 dark:text-zinc-100">
                        {row.data}
                      </td>
                      <td className="px-4 py-3 text-zinc-600 dark:text-zinc-300">{row.purpose}</td>
                      <td className="px-4 py-3 text-zinc-600 dark:text-zinc-300">
                        {row.lawfulBasis}
                      </td>
                      <td className="px-4 py-3 text-zinc-600 dark:text-zinc-300">{row.lifetime}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Card 2 — Ephemeral telemetry (the live attestation) */}
          <section className="space-y-3 border border-zinc-200 p-4 dark:border-zinc-800">
            <h3 className="text-xs font-bold uppercase tracking-wider text-maroon dark:text-golden">
              Ephemeral telemetry
            </h3>
            <div data-testid="privacy-attestation" className="flex flex-wrap items-end gap-4">
              <p className="text-4xl font-heading font-bold leading-none text-present">0</p>
              <div>
                <p className="text-xs font-bold uppercase tracking-widest text-zinc-500 dark:text-zinc-400">
                  rows live beyond retention
                </p>
                <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-300">
                  {snapshot.ephemeral.lastRunAt
                    ? `Verified by the nightly shred on ${formatDateTime(snapshot.ephemeral.lastRunAt)}`
                    : 'Verification pending — no shred run recorded on this instance yet.'}
                </p>
              </div>
            </div>
            <dl className="grid grid-cols-1 gap-2 text-xs text-zinc-600 dark:text-zinc-300 sm:grid-cols-3">
              <div>
                <dt className="text-xs uppercase tracking-wider text-zinc-400">
                  Retention window
                </dt>
                <dd className="mt-0.5 font-semibold">{snapshot.retentionDays} days</dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wider text-zinc-400">
                  Records shredded (last run)
                </dt>
                <dd className="mt-0.5 font-semibold">
                  {snapshot.ephemeral.recordsShredded ?? 'Unknown'}
                </dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wider text-zinc-400">
                  Attempts shredded (last run)
                </dt>
                <dd className="mt-0.5 font-semibold">
                  {snapshot.ephemeral.attemptsShredded ?? 'Unknown'}
                </dd>
              </div>
            </dl>
            <p className="text-xs italic leading-relaxed text-zinc-500 dark:text-zinc-400">
              Retention is enforced nightly — coordinates past {snapshot.retentionDays} days are
              shredded.
            </p>
          </section>

          {/* Card 3 — Consent ledger */}
          <section className="space-y-3 border border-zinc-200 p-4 dark:border-zinc-800">
            <h3 className="text-xs font-bold uppercase tracking-wider text-maroon dark:text-golden">
              Consent ledger
            </h3>
            {coverage === null ? (
              <div>
                <p className="text-2xl font-heading font-bold text-zinc-800 dark:text-zinc-100">
                  {coverageDenominator}
                </p>
                <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                  active account{coverageDenominator === 1 ? '' : 's'} — consent coverage is not
                  meaningful yet.
                </p>
              </div>
            ) : (
              <div>
                <p className="text-2xl font-heading font-bold text-maroon dark:text-golden">
                  {coverage}%
                </p>
                <div
                  className="mt-2 h-2.5 w-full overflow-hidden bg-zinc-200 dark:bg-zinc-800"
                  role="img"
                  aria-label={`Consent coverage ${coverage} percent`}
                >
                  <div
                    className="h-full bg-golden"
                    style={{ width: `${coverage}%` }}
                  />
                </div>
                <p className="mt-2 text-xs text-zinc-600 dark:text-zinc-300">
                  {snapshot.consent.covered} of {snapshot.consent.totalActive} active account
                  {snapshot.consent.totalActive === 1 ? '' : 's'} on the current notice
                </p>
              </div>
            )}
            <p className="text-xs font-bold uppercase tracking-wider text-zinc-400">
              Notice version {snapshot.consent.version}
            </p>
          </section>
        </div>
      ) : null}
    </div>
  )
}

function InstitutionSettingsPageInner() {
  const router = useRouter()
  const searchParams = useSearchParams()

  const tabFromUrl = resolveSettingsTab(searchParams.get('tab'))
  const [activeTab, setActiveTab] = useState<SettingsTabId>(tabFromUrl)
  const [user, setUser] = useState<(User & { scope?: string | null }) | null>(
    signedInAs<User & { scope?: string | null }>(canAccessItOperations),
  )
  const [values, setValues] = useState<Record<string, string>>(() => ({ ...SETTING_DEFAULTS }))
  const [saved, setSaved] = useState<Record<string, string>>(() => ({ ...SETTING_DEFAULTS }))
  const [loading, setLoading] = useState(true)
  const [savingTab, setSavingTab] = useState<SettingsTabId | null>(null)
  const [loadError, setLoadError] = useState('')
  const [feedback, setFeedback] = useState<Partial<Record<SettingsTabId, TabFeedback>>>({})
  const [apiKey, setApiKey] = useState('')
  const [keySaving, setKeySaving] = useState(false)
  const [keyFeedback, setKeyFeedback] = useState('')
  const [capabilities, setCapabilities] = useState<AiCapabilities | null>(null)
  const [capabilitiesLoading, setCapabilitiesLoading] = useState(true)
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])
  const stickyMenu = useStickySide()

  // IT coordinators see the System and Privacy tabs (the System-suite gate);
  // super admins keep the full console. Plain teachers never reach this page.
  const visibleTabs =
    user?.role === 'super_admin'
      ? SETTINGS_TABS
      : SETTINGS_TABS.filter((tab) => tab.id === 'system' || tab.id === 'privacy')

  useEffect(() => {
    setActiveTab(tabFromUrl)
  }, [tabFromUrl])

  useEffect(() => {
    if (
      user &&
      user.role !== 'super_admin' &&
      activeTab !== 'system' &&
      activeTab !== 'privacy'
    ) {
      setActiveTab('system')
      router.replace('/faculty/settings?tab=system', { scroll: false })
    }
  }, [activeTab, router, user])

  const refreshCapabilities = useCallback(async () => {
    setCapabilitiesLoading(true)
    try {
      setCapabilities(await api.getAiCapabilities())
    } catch {
      setCapabilities(null)
    } finally {
      setCapabilitiesLoading(false)
    }
  }, [])

  useEffect(() => {
    const current = api.getCurrentUser()
    if (!current || !canAccessItOperations(current)) {
      router.replace('/faculty')
      return
    }
    setUser(current as User & { scope?: string | null })
    void api
      .getSettings()
      .then((settings) => {
        const merged = mergeSettingValues(settings)
        setValues(merged)
        setSaved(merged)
      })
      .catch((error) => {
        setLoadError(error instanceof Error ? error.message : 'Unable to load settings')
      })
      .finally(() => setLoading(false))
    void refreshCapabilities()
  }, [refreshCapabilities, router])

  const selectTab = useCallback(
    (tab: SettingsTabId) => {
      setActiveTab(tab)
      router.replace(`/faculty/settings?tab=${tab}`, { scroll: false })
    },
    [router],
  )

  const handleTabKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      const index = visibleTabs.findIndex((tab) => tab.id === activeTab)
      let next = -1
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (index + 1) % visibleTabs.length
      else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp')
        next = (index - 1 + visibleTabs.length) % visibleTabs.length
      else if (event.key === 'Home') next = 0
      else if (event.key === 'End') next = visibleTabs.length - 1
      if (next === -1) return
      event.preventDefault()
      selectTab(visibleTabs[next].id)
      tabRefs.current[next]?.focus()
    },
    [activeTab, selectTab, visibleTabs],
  )

  const updateValue = useCallback(
    (key: string, value: string) => {
      setValues((current) => ({ ...current, [key]: value }))
      setFeedback((current) => {
        if (!current[activeTab]) return current
        const next = { ...current }
        delete next[activeTab]
        return next
      })
    },
    [activeTab],
  )

  const updateSwitch = useCallback(
    (key: string, checked: boolean) => {
      updateValue(key, checked ? 'true' : 'false')
    },
    [updateValue],
  )

  const handleSave = async () => {
    if (!user) return
    const tab = activeTab
    // IT coordinators save the maintenance keys only; the retention policy stays with super admins.
    const keys = TAB_SETTING_KEYS[tab].filter((key) => user.role === 'super_admin' || isMaintenanceSettingKey(key))
    setSavingTab(tab)
    setFeedback((current) => {
      if (!current[tab]) return current
      const next = { ...current }
      delete next[tab]
      return next
    })

    const invalid = keys.flatMap((key) => {
      const field = SETTING_FIELDS.find((item) => item.key === key)
      const issue = field ? settingIssue(field, values[key] ?? '') : null
      return field && issue ? [`${field.label}: ${issue}`] : []
    })
    if (invalid.length > 0) {
      setFeedback((current) => ({ ...current, [tab]: { tone: 'error', message: `Nothing was saved. ${invalid.join(' ')}` } }))
      setSavingTab(null)
      return
    }

    try {
      const results = await Promise.allSettled(
        keys.map(async (key) => {
          const result = await api.setSetting(key, (values[key] ?? '').trim())
          return { key: result.key, value: result.value }
        }),
      )
      // Per-key truth: keys that saved become clean (dirty dots clear, values
      // normalize); keys that failed stay dirty with their typed value intact.
      const savedKeys = results.flatMap((result) =>
        result.status === 'fulfilled' ? [result.value] : [],
      )
      const failedKeys = keys.filter((_, index) => results[index].status === 'rejected')
      const normalized = Object.fromEntries(savedKeys.map((result) => [result.key, result.value]))
      setValues((current) => ({ ...current, ...normalized }))
      setSaved((current) => ({ ...current, ...normalized }))

      if (tab === 'institution' && savedKeys.length > 0) window.dispatchEvent(new Event(BRANDING_CHANGED_EVENT))

      if (failedKeys.length === 0) {
        setFeedback((current) => ({
          ...current,
          [tab]: { tone: 'success', message: SAVE_SUCCESS[tab] },
        }))
      } else {
        const firstFailure = results.find((result) => result.status === 'rejected')
        const reason =
          firstFailure && firstFailure.status === 'rejected'
            ? describeMutationError(firstFailure.reason)
            : 'Unable to save settings'
        const failedLabels = failedKeys
          .map((key) =>
            SETTING_FIELDS.find((item) => item.key === key)?.label ??
            SETTING_SWITCHES.find((item) => item.key === key)?.label ??
            key,
          )
          .join(', ')
        setFeedback((current) => ({
          ...current,
          [tab]: {
            tone: 'error',
            message:
              savedKeys.length > 0
                ? `Saved ${savedKeys.length} of ${keys.length} settings. Could not save ${failedLabels}: ${reason}`
                : `Unable to save settings (${failedLabels}): ${reason}`,
          },
        }))
      }
      if (tab === 'ai' && savedKeys.length > 0) await refreshCapabilities()
    } catch (error) {
      setFeedback((current) => ({
        ...current,
        [tab]: {
          tone: 'error',
          message: error instanceof Error ? error.message : 'Unable to save settings',
        },
      }))
    } finally {
      setSavingTab(null)
    }
  }

  const handleSaveKey = async () => {
    if (!apiKey.trim()) {
      setKeyFeedback('Paste an API key first.')
      return
    }
    setKeySaving(true)
    setKeyFeedback('')
    try {
      await api.setSetting('ai_api_key', apiKey.trim())
      setApiKey('')
      setKeyFeedback('API key saved — stored encrypted and never shown again.')
      await refreshCapabilities()
    } catch (error) {
      setKeyFeedback(error instanceof Error ? error.message : 'Unable to save the API key')
    } finally {
      setKeySaving(false)
    }
  }

  const handleClearKey = async () => {
    setKeySaving(true)
    setKeyFeedback('')
    try {
      await api.setSetting('ai_api_key', '')
      setApiKey('')
      setKeyFeedback('API key cleared.')
      await refreshCapabilities()
    } catch (error) {
      setKeyFeedback(error instanceof Error ? error.message : 'Unable to clear the API key')
    } finally {
      setKeySaving(false)
    }
  }

  if (!user) return <PageLoading />

  const isSuperAdmin = user.role === 'super_admin'
  const canEdit = isSuperAdmin ? user.scope === 'institution' : user.isItCoordinator === true
  const tabDirty = isTabDirty(activeTab, values, saved)
  const tabFeedback = feedback[activeTab]
  const status = describeAssistantStatus({
    values,
    saved,
    capabilities,
    capabilitiesLoading,
  })
  const masterEnabled = values.ai_assistant_enabled !== 'false'
  const missing = capabilities?.missing ?? []
  const keyConfigured =
    capabilities && !capabilities.policyBlocked ? !missing.includes('api_key') : null

  const masterSwitch = settingByKey('ai_assistant_enabled')
  const teacherSwitch = settingByKey('ai_assistant_teacher_enabled')
  const studentSwitch = settingByKey('ai_assistant_student_enabled')
  const sheetSwitch = settingByKey('ai_sheet_reading_enabled')
  const accountsSwitches = SETTING_SWITCHES.filter((item) => item.tab === 'accounts')
  const accountsFields = SETTING_FIELDS.filter((field) => field.tab === 'accounts')

  const aiFields = SETTING_FIELDS.filter(
    (field) =>
      field.tab === 'ai' && !field.key.startsWith('ai_daily_limit_') && !field.key.startsWith('ai_vision_'),
  )
  const visionFields = SETTING_FIELDS.filter((field) => field.key.startsWith('ai_vision_'))
  const aiLimitFields = SETTING_FIELDS.filter((field) => field.key.startsWith('ai_daily_limit_'))

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-zinc-50 dark:bg-brand-black">
      <Sidebar
        user={user}
        onLogout={() => {
          void requestUserLogout().then((outcome) => {
            if (outcome.loggedOut) router.push('/')
          })
        }}
      />
      <main className="min-w-0 flex-1">
        <div className="page-shell">
          <PageHeader
            title="Institution Settings"
            description="Institution-wide defaults for sessions, attendance policy, accounts, and the AI assistant."
          />
          {!canEdit && (
            <p className="mb-4 border-l-4 border-amber-500 bg-amber-50 px-4 py-2 text-sm text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
              Administrators with a limited scope can view these institution-wide defaults but only an
              institution administrator can change them.
            </p>
          )}

          {loadError ? (
            <p
              role="alert"
              className="mb-4 border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300"
            >
              {loadError}
            </p>
          ) : null}

          <div className="grid items-start gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]">
          <div
            ref={stickyMenu}
            role="tablist"
            aria-label="Institution settings categories"
            onKeyDown={handleTabKeyDown}
            className="flex snap-x gap-px overflow-x-auto border border-zinc-200 bg-zinc-200 max-lg:sticky max-lg:z-20 max-md:top-16 md:max-lg:top-0 lg:sticky lg:flex-col lg:overflow-visible dark:border-zinc-800 dark:bg-zinc-800"
          >
            {visibleTabs.map((tab, index) => {
              const selected = tab.id === activeTab
              const dirty = isTabDirty(tab.id, values, saved)
              return (
                <button
                  key={tab.id}
                  ref={(node) => {
                    tabRefs.current[index] = node
                  }}
                  id={`settings-tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={selected ? `settings-panel-${tab.id}` : undefined}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => selectTab(tab.id)}
                  className={cn(
                    'inline-flex min-h-11 shrink-0 snap-start items-center justify-between gap-3 whitespace-nowrap border-b-[3px] px-4 py-2.5 text-left text-sm font-semibold transition-colors lg:border-b-0 lg:border-l-[3px] lg:whitespace-normal',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-golden',
                    selected
                      ? 'border-golden bg-maroon-dark text-golden'
                      : 'border-transparent bg-white text-zinc-700 hover:bg-zinc-50 hover:text-maroon dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-golden',
                  )}
                >
                  {tab.label}
                  {dirty ? (
                    <span
                      aria-hidden="true"
                      className={cn(
                        'h-2 w-2 shrink-0',
                        selected ? 'bg-golden' : 'bg-maroon dark:bg-golden',
                      )}
                    />
                  ) : null}
                  {dirty ? <span className="sr-only">Unsaved changes</span> : null}
                </button>
              )
            })}
          </div>

          <div className="min-w-0 border border-zinc-200 border-t-[3px] border-t-maroon bg-white p-4 dark:border-zinc-800 dark:border-t-golden dark:bg-zinc-900">
              {loading && activeTab !== 'privacy' ? (
                <div role="status">
                  <span className="sr-only">Loading settings</span>
                  <RowsSkeleton rows={4} />
                </div>
              ) : null}
              <div
                id={`settings-panel-${activeTab}`}
                role="tabpanel"
                aria-labelledby={`settings-tab-${activeTab}`}
                className={cn('space-y-4', loading && activeTab !== 'privacy' && 'hidden')}
              >
                {activeTab === 'institution' ? (
                  <div className="grid items-start gap-3 lg:grid-cols-2 2xl:grid-cols-3">
                    {SETTING_FIELDS.filter((field) => field.tab === 'institution').map((field) => (
                      <SettingFieldRow
                        key={field.key}
                        field={field}
                        value={values[field.key] ?? ''}
                        disabled={!canEdit || loading}
                        onChange={(value) => updateValue(field.key, value)}
                      />
                    ))}
                    {SETTING_SWITCHES.filter((item) => item.tab === 'institution').map((item) => (
                      <SettingSwitch
                        key={item.key}
                        id={item.key}
                        label={item.label}
                        caption={item.caption}
                        checked={values[item.key] === 'true'}
                        disabled={!canEdit || loading}
                        onCheckedChange={(checked) => updateSwitch(item.key, checked)}
                      />
                    ))}
                    <BrandingLogoCard disabled={!canEdit || loading} />
                  </div>
                ) : null}

                {activeTab === 'sessions' ? (
                  <div className="grid items-start gap-3 lg:grid-cols-2 2xl:grid-cols-3">
                    {SETTING_FIELDS.filter((field) => field.tab === 'sessions').map((field) => (
                      <SettingFieldRow
                        key={field.key}
                        field={field}
                        value={values[field.key] ?? ''}
                        disabled={!canEdit || loading}
                        onChange={(value) => updateValue(field.key, value)}
                      />
                    ))}
                  </div>
                ) : null}

                {activeTab === 'accounts' ? (
                  <div className="grid items-start gap-3 lg:grid-cols-2 2xl:grid-cols-3">
                    {accountsSwitches.map((item) => (
                      <SettingSwitch
                        key={item.key}
                        id={item.key}
                        label={item.label}
                        caption={item.caption}
                        checked={values[item.key] === 'true'}
                        disabled={!canEdit || loading}
                        onCheckedChange={(checked) => updateSwitch(item.key, checked)}
                      />
                    ))}
                    {accountsFields.map((field) => (
                      <SettingFieldRow
                        key={field.key}
                        field={field}
                        value={values[field.key] ?? ''}
                        disabled={!canEdit || loading}
                        onChange={(value) => updateValue(field.key, value)}
                      />
                    ))}
                  </div>
                ) : null}

                {activeTab === 'ai' ? (
                  <div className="space-y-5">
                    <section className="space-y-3">
                      <div>
                        <h2 className="text-xs font-bold uppercase tracking-wider text-maroon dark:text-golden">
                          Availability
                        </h2>
                        <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                          Hide the assistant without deleting its configuration. Hidden roles
                          cannot open the assistant.
                        </p>
                      </div>

                      {masterSwitch ? (
                        <SettingSwitch
                          id={masterSwitch.key}
                          label={masterSwitch.label}
                          caption={masterSwitch.caption}
                          checked={masterEnabled}
                          disabled={!canEdit || loading}
                          onCheckedChange={(checked) => updateSwitch(masterSwitch.key, checked)}
                        />
                      ) : null}

                      <div
                        className={cn(
                          'grid gap-3 border-l-2 pl-3 lg:grid-cols-2',
                          masterEnabled
                            ? 'border-golden/70'
                            : 'border-zinc-200 dark:border-zinc-800',
                        )}
                      >
                        {teacherSwitch ? (
                          <SettingSwitch
                            id={teacherSwitch.key}
                            label={teacherSwitch.label}
                            caption={teacherSwitch.caption}
                            checked={values[teacherSwitch.key] !== 'false'}
                            disabled={!canEdit || loading || !masterEnabled}
                            onCheckedChange={(checked) => updateSwitch(teacherSwitch.key, checked)}
                          />
                        ) : null}
                        {studentSwitch ? (
                          <SettingSwitch
                            id={studentSwitch.key}
                            label={studentSwitch.label}
                            caption={studentSwitch.caption}
                            checked={values[studentSwitch.key] !== 'false'}
                            disabled={!canEdit || loading || !masterEnabled}
                            onCheckedChange={(checked) => updateSwitch(studentSwitch.key, checked)}
                          />
                        ) : null}
                      </div>

                      {!masterEnabled ? (
                        <p className="text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                          Role switches keep their saved values while the master switch is off.
                        </p>
                      ) : null}
                    </section>

                    <div
                      role="status"
                      className={cn(
                        'border px-4 py-3 text-sm',
                        STATUS_TONE_CLASSES[status.tone],
                      )}
                    >
                      <span className="text-xs font-bold uppercase tracking-wider">
                        Assistant status
                      </span>
                      <p className="mt-1 leading-relaxed">{status.message}</p>
                    </div>

                    <section className="space-y-3 border-t border-zinc-200 pt-4 dark:border-zinc-800">
                      <div>
                        <h2 className="text-xs font-bold uppercase tracking-wider text-maroon dark:text-golden">
                          Daily message limits
                        </h2>
                        <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                          How many messages one account may send per day. Counts start again at
                          midnight, campus time. A message that gets no reply is not counted.
                        </p>
                      </div>
                      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
                        {aiLimitFields.map((field) => (
                          <SettingFieldRow
                            key={field.key}
                            field={field}
                            value={values[field.key] ?? ''}
                            disabled={!canEdit || loading}
                            onChange={(value) => updateValue(field.key, value)}
                          />
                        ))}
                      </div>
                    </section>

                    <section className="space-y-3 border-t border-zinc-200 pt-4 dark:border-zinc-800">
                      <div>
                        <h2 className="text-xs font-bold uppercase tracking-wider text-maroon dark:text-golden">
                          Configuration
                        </h2>
                        <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                          Provider endpoint and credentials. Only super admins can reach the
                          assistant until every required piece is configured.
                        </p>
                      </div>

                      <div className="grid items-start gap-3 lg:grid-cols-2">
                        {aiFields.map((field) => (
                          <SettingFieldRow
                            key={field.key}
                            field={field}
                            value={values[field.key] ?? ''}
                            disabled={!canEdit || loading}
                            onChange={(value) => updateValue(field.key, value)}
                          />
                        ))}
                      </div>

                      <div className="space-y-3 border border-zinc-200 p-3.5 dark:border-zinc-800">
                        <div className="flex items-center gap-2">
                          <Sparkles
                            className="h-4 w-4 text-maroon dark:text-golden"
                            aria-hidden="true"
                          />
                          <Label htmlFor="ai_api_key">AI API key</Label>
                        </div>
                        {keyConfigured !== null ? (
                          <p
                            className={cn(
                              'text-xs',
                              keyConfigured
                                ? 'text-emerald-700 dark:text-emerald-300'
                                : 'text-zinc-500 dark:text-zinc-400',
                            )}
                          >
                            {keyConfigured
                              ? 'A key is stored encrypted on the server.'
                              : 'No key stored yet.'}
                          </p>
                        ) : (
                          <p className="text-xs text-zinc-500 dark:text-zinc-400">
                            Key status is hidden while the assistant is disabled by policy.
                          </p>
                        )}
                        <div className="flex flex-col gap-2 sm:flex-row">
                          <Input
                            id="ai_api_key"
                            type="password"
                            autoComplete="new-password"
                            spellCheck={false}
                            disabled={!canEdit || loading || keySaving}
                            value={apiKey}
                            onChange={(event) => setApiKey(event.target.value)}
                            placeholder={
                              keyConfigured
                                ? 'Configured — paste a new key to replace it'
                                : 'Paste the provider API key'
                            }
                          />
                          <Button
                            type="button"
                            onClick={() => void handleSaveKey()}
                            disabled={!canEdit || loading || keySaving}
                            className="shrink-0"
                          >
                            <KeyRound className="h-4 w-4" />
                            {keySaving ? 'Saving…' : 'Save key'}
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => void handleClearKey()}
                            disabled={!canEdit || loading || keySaving || keyConfigured === false}
                            className="shrink-0"
                          >
                            <Trash2 className="h-4 w-4" />
                            Clear
                          </Button>
                        </div>
                        <p className="text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                          Stored encrypted on the server and never shown again. Environment{' '}
                          <code>AI_API_KEY</code> remains supported as a fallback.
                        </p>
                        {keyFeedback ? (
                          <p
                            role="status"
                            className="text-sm text-zinc-600 dark:text-zinc-300"
                          >
                            {keyFeedback}
                          </p>
                        ) : null}
                      </div>
                    </section>

                    <section className="space-y-3 border-t border-zinc-200 pt-4 dark:border-zinc-800">
                      <div>
                        <h2 className="text-xs font-bold uppercase tracking-wider text-maroon dark:text-golden">
                          Reading attendance sheets
                        </h2>
                        <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                          Excel, CSV and computer-made PDF imports never use AI. These settings only cover scans
                          and photos.
                        </p>
                      </div>
                      <div className="grid items-start gap-3 lg:grid-cols-2">
                        {sheetSwitch ? (
                          <SettingSwitch
                            id={sheetSwitch.key}
                            label={sheetSwitch.label}
                            caption={sheetSwitch.caption}
                            checked={values[sheetSwitch.key] === 'true'}
                            disabled={!canEdit || loading}
                            onCheckedChange={(checked) => updateSwitch(sheetSwitch.key, checked)}
                          />
                        ) : null}
                        {visionFields.map((field) => (
                          <SettingFieldRow
                            key={field.key}
                            field={field}
                            value={values[field.key] ?? ''}
                            disabled={!canEdit || loading}
                            onChange={(value) => updateValue(field.key, value)}
                          />
                        ))}
                        <div className="border border-zinc-200 p-3.5 lg:col-span-2 dark:border-zinc-800">
                          <VisionKeyField disabled={!canEdit || loading} onSaved={() => void refreshCapabilities()} />
                        </div>
                      </div>
                    </section>
                  </div>
                ) : null}

                {activeTab === 'system' ? (
                  <div className="space-y-4">
                    <section className="space-y-3">
                      <div>
                        <h2 className="text-xs font-bold uppercase tracking-wider text-maroon dark:text-golden">
                          Institutional maintenance
                        </h2>
                        <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                          Closing the campus answers students and non-designated professors with a polite
                          maintenance screen. Health probes stay open for Docker, Coolify, and Cloudflare,
                          and mobile devices keep their offline attendance queue.
                        </p>
                      </div>
                      {SETTING_SWITCHES.filter((item) => item.tab === 'system').map((item) => (
                        <SettingSwitch
                          key={item.key}
                          id={item.key}
                          label={item.label}
                          caption={item.caption}
                          checked={values[item.key] === 'true'}
                          disabled={!canEdit || loading}
                          onCheckedChange={(checked) => updateSwitch(item.key, checked)}
                        />
                      ))}
                      {values.maintenance_mode_enabled === 'true' ? (
                        <p
                          role="status"
                          className="border-l-4 border-maroon bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-golden dark:bg-amber-950/30 dark:text-amber-300"
                        >
                          Maintenance mode is <span className="font-bold">ON</span> until you save it off.
                          Only super admins and IT coordinators can currently sign in.
                        </p>
                      ) : null}
                    </section>
                    <section className="grid items-start gap-3 lg:grid-cols-2 2xl:grid-cols-3">
                      {SETTING_FIELDS.filter((field) => field.tab === 'system').map((field) => {
                        const policyOnly = !isSuperAdmin && !isMaintenanceSettingKey(field.key)
                        return (
                          <div key={field.key}>
                            <SettingFieldRow
                              field={field}
                              value={values[field.key] ?? ''}
                              disabled={!canEdit || loading || policyOnly}
                              onChange={(value) => updateValue(field.key, value)}
                            />
                            {policyOnly ? (
                              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400" data-testid={`read-only-${field.key}`}>
                                Read-only: only a super admin can change the retention policy.
                              </p>
                            ) : null}
                          </div>
                        )
                      })}
                    </section>
                    <p className="text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                      Times are your device’s local time. Health endpoints (<code>/health</code>,{' '}
                      <code>/health/ready</code>) and the public status probe stay reachable throughout.
                    </p>
                  </div>
                ) : null}

                {activeTab === 'privacy' ? <PrivacyTabPanel /> : null}

                {activeTab !== 'privacy' ? (
                <div className="sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-col gap-3 border-t border-zinc-200 bg-white px-4 py-3 max-sm:pr-20 sm:flex-row-reverse sm:items-center sm:justify-end dark:border-zinc-800 dark:bg-zinc-900">
                  <div className="min-h-5">
                    {tabFeedback ? (
                      <p
                        role={tabFeedback.tone === 'error' ? 'alert' : 'status'}
                        className={cn(
                          'text-sm',
                          tabFeedback.tone === 'error'
                            ? 'text-red-700 dark:text-red-300'
                            : 'text-emerald-700 dark:text-emerald-300',
                        )}
                      >
                        {tabFeedback.message}
                      </p>
                    ) : null}
                  </div>
                  <Button
                    type="button"
                    onClick={() => void handleSave()}
                    disabled={
                      !canEdit ||
                      loading ||
                      Boolean(loadError) ||
                      savingTab !== null ||
                      !tabDirty ||
                      !isTabSaveable(activeTab, values)
                    }
                    className="shrink-0"
                  >
                    <Save className="h-4 w-4" />
                    {savingTab === activeTab ? 'Saving…' : 'Save changes'}
                  </Button>
                </div>
                ) : null}
              </div>
          </div>
          </div>
        </div>
      </main>
    </div>
  )
}

export default function InstitutionSettingsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-zinc-50 dark:bg-brand-black">
          <p role="status" className="text-sm font-semibold text-maroon dark:text-golden">
            Loading settings…
          </p>
        </div>
      }
    >
      <InstitutionSettingsPageInner />
    </Suspense>
  )
}
