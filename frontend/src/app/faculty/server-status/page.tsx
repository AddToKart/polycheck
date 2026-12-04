'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import {
  Activity,
  AlertTriangle,
  Clock,
  Cpu,
  Database,
  MemoryStick,
  Radio,
  RefreshCw,
  Wifi,
  WifiOff,
  type LucideIcon,
} from 'lucide-react'
import { canAccessItOperations } from '@polycheck/shared'
import type { User } from '@polycheck/shared'
import { api, requestUserLogout } from '@/lib/api-client'
import { subscribeToServerStatus } from '@/lib/realtime'
import { Sidebar } from '@/components/layout/sidebar'
import { PageHeader } from '@/components/list/ListParts'
import { OpsHealthPanel, useItDiagnostics } from '@/components/it/OpsHealthPanel'
import { LiveDot } from '@/components/visual/visual'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/lib/hooks'
import {
  appendServerSample,
  formatByteSize,
  formatLatency,
  formatPercent,
  formatRate,
  formatSnapshotTimestamp,
  formatUptime,
  SERVER_HISTORY_MAX_SAMPLES,
  seriesWithGaps,
  sparklineSegments,
  type ServerHistorySample,
} from '@/lib/server-status'
import { signedInAs } from '@/lib/signed-in'
import { PageLoading } from '@/components/layout/PageLoading'

interface ChartSeries {
  name: string
  values: Array<number | null>
  className: string
}

function Sparkline({ label, series }: { label: string; series: ChartSeries[] }) {
  const hasData = series.some((entry) => entry.values.some((value) => value !== null && Number.isFinite(value)))
  return (
    <svg
      viewBox="0 0 100 32"
      preserveAspectRatio="none"
      role="img"
      aria-label={label}
      className="h-16 w-full"
    >
      {hasData ? (
        series.map((entry, seriesIndex) =>
          sparklineSegments(entry.values).map((points, segmentIndex) => (
            <g key={`${seriesIndex}-${segmentIndex}`} className={entry.className}>
              {seriesIndex === 0 && points.length > 1 ? (
                <polygon
                  points={`${points[0]!.x},32 ${points.map((point) => `${point.x},${point.y}`).join(' ')} ${points[points.length - 1]!.x},32`}
                  fill="currentColor"
                  fillOpacity={0.1}
                />
              ) : null}
            <polyline
              points={points.map((point) => `${point.x},${point.y}`).join(' ')}
              fill="none"
              stroke="currentColor"
              strokeWidth={1.5}
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
            </g>
          )),
        )
      ) : (
        <line
          x1="0"
          y1="16"
          x2="100"
          y2="16"
          stroke="currentColor"
          strokeOpacity="0.25"
          strokeDasharray="3 3"
          className="text-zinc-400"
        />
      )}
    </svg>
  )
}

function ReadinessGauge({ label, ready }: { label: string; ready: boolean | null }) {
  const state = ready === null ? 'unknown' : ready ? 'ready' : 'unavailable'
  return (
    <div
      role="img"
      aria-label={`${label}: ${state}`}
      className={`flex items-center gap-3 border border-l-4 p-3 ${
        state === 'ready'
          ? 'border-zinc-200 border-l-emerald-600 bg-emerald-50/60 dark:border-zinc-800 dark:border-l-emerald-400 dark:bg-emerald-950/20'
          : state === 'unavailable'
            ? 'border-zinc-200 border-l-red-600 bg-red-50/60 dark:border-zinc-800 dark:border-l-red-400 dark:bg-red-950/20'
            : 'border-zinc-200 border-l-zinc-400 dark:border-zinc-800'
      }`}
    >
      {state === 'ready' ? (
        <LiveDot />
      ) : (
        <span aria-hidden="true" className={`h-2 w-2 shrink-0 ${state === 'unavailable' ? 'bg-red-600 dark:bg-red-400' : 'bg-zinc-400'}`} />
      )}
      <span className="min-w-0">
        <span className="block text-sm font-bold text-foreground">{label}</span>
        <span className="block text-xs font-semibold text-zinc-600 dark:text-zinc-400">
          {state === 'ready' ? 'Ready' : state === 'unavailable' ? 'Unavailable' : 'No data'}
        </span>
      </span>
    </div>
  )
}

function MetricCard({
  title,
  value,
  caption,
  icon: Icon,
  children,
}: {
  title: string
  value: string
  caption?: string
  icon: LucideIcon
  children: React.ReactNode
}) {
  return (
    <section className="flex flex-col border border-t-[3px] border-zinc-200 border-t-maroon bg-white shadow-[0_1px_2px_rgba(74,10,11,0.05)] dark:border-zinc-800 dark:border-t-golden/60 dark:bg-zinc-900">
      <div className="flex items-start justify-between gap-3 border-b border-zinc-200 bg-[linear-gradient(90deg,rgba(123,17,19,0.06),rgba(123,17,19,0)_62%)] p-4 dark:border-zinc-800 dark:bg-[linear-gradient(90deg,rgba(255,223,0,0.07),rgba(255,223,0,0)_62%)]">
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-zinc-600 dark:text-zinc-400">{title}</h2>
          <p className="mt-1 font-heading text-3xl font-bold text-foreground">{value}</p>
          {caption ? <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{caption}</p> : null}
        </div>
        <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center bg-maroon text-golden">
          <Icon className="h-4 w-4" />
        </span>
      </div>
      <div className="flex-1 p-4">{children}</div>
    </section>
  )
}

export default function ServerStatusPage() {
  const router = useRouter()
  const [user, setUser] = useState<User | null>(signedInAs<User>(canAccessItOperations))
  const [history, setHistory] = useState<ServerHistorySample[]>([])
  const [connected, setConnected] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const diagnostics = useItDiagnostics()

  useEffect(() => {
    const current = api.getCurrentUser()
    if (!current || !canAccessItOperations(current)) {
      router.replace('/faculty')
      return
    }
    setUser(current)
  }, [router])

  const loadSnapshot = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const snapshot = await api.getServerStatus()
      setHistory((current) => appendServerSample(current, snapshot, Date.now()))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to load the server status snapshot')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!user) return
    void loadSnapshot()
    const unsubscribe = subscribeToServerStatus(
      (snapshot) => {
        // Do not append ticks while the tab is hidden: on return the derived
        // rates would be smeared across the hidden interval and draw spikes.
        if (document.visibilityState === 'hidden') return
        setHistory((current) => appendServerSample(current, snapshot, Date.now()))
      },
      setConnected,
    )
    return unsubscribe
  }, [loadSnapshot, user])

  const latest = history.length ? history[history.length - 1].snapshot : null

  const series = useMemo(
    () => ({
      requestRate: seriesWithGaps(history, (sample) => sample.rates?.requestRatePerSecond ?? null),
      errorRate: seriesWithGaps(history, (sample) => sample.rates?.errorRatePerSecond ?? null),
      p50: seriesWithGaps(history, (sample) => sample.snapshot.latencyP50Ms),
      p95: seriesWithGaps(history, (sample) => sample.snapshot.latencyP95Ms),
      lag: seriesWithGaps(history, (sample) => sample.snapshot.eventLoopLagMs),
      rss: seriesWithGaps(history, (sample) => sample.snapshot.memoryRssBytes),
      cpu: seriesWithGaps(history, (sample) => sample.rates?.cpuPercent ?? null),
    }),
    [history],
  )

  const connectionLabel = connected ? 'Live' : latest ? 'Reconnecting…' : 'Connecting…'
  const lastTick = latest ? formatSnapshotTimestamp(latest.timestamp) : '—'

  if (!user) return <PageLoading />

  if (loading && !latest) {
    return (
      <div className="min-h-screen flex flex-col md:flex-row bg-zinc-50 dark:bg-brand-black">
        <Sidebar user={user} onLogout={() => { void requestUserLogout().then((outcome) => { if (outcome.loggedOut) router.push('/') }) }} />
        <main className="flex flex-1 items-center justify-center">
          <div className="text-center">
            <LoadingSpinner size="lg" />
            <p className="mt-4 text-xs font-bold uppercase tracking-widest text-zinc-500">
              Loading server snapshot…
            </p>
          </div>
        </main>
      </div>
    )
  }

  if (error && !latest) {
    return (
      <div className="min-h-screen flex flex-col md:flex-row bg-zinc-50 dark:bg-brand-black">
        <Sidebar user={user} onLogout={() => { void requestUserLogout().then((outcome) => { if (outcome.loggedOut) router.push('/') }) }} />
        <main className="flex flex-1 items-center justify-center p-6">
          <div
            role="alert"
            className="w-full max-w-md border border-red-300 bg-red-50 p-8 text-center dark:border-red-900 dark:bg-red-950/30"
          >
            <AlertTriangle className="mx-auto mb-3 h-8 w-8 text-red-600 dark:text-red-400" />
            <h1 className="text-lg font-heading font-bold text-red-800 dark:text-red-300">
              Server status unavailable
            </h1>
            <p className="mt-2 text-sm text-red-700/80 dark:text-red-300/80">{error}</p>
            <div className="mt-5 flex justify-center gap-3">
              <Button onClick={() => void loadSnapshot()}>
                <RefreshCw className="h-4 w-4" /> Retry
              </Button>
              <Button variant="outline" asChild>
                <Link href="/faculty">Back to dashboard</Link>
              </Button>
            </div>
          </div>
        </main>
      </div>
    )
  }

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-zinc-50 dark:bg-brand-black">
      <Sidebar user={user} onLogout={() => { void requestUserLogout().then((outcome) => { if (outcome.loggedOut) router.push('/') }) }} />

      <main className="min-w-0 flex-1">
        <div className="page-shell">
          <PageHeader
            title="Server Status"
            description="Live measurements from this server. The history covers about the last 15 minutes and stays in this browser only."
            actions={
              <>
                <div
                  role="status"
                  aria-live="polite"
                  className={`flex min-h-10 max-w-full flex-wrap items-center gap-2 border px-3 py-2 text-xs font-bold uppercase tracking-wider ${
                    connected ? 'border-white/25 bg-black/25 text-white' : 'border-golden bg-golden text-maroon-dark'
                  }`}
                >
                  {connected ? <LiveDot className="text-emerald-400 dark:text-emerald-400" /> : <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />}
                  {connectionLabel}
                  <span className={`normal-case tracking-normal ${connected ? 'text-white/75' : 'text-maroon-dark/80'}`}>· last tick {lastTick}</span>
                </div>
                <Button variant="outline" onClick={() => void loadSnapshot()} disabled={loading}>
                  <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                  Snapshot
                </Button>
              </>
            }
          />

          {error ? (
            <div
              role="alert"
              className="mb-6 flex flex-col gap-2 border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800 sm:flex-row sm:items-center sm:justify-between dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300"
            >
              <span>Snapshot refresh failed: {error}</span>
              <Button variant="outline" size="sm" onClick={() => void loadSnapshot()}>
                Retry
              </Button>
            </div>
          ) : null}

          <div className="mb-6 flex items-start gap-3 border border-zinc-200 bg-white px-4 py-3 text-xs text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/40 dark:text-zinc-400">
            <Radio className="mt-0.5 h-4 w-4 shrink-0 text-maroon dark:text-golden" />
            <p>
              These values describe <span className="font-bold">this backend instance</span> only. Behind a load
              balancer, use Grafana for aggregate across replicas. Uptime {latest ? formatUptime(latest.uptimeSeconds) : '—'}.
            </p>
          </div>

          <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
            <MetricCard
              title="HTTP request rate"
              value={latest ? formatRate(history[history.length - 1]?.rates?.requestRatePerSecond) : '—'}
              caption={
                latest
                  ? `Error rate ${formatRate(history[history.length - 1]?.rates?.errorRatePerSecond)} · ${formatPercent(history[history.length - 1]?.rates?.errorPercent)} of requests`
                  : 'Waiting for the next tick'
              }
              icon={Activity}
            >
              <Sparkline
                label="HTTP request rate over the recent window"
                series={[
                  { name: 'Requests', values: series.requestRate, className: 'text-maroon dark:text-golden' },
                  { name: 'Errors', values: series.errorRate, className: 'text-red-600 dark:text-red-400' },
                ]}
              />
              <div className="mt-3 flex flex-wrap gap-4 text-xs font-bold uppercase tracking-wider text-zinc-500">
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 bg-maroon dark:bg-golden" /> Requests
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 bg-red-600 dark:bg-red-400" /> Errors
                </span>
              </div>
            </MetricCard>

            <MetricCard
              title="Latency"
              value={latest ? formatLatency(latest.latencyP95Ms) : '—'}
              caption={
                latest
                  ? `p50 ${formatLatency(latest.latencyP50Ms)} · p95 ${formatLatency(latest.latencyP95Ms)}`
                  : 'Waiting for the next tick'
              }
              icon={Clock}
            >
              <Sparkline
                label="Latency percentiles over the recent window"
                series={[
                  { name: 'p50', values: series.p50, className: 'text-maroon dark:text-golden' },
                  { name: 'p95', values: series.p95, className: 'text-golden-dark' },
                ]}
              />
              <div className="mt-3 flex flex-wrap gap-4 text-xs font-bold uppercase tracking-wider text-zinc-500">
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 bg-maroon dark:bg-golden" /> p50
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 bg-golden-dark" /> p95
                </span>
              </div>
            </MetricCard>

            <MetricCard
              title="Event-loop lag"
              value={latest ? formatLatency(latest.eventLoopLagMs) : '—'}
              caption="Lower is better; sustained lag delays every request."
              icon={Cpu}
            >
              <Sparkline
                label="Event-loop lag over the recent window"
                series={[{ name: 'Lag', values: series.lag, className: 'text-maroon dark:text-golden' }]}
              />
            </MetricCard>

            <MetricCard
              title="CPU"
              value={latest ? formatPercent(history[history.length - 1]?.rates?.cpuPercent) : '—'}
              caption="Derived from the cumulative process CPU counter. Capped at 100%."
              icon={Cpu}
            >
              <Sparkline
                label="CPU usage over the recent window"
                series={[{ name: 'CPU', values: series.cpu, className: 'text-maroon dark:text-golden' }]}
              />
            </MetricCard>

            <MetricCard
              title="Resident memory"
              value={latest ? formatByteSize(latest.memoryRssBytes) : '—'}
              caption="Process RSS for this instance."
              icon={MemoryStick}
            >
              <Sparkline
                label="Resident memory over the recent window"
                series={[{ name: 'RSS', values: series.rss, className: 'text-maroon dark:text-golden' }]}
              />
            </MetricCard>

            <Card className="rounded-none border-zinc-300/80 dark:border-zinc-800">
              <CardHeader className="border-b border-zinc-200 p-5 dark:border-zinc-800">
                <CardTitle className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-zinc-500">
                  <Database className="h-4 w-4 text-maroon dark:text-golden" />
                  Readiness
                </CardTitle>
              </CardHeader>
              <CardContent className="grid grid-cols-1 gap-3 p-4">
                <ReadinessGauge label="Application" ready={latest ? latest.applicationReady : null} />
                <ReadinessGauge label="Database" ready={latest ? latest.databaseReady : null} />
                <ReadinessGauge label="Redis" ready={latest ? latest.redisReady : null} />
              </CardContent>
            </Card>

            <Card className="rounded-none border-zinc-300/80 dark:border-zinc-800">
              <CardHeader className="border-b border-zinc-200 p-5 dark:border-zinc-800">
                <CardTitle className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-zinc-500">
                  <Activity className="h-4 w-4 text-maroon dark:text-golden" />
                  BullMQ queue
                </CardTitle>
              </CardHeader>
              <CardContent className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-2 md:grid-cols-3">
                {[
                  { label: 'Waiting', value: latest?.queue.wait ?? 0 },
                  { label: 'Active', value: latest?.queue.active ?? 0 },
                  { label: 'Failed', value: latest?.queue.failed ?? 0 },
                ].map((item) => (
                  <div key={item.label} className="border border-zinc-200 p-3 dark:border-zinc-800">
                    <p className="text-xs font-bold uppercase tracking-wider text-zinc-400">{item.label}</p>
                    <p className={`mt-1 text-2xl font-heading font-bold ${item.label === 'Failed' && item.value > 0 ? 'text-red-600 dark:text-red-400' : 'text-foreground'}`}>
                      {item.value}
                    </p>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card className="rounded-none border-zinc-300/80 dark:border-zinc-800">
              <CardHeader className="border-b border-zinc-200 p-5 dark:border-zinc-800">
                <CardTitle className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-zinc-500">
                  <Wifi className="h-4 w-4 text-maroon dark:text-golden" />
                  Connections
                </CardTitle>
              </CardHeader>
              <CardContent className="flex items-center justify-between p-5">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-zinc-400">Active sockets</p>
                  <p className="mt-1 text-3xl font-heading font-bold text-foreground">{latest?.activeSockets ?? 0}</p>
                </div>
                <Badge variant="outline" className="uppercase tracking-widest">
                  {connected ? 'Streaming' : 'Reconnecting'}
                </Badge>
              </CardContent>
            </Card>
          </div>

          <div className="mt-8">
            <OpsHealthPanel diagnostics={diagnostics} />
          </div>

          <p className="mt-8 text-xs uppercase tracking-wider text-zinc-400">
            Rolling window: {SERVER_HISTORY_MAX_SAMPLES} samples at a 5 s tick · gaps mark hidden tabs or reconnects.
          </p>
        </div>
      </main>
    </div>
  )
}
