'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import QRCode from 'qrcode'
import { Check, Copy, Download, KeyRound, Smartphone } from 'lucide-react'
import type { MfaSetupStart } from '@polycheck/shared'
import { api } from '@/lib/api-client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

/** Keeps only the digits, so pasted "123 456" or "123-456" still works. */
export const sixDigits = (value: string) => value.replace(/\D/g, '').slice(0, 6)

/**
 * Turns on two-step sign-in: scan a QR code with an authenticator app, type the code it shows, then keep the
 * one-time backup codes. Used by the forced setup screen and by the profile.
 */
export function MfaSetupFlow({ onDone, onCancel }: { onDone: () => void; onCancel?: () => void }) {
  const [setup, setSetup] = useState<MfaSetupStart | null>(null)
  const [qr, setQr] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null)

  // One setup per mount: a second request would replace the secret behind the QR code already shown.
  const started = useRef(false)

  const start = useCallback(async () => {
    setError('')
    setBusy(true)
    try {
      const next = await api.startMfaSetup()
      setSetup(next)
      setQr(await QRCode.toDataURL(next.otpauthUrl, { margin: 1, width: 220, color: { dark: '#1F1416' } }))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not start the setup. Try again.')
    } finally {
      setBusy(false)
    }
  }, [])

  useEffect(() => {
    if (started.current) return
    started.current = true
    void start()
  }, [start])

  const confirm = async (event: React.FormEvent) => {
    event.preventDefault()
    if (code.length !== 6) {
      setError('Type the 6-digit code your app shows for PolyCheck.')
      return
    }
    setError('')
    setBusy(true)
    try {
      const result = await api.enableMfa(code)
      setBackupCodes(result.backupCodes)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'That code did not work. Try the newest one.')
      setCode('')
    } finally {
      setBusy(false)
    }
  }

  if (backupCodes) return <BackupCodesView codes={backupCodes} onDone={onDone} />

  return (
    <section aria-labelledby="mfa-setup-title" className="w-full">
      <p className="mb-2 text-xs font-bold uppercase tracking-wider text-zinc-400">Two-step sign-in</p>
      <h2 id="mfa-setup-title" className="font-heading text-2xl font-bold text-foreground">
        Connect an authenticator app
      </h2>
      <ol className="mt-4 space-y-3 text-sm text-zinc-600 dark:text-zinc-300">
        <li className="flex gap-3">
          <StepNumber n={1} />
          <span>
            Install <strong>Google Authenticator</strong> or <strong>Microsoft Authenticator</strong> on your phone.
          </span>
        </li>
        <li className="flex gap-3">
          <StepNumber n={2} />
          <span>In the app, add an account and scan this QR code.</span>
        </li>
        <li className="flex gap-3">
          <StepNumber n={3} />
          <span>Type the 6-digit code the app shows for PolyCheck.</span>
        </li>
      </ol>

      <div className="mt-5 flex flex-col items-center gap-3 border border-zinc-200 bg-zinc-50 p-4 sm:flex-row sm:items-start dark:border-zinc-700 dark:bg-zinc-900">
        {qr ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={qr} alt="QR code for your authenticator app" width={176} height={176} className="border border-zinc-200 bg-white" />
        ) : (
          <div className="flex h-44 w-44 items-center justify-center border border-dashed border-zinc-300 text-xs text-zinc-500" role="status">
            {busy ? 'Preparing…' : 'No QR code'}
          </div>
        )}
        <div className="min-w-0 text-sm">
          <p className="flex items-center gap-2 font-semibold text-foreground">
            <Smartphone className="h-4 w-4" aria-hidden="true" />
            Can’t scan?
          </p>
          <p className="mt-1 text-zinc-600 dark:text-zinc-300">Choose “enter a setup key” in the app and type:</p>
          <p className="mt-2 break-all font-mono text-base font-semibold tracking-wider text-maroon dark:text-golden" data-testid="mfa-secret">
            {setup?.secret ?? '—'}
          </p>
          {setup ? <p className="mt-1 text-xs text-zinc-500">Account: {setup.accountLabel} · time-based</p> : null}
        </div>
      </div>

      <form onSubmit={(event) => void confirm(event)} className="mt-5 space-y-3">
        <Label htmlFor="mfa-setup-code" className="text-xs uppercase tracking-widest text-zinc-500">
          Code from the app
        </Label>
        <Input
          id="mfa-setup-code"
          inputMode="numeric"
          autoComplete="one-time-code"
          value={code}
          onChange={(event) => setCode(sixDigits(event.target.value))}
          placeholder="123456"
          className="h-12 rounded-none text-center font-mono text-2xl tracking-[0.4em]"
          aria-invalid={Boolean(error)}
          aria-describedby={error ? 'mfa-setup-error' : undefined}
        />
        {error ? (
          <p id="mfa-setup-error" role="alert" className="border border-red-300 bg-red-50 p-3 text-sm font-medium text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </p>
        ) : null}
        <div className="flex flex-col gap-3 pt-1 sm:flex-row">
          <Button type="submit" disabled={busy || !setup} className="h-12 flex-1 rounded-none font-bold uppercase tracking-wide">
            {busy && setup ? 'Checking…' : 'Turn on two-step sign-in'}
          </Button>
          {onCancel ? (
            <Button type="button" variant="outline" className="h-12 rounded-none" onClick={onCancel}>
              Cancel
            </Button>
          ) : null}
        </div>
        {!setup && !busy ? (
          <Button type="button" variant="outline" onClick={() => void start()}>
            Try again
          </Button>
        ) : null}
      </form>
    </section>
  )
}

function StepNumber({ n }: { n: number }) {
  return (
    <span aria-hidden="true" className="flex h-6 w-6 shrink-0 items-center justify-center bg-maroon text-xs font-bold text-white">
      {n}
    </span>
  )
}

/** Shown once. The person must confirm they saved the codes before continuing. */
export function BackupCodesView({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const [saved, setSaved] = useState(false)
  const [copied, setCopied] = useState(false)
  const text = `PolyCheck backup codes (each works once)\n\n${codes.join('\n')}\n`

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'polycheck-backup-codes.txt'
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <section aria-labelledby="mfa-backup-title" className="w-full">
      <p className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
        <Check className="h-4 w-4" aria-hidden="true" />
        Two-step sign-in is on
      </p>
      <h2 id="mfa-backup-title" className="font-heading text-2xl font-bold text-foreground">
        Save your backup codes
      </h2>
      <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-300">
        If you lose your phone, each code below signs you in once. Keep them somewhere safe, away from your phone.
        They will not be shown again.
      </p>
      <ul className="mt-4 grid grid-cols-2 gap-2 border border-zinc-200 bg-zinc-50 p-4 font-mono text-base font-semibold tracking-wider dark:border-zinc-700 dark:bg-zinc-900" data-testid="mfa-backup-codes">
        {codes.map((item) => (
          <li key={item} className="flex items-center gap-2">
            <KeyRound className="h-3.5 w-3.5 shrink-0 text-zinc-400" aria-hidden="true" />
            {item}
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={() => void copy()}>
          <Copy aria-hidden="true" />
          {copied ? 'Copied' : 'Copy'}
        </Button>
        <Button type="button" variant="outline" onClick={download}>
          <Download aria-hidden="true" />
          Download
        </Button>
      </div>
      <label className="mt-4 flex items-start gap-3 text-sm text-foreground">
        <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#7B1113]" checked={saved} onChange={(event) => setSaved(event.target.checked)} />
        I saved these codes somewhere safe.
      </label>
      <Button type="button" className="mt-4 h-12 w-full rounded-none font-bold uppercase tracking-wide" disabled={!saved} onClick={onDone}>
        Continue
      </Button>
    </section>
  )
}
