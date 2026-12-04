'use client'

import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, Link2, Unlink, Video } from 'lucide-react'
import { MEETING_PROVIDER_LABELS, formatDateTime, type MeetingConnectionStatus, type MeetingProvider } from '@polycheck/shared'
import { api } from '@/lib/api-client'
import { Button } from '@/components/ui/button'
import { describeMutationError } from '@/lib/run-mutation'

const WHAT_IT_READS: Record<MeetingProvider, string> = {
  google_meet:
    'Reads who joined your Google Meet meetings and when (Meet API, read only). Works with meetings you create with this account.',
  microsoft_teams:
    'Reads the attendance report of Teams meetings you organise (Microsoft Graph, read only). Needs a work or school Microsoft account; personal accounts are not supported by Microsoft.',
}

/**
 * The professor's Google and Microsoft accounts, connected so an online class's meeting attendance can be read
 * without downloading the file. PolyCheck keeps only a sealed refresh token and asks for read access only.
 */
export function MeetingAccountsPanel() {
  const [items, setItems] = useState<MeetingConnectionStatus[] | null>(null)
  const [busy, setBusy] = useState<MeetingProvider | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      setItems(await api.getMeetingConnections())
      setError('')
    } catch (cause) {
      setItems([])
      setError(describeMutationError(cause, 'Meeting accounts could not load.'))
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const connect = async (provider: MeetingProvider) => {
    setBusy(provider)
    setError('')
    try {
      const { authorizeUrl } = await api.connectMeetingAccount(provider, undefined)
      window.location.assign(authorizeUrl)
    } catch (cause) {
      setError(describeMutationError(cause, 'That did not work.'))
      setBusy(null)
    }
  }

  const disconnect = async (provider: MeetingProvider) => {
    setBusy(provider)
    setError('')
    try {
      await api.disconnectMeetingAccount(provider)
      await load()
    } catch (cause) {
      setError(describeMutationError(cause, 'That did not work.'))
    } finally {
      setBusy(null)
    }
  }

  return (
    <section aria-labelledby="meeting-accounts-heading" className="space-y-4">
      <div>
        <h2 id="meeting-accounts-heading" className="flex items-center gap-2 font-heading text-lg font-bold">
          <Video className="h-5 w-5 text-maroon dark:text-golden" aria-hidden="true" /> Meeting accounts
        </h2>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Connect the account you hold online classes with, and an online class can read its meeting attendance with one
          button. Without it you can still upload the attendance file. Either way it is a report only and never changes
          an attendance mark.
        </p>
      </div>
      {error ? (
        <p role="alert" className="border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
          {error}
        </p>
      ) : null}
      {items === null ? <p className="text-sm text-zinc-500">Loading…</p> : null}
      <ul className="space-y-3">
        {(items ?? []).map((item) => (
          <li key={item.provider} className="border border-zinc-200 p-4 dark:border-zinc-800" data-testid={`meeting-account-${item.provider}`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold text-foreground">{MEETING_PROVIDER_LABELS[item.provider]}</p>
                <p className="mt-0.5 text-xs text-zinc-500">{WHAT_IT_READS[item.provider]}</p>
                {item.connected ? (
                  <p className="mt-2 flex items-center gap-1.5 text-sm text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    Connected{item.accountEmail ? ` as ${item.accountEmail}` : ''}
                    {item.connectedAt ? ` since ${formatDateTime(item.connectedAt)}` : ''}
                  </p>
                ) : !item.available ? (
                  <p className="mt-2 text-sm text-amber-700 dark:text-amber-400">Not set up on this server yet. Upload the attendance file instead.</p>
                ) : null}
              </div>
              {item.connected ? (
                <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => void disconnect(item.provider)}>
                  <Unlink aria-hidden="true" /> Disconnect
                </Button>
              ) : (
                <Button size="sm" disabled={!item.available || busy !== null} onClick={() => void connect(item.provider)}>
                  <Link2 aria-hidden="true" /> {busy === item.provider ? 'Opening…' : 'Connect'}
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
