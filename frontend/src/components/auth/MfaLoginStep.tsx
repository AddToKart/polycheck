'use client'

import { useState } from 'react'
import { KeyRound, Mail, ShieldCheck } from 'lucide-react'
import type { User } from '@polycheck/shared'
import { api, type MfaChallengeInfo } from '@/lib/api-client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { sixDigits } from './MfaSetupFlow'

/**
 * Second step of a staff sign-in. The email and password stay in this screen's memory only and are sent again
 * with the code; the server keeps nothing between the two requests.
 */
export function MfaLoginStep({
  email,
  password,
  challenge,
  onSignedIn,
  onBack,
}: {
  email: string
  password: string
  challenge: MfaChallengeInfo
  onSignedIn: (user: User) => void
  onBack: () => void
}) {
  const [mode, setMode] = useState<'code' | 'backup'>('code')
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [emailNote, setEmailNote] = useState('')
  const canEmail = challenge.methods.includes('email')

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    const value = code.trim()
    if (mode === 'code' && value.length !== 6) {
      setError('Type the 6-digit code.')
      return
    }
    if (mode === 'backup' && value.replace(/[\s-]/g, '').length !== 8) {
      setError('A backup code has 8 letters and numbers, like ABCD-EFGH.')
      return
    }
    setError('')
    setBusy(true)
    try {
      const user = await api.loginFaculty(email, password, { mfaCode: value })
      if (user) onSignedIn(user)
      else setError('Sign-in failed. Try again.')
    } catch (cause) {
      const failure = cause as { code?: string; message?: string }
      if (failure?.code === 'mfa_challenge_expired' || failure?.code === 'mfa_required') {
        setError('This sign-in step expired. Go back and sign in again.')
      } else {
        setError(failure?.message || 'That code did not work.')
      }
      setCode('')
    } finally {
      setBusy(false)
    }
  }

  const sendEmail = async () => {
    setError('')
    setEmailNote('')
    try {
      const result = await api.requestMfaEmailCode(challenge.token)
      setEmailNote(`A code was sent to ${result.sentTo}. It can take a minute to arrive and works for 10 minutes.`)
      setMode('code')
    } catch (cause) {
      const failure = cause as { code?: string; message?: string }
      if (failure?.code === 'mfa_challenge_expired') setError('This sign-in step expired. Go back and sign in again.')
      else setError(failure?.message || 'The code could not be emailed.')
    }
  }

  return (
    <section aria-labelledby="mfa-login-title" className="w-full">
      <p className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-zinc-400">
        <ShieldCheck className="h-4 w-4" aria-hidden="true" />
        Two-step sign-in
      </p>
      <h2 id="mfa-login-title" className="font-heading text-3xl font-bold text-foreground">
        {mode === 'code' ? 'Enter your code' : 'Use a backup code'}
      </h2>
      <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">
        {mode === 'code'
          ? 'Open your authenticator app and type the 6-digit code shown for PolyCheck.'
          : 'Type one of the backup codes you saved when you turned on two-step sign-in. Each works once.'}
      </p>

      <form onSubmit={(event) => void submit(event)} className="mt-6 space-y-4">
        <Label htmlFor="mfa-login-code" className="text-xs uppercase tracking-widest text-zinc-500">
          {mode === 'code' ? 'Code' : 'Backup code'}
        </Label>
        <Input
          id="mfa-login-code"
          autoFocus
          inputMode={mode === 'code' ? 'numeric' : 'text'}
          autoComplete="one-time-code"
          value={code}
          onChange={(event) =>
            setCode(mode === 'code' ? sixDigits(event.target.value) : event.target.value.toUpperCase().slice(0, 9))
          }
          placeholder={mode === 'code' ? '123456' : 'ABCD-EFGH'}
          className="h-12 rounded-none text-center font-mono text-2xl tracking-[0.3em]"
          aria-invalid={Boolean(error)}
          aria-describedby={error ? 'mfa-login-error' : undefined}
        />
        {emailNote ? (
          <p role="status" className="border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
            {emailNote}
          </p>
        ) : null}
        {error ? (
          <p id="mfa-login-error" role="alert" className="border border-red-300 bg-red-50 p-3 text-sm font-medium text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </p>
        ) : null}
        <Button type="submit" disabled={busy} className="h-12 w-full rounded-none text-base font-bold uppercase tracking-wide">
          {busy ? 'Checking…' : 'Verify and sign in'}
        </Button>
      </form>

      <div className="mt-5 flex flex-col gap-2 border-t border-zinc-200 pt-4 text-sm dark:border-zinc-800">
        <button
          type="button"
          className="inline-flex min-h-10 items-center gap-2 text-left font-semibold text-maroon hover:underline dark:text-golden"
          onClick={() => {
            setMode(mode === 'code' ? 'backup' : 'code')
            setCode('')
            setError('')
          }}
        >
          <KeyRound className="h-4 w-4" aria-hidden="true" />
          {mode === 'code' ? 'Lost your phone? Use a backup code' : 'Use the code from my app instead'}
        </button>
        {canEmail ? (
          <button
            type="button"
            className="inline-flex min-h-10 items-center gap-2 text-left font-semibold text-maroon hover:underline dark:text-golden"
            onClick={() => void sendEmail()}
          >
            <Mail className="h-4 w-4" aria-hidden="true" />
            Email me a code{challenge.emailHint ? ` at ${challenge.emailHint}` : ''}
          </button>
        ) : null}
        <button
          type="button"
          className="inline-flex min-h-10 items-center text-left text-zinc-500 hover:underline"
          onClick={onBack}
        >
          Back to sign in
        </button>
      </div>
    </section>
  )
}
