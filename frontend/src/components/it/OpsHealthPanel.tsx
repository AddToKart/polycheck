'use client'

import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, RefreshCw, Server } from 'lucide-react'
import { SYSTEM_ALERT_LABELS, formatDateTime, type ItDiagnostics, type SystemAlert } from '@polycheck/shared'
import { api } from '@/lib/api-client'
import { Button } from '@/components/ui/button'

const REFRESH_MS = 30_000

/** Loads the IT diagnostics and refreshes them every 30 s while the page is visible. */
export function useItDiagnostics() {
  const [data, setData] = useState<ItDiagnostics | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    setBusy(true)
    try {
      setData(await api.getItDiagnostics())
      setError('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to load diagnostics')
    } finally {
      setBusy(false)
    }
  }, [])

  useEffect(() => {
    void load()
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load()
    }, REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [load])

  return { data, error, busy, reload: load }
}

const megabytes = (bytes: number) => `${Math.round(bytes / 1_048_576)} MB`
const uptime = (seconds: number) => {
  const hours = Math.floor(seconds / 3600)
  return hours >= 24 ? `${Math.floor(hours / 24)} d ${hours % 24} h` : `${hours} h ${Math.floor((seconds % 3600) / 60)} min`
}

/** Problems going on now and recently, then every backend instance (not only the one that answered). */
export function OpsHealthPanel({ diagnostics }: { diagnostics: ReturnType<typeof useItDiagnostics> }) {
  const { data, error, busy, reload } = diagnostics
  const open = data?.alerts.filter((alert) => alert.state === 'down') ?? []
  const recent = data?.alerts.filter((alert) => alert.state === 'recovered').slice(0, 5) ?? []

  return (
    <section aria-labelledby="ops-health-title" className="border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900" data-testid="ops-health-panel">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 px-5 py-3 dark:border-zinc-800">
        <h2 id="ops-health-title" className="font-heading text-base font-bold">
          Alerts and instances
        </h2>
        <Button variant="outline" size="sm" onClick={() => void reload()} disabled={busy}>
          <RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin motion-reduce:animate-none' : ''}`} aria-hidden="true" />
          Refresh
        </Button>
      </header>
      <div className="space-y-5 p-5">
        {error ? (
          <p role="alert" className="text-sm text-red-700 dark:text-red-300">
            {error}
          </p>
        ) : null}

        {open.length > 0 ? (
          <ul className="space-y-2" aria-label="Problems going on now">
            {open.map((alert) => (
              <AlertRow key={alert.id} alert={alert} />
            ))}
          </ul>
        ) : data ? (
          <p className="flex items-center gap-2 text-sm font-semibold text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            No problems right now. Checks run every minute; IT coordinators and super admins are notified when one starts
            or clears.
          </p>
        ) : null}

        {recent.length > 0 ? (
          <div>
            <h3 className="mb-1.5 text-xs font-bold uppercase tracking-widest text-zinc-500">Recently cleared</h3>
            <ul className="space-y-2">
              {recent.map((alert) => (
                <AlertRow key={alert.id} alert={alert} />
              ))}
            </ul>
          </div>
        ) : null}

        <div>
          <h3 className="mb-1.5 text-xs font-bold uppercase tracking-widest text-zinc-500">
            Backend instances ({data?.instances.length ?? 0})
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="text-left text-xs uppercase tracking-wider text-zinc-500">
                <tr>
                  <th className="py-1.5 pr-3">Instance</th>
                  <th className="py-1.5 pr-3">Status</th>
                  <th className="py-1.5 pr-3">Up for</th>
                  <th className="py-1.5 pr-3">p95</th>
                  <th className="py-1.5 pr-3">Memory</th>
                  <th className="py-1.5 pr-3">Sockets</th>
                  <th className="py-1.5">Last report</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {(data?.instances ?? []).map((instance) => (
                  <tr key={instance.instanceId} data-testid="ops-instance-row">
                    <td className="py-2 pr-3">
                      <span className="flex items-center gap-2 font-semibold">
                        <Server className="h-4 w-4 text-zinc-400" aria-hidden="true" />
                        {instance.hostname}
                      </span>
                      <span className="block font-mono text-xs text-zinc-500">{instance.instanceId}</span>
                    </td>
                    <td className="py-2 pr-3">
                      {instance.stale ? (
                        <span className="font-semibold text-amber-700 dark:text-amber-400">Not reporting</span>
                      ) : instance.snapshot.databaseReady && instance.snapshot.redisReady ? (
                        <span className="font-semibold text-emerald-700 dark:text-emerald-400">Healthy</span>
                      ) : (
                        <span className="font-semibold text-red-700 dark:text-red-300">
                          {instance.snapshot.databaseReady ? 'Redis down' : 'Database down'}
                        </span>
                      )}
                    </td>
                    <td className="py-2 pr-3 tabular-nums">{uptime(instance.snapshot.uptimeSeconds)}</td>
                    <td className="py-2 pr-3 tabular-nums">
                      {instance.snapshot.latencyP95Ms === null ? '—' : `${Math.round(instance.snapshot.latencyP95Ms)} ms`}
                    </td>
                    <td className="py-2 pr-3 tabular-nums">{megabytes(instance.snapshot.memoryRssBytes)}</td>
                    <td className="py-2 pr-3 tabular-nums">{instance.snapshot.activeSockets}</td>
                    <td className="py-2 text-zinc-600 dark:text-zinc-400">{formatDateTime(instance.lastSeenAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-zinc-500">
            Each backend process reports every 5 seconds. The live charts above come from the instance that answered this
            page; this table covers all of them.
          </p>
        </div>
      </div>
    </section>
  )
}

function AlertRow({ alert }: { alert: SystemAlert }) {
  const down = alert.state === 'down'
  return (
    <li
      className={`flex items-start gap-3 border px-3 py-2 text-sm ${
        down
          ? 'border-red-300 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200'
          : 'border-zinc-200 text-zinc-700 dark:border-zinc-800 dark:text-zinc-300'
      }`}
      data-testid={down ? 'ops-alert-open' : 'ops-alert-cleared'}
    >
      {down ? (
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      ) : (
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
      )}
      <div className="min-w-0">
        <p className="font-semibold">{SYSTEM_ALERT_LABELS[alert.check]}</p>
        <p>{alert.message}</p>
        <p className="text-xs opacity-80">
          Started {formatDateTime(alert.startedAt)}
          {alert.endedAt ? ` · cleared ${formatDateTime(alert.endedAt)}` : ''}
        </p>
      </div>
    </li>
  )
}
