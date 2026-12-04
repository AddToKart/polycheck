'use client'

import { useEffect } from 'react'
import { MEETING_PROVIDER_LABELS, type MeetingProvider } from '@polycheck/shared'
import { useNotifications } from '@/lib/notifications'

const OUTCOMES: Record<string, { tone: 'success' | 'error' | 'info'; title: string; message: (name: string) => string }> = {
  connected: { tone: 'success', title: 'Account connected', message: (name) => `PolyCheck can now read your ${name} meeting attendance.` },
  cancelled: { tone: 'info', title: 'Not connected', message: () => 'The sign-in was cancelled. Nothing changed.' },
  expired: { tone: 'error', title: 'Not connected', message: () => 'The sign-in took too long. Try connecting again.' },
  failed: { tone: 'error', title: 'Not connected', message: (name) => `${name} did not finish the sign-in. Try again.` },
  not_set_up: { tone: 'error', title: 'Not set up', message: (name) => `${name} is not set up on this server yet.` },
  no_offline_access: {
    tone: 'error',
    title: 'Not connected',
    message: () => 'The account did not allow PolyCheck to keep access. Disconnect PolyCheck in your account settings and connect again.',
  },
}

/** After Google or Microsoft sends the browser back, says how it went once and tidies the address. */
export function useMeetingConnectResult() {
  const { addNotification } = useNotifications()
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const outcome = params.get('meeting')
    if (!outcome || !OUTCOMES[outcome]) return
    const provider = params.get('provider') as MeetingProvider | null
    const name = provider && MEETING_PROVIDER_LABELS[provider] ? MEETING_PROVIDER_LABELS[provider] : 'The meeting platform'
    const copy = OUTCOMES[outcome]
    addNotification(copy.tone, copy.title, copy.message(name))
    params.delete('meeting')
    params.delete('provider')
    const query = params.toString()
    window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}`)
  }, [addNotification])
}
