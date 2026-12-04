'use client'

import { useCallback, useEffect, useState } from 'react'
import { KeyRound, ShieldCheck, ShieldOff } from 'lucide-react'
import { formatDisplayDate, type MfaStatus, type User } from '@polycheck/shared'
import { api } from '@/lib/api-client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { BackupCodesView, MfaSetupFlow, sixDigits } from '@/components/auth/MfaSetupFlow'

type Action = 'regenerate' | 'disable' | null

/** Profile section for staff: turn two-step sign-in on, make new backup codes, or turn it off when allowed. */
export function TwoStepPanel({ user, onUpdated }: { user: User; onUpdated: (user: User) => void }) {
  const [status, setStatus] = useState<MfaStatus | null>(null)
  const [loadError, setLoadError] = useState('')
  const [settingUp, setSettingUp] = useState(false)
  const [action, setAction] = useState<Action>(null)
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [freshCodes, setFreshCodes] = useState<string[] | null>(null)

  const load = useCallback(async () => {
    setLoadError('')
    try {
      setStatus(await api.getMfaStatus())
    } catch (cause) {
      setLoadError(cause instanceof Error ? cause.message : 'Could not load two-step sign-in.')
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const finishChange = async () => {
    await load()
    const refreshed = api.getCurrentUser()
    if (refreshed) onUpdated(refreshed)
  }

  const runAction = async (event: React.FormEvent) => {
    event.preventDefault()
    if (code.length !== 6) {
      setError('Type the 6-digit code from your authenticator app.')
      return
    }
    setError('')
    setBusy(true)
    try {
      if (action === 'regenerate') {
        const result = await api.regenerateMfaBackupCodes(code)
        setFreshCodes(result.backupCodes)
      } else if (action === 'disable') {
        await api.disableMfa(code)
        await finishChange()
      }
      setAction(null)
      setCode('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'That code did not work.')
      setCode('')
    } finally {
      setBusy(false)
    }
  }

  if (freshCodes) {
    return (
      <PanelFrame>
        <BackupCodesView
          codes={freshCodes}
          onDone={() => {
            setFreshCodes(null)
            void load()
          }}
        />
      </PanelFrame>
    )
  }

  if (settingUp) {
    return (
      <PanelFrame>
        <MfaSetupFlow
          onDone={() => {
            setSettingUp(false)
            void finishChange()
          }}
          onCancel={() => setSettingUp(false)}
        />
      </PanelFrame>
    )
  }

  return (
    <PanelFrame>
      <div className="flex items-start gap-3">
        {status?.enabled ? (
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
        ) : (
          <ShieldOff className="mt-0.5 h-5 w-5 shrink-0 text-zinc-400" aria-hidden="true" />
        )}
        <div className="min-w-0 flex-1">
          <h3 className="font-heading text-base font-bold text-foreground">Two-step sign-in</h3>
          {loadError ? (
            <p role="alert" className="mt-1 text-sm text-red-700 dark:text-red-300">
              {loadError}{' '}
              <button type="button" className="font-semibold underline" onClick={() => void load()}>
                Try again
              </button>
            </p>
          ) : !status ? (
            <p className="mt-1 text-sm text-zinc-500" role="status">
              Loading…
            </p>
          ) : status.enabled ? (
            <div className="mt-1 space-y-1 text-sm text-zinc-600 dark:text-zinc-300">
              <p>
                <strong className="text-emerald-700 dark:text-emerald-400">On.</strong> Signing in asks for a code from
                your authenticator app
                {status.enabledAt ? ` (since ${formatDisplayDate(status.enabledAt)})` : ''}.
              </p>
              <p data-testid="mfa-backup-remaining">
                {status.backupCodesRemaining} of 10 backup codes left.
                {status.backupCodesRemaining <= 3 ? ' Make new ones soon.' : ''}
              </p>
              {status.emailFallbackAvailable ? <p>A code can also be emailed to you at sign-in.</p> : null}
              {status.required ? (
                <p className="text-zinc-500">Your account must keep it on.</p>
              ) : null}
            </div>
          ) : (
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-300">
              Off. Add a code from your phone at sign-in, so a stolen password alone cannot get into your account.
            </p>
          )}
        </div>
      </div>

      {status && !action ? (
        <div className="mt-4 flex flex-wrap gap-2">
          {status.enabled ? (
            <>
              <Button type="button" variant="outline" onClick={() => setAction('regenerate')}>
                <KeyRound aria-hidden="true" />
                Make new backup codes
              </Button>
              {!status.required ? (
                <Button type="button" variant="outline" onClick={() => setAction('disable')}>
                  Turn off
                </Button>
              ) : null}
            </>
          ) : (
            <Button type="button" onClick={() => setSettingUp(true)}>
              <ShieldCheck aria-hidden="true" />
              Turn on two-step sign-in
            </Button>
          )}
        </div>
      ) : null}

      {action ? (
        <form onSubmit={(event) => void runAction(event)} className="mt-4 space-y-3 border-t border-zinc-200 pt-4 dark:border-zinc-700">
          <Label htmlFor="mfa-manage-code" className="text-xs uppercase tracking-widest text-zinc-500">
            {action === 'regenerate'
              ? 'Code from your app (your old backup codes stop working)'
              : 'Code from your app'}
          </Label>
          <Input
            id="mfa-manage-code"
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            onChange={(event) => setCode(sixDigits(event.target.value))}
            placeholder="123456"
            className="h-11 max-w-xs rounded-none font-mono text-xl tracking-[0.3em]"
            aria-invalid={Boolean(error)}
          />
          {error ? (
            <p role="alert" className="text-sm font-medium text-red-700 dark:text-red-300">
              {error}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy}>
              {busy ? 'Checking…' : action === 'regenerate' ? 'Make new codes' : 'Turn off two-step sign-in'}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setAction(null)
                setCode('')
                setError('')
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      ) : null}
      <p className="sr-only">Signed in as {user.fullName}</p>
    </PanelFrame>
  )
}

function PanelFrame({ children }: { children: React.ReactNode }) {
  return (
    <section className="border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-700 dark:bg-zinc-900" data-testid="two-step-panel">
      {children}
    </section>
  )
}
