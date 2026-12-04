'use client'

import type { ReactNode } from 'react'
import { CheckCircle2, Cog, HardDrive, LifeBuoy, Mail, TriangleAlert } from 'lucide-react'
import { formatDateTime, type ItDiagnostics, type ItQueueDiagnostics } from '@polycheck/shared'
import { Panel } from '@/components/layout/Panel'
import { RateMeter } from '@/components/visual/visual'
import { OpsHealthPanel, type useItDiagnostics } from './OpsHealthPanel'
import { cn } from '@/lib/utils'

/** Plain list of what needs attention, so the tab opens with an answer before the detail. */
export function diagnosticsProblems(data: ItDiagnostics): string[] {
  const problems: string[] = []
  for (const alert of data.alerts.filter((item) => item.state === 'down')) problems.push(alert.message)
  for (const queue of data.queues) {
    if (!queue.available) problems.push(`${queue.label}: the job queue is not reachable.`)
    else if (queue.counts.failed > 0) problems.push(`${queue.label}: ${queue.counts.failed} job${queue.counts.failed === 1 ? '' : 's'} failed.`)
  }
  if (!data.mail.configured) problems.push('Email is off: invitations and password-reset links cannot be sent.')
  else if (data.mail.sentToday >= data.mail.dailyCap) problems.push('Today’s email limit is used up; the rest wait for tomorrow.')
  if (!data.storage.writable) problems.push('File storage refused a test write: class photos and uploads will fail.')
  return problems
}

export function ItDiagnosticsView({ diagnostics }: { diagnostics: ReturnType<typeof useItDiagnostics> }) {
  const data = diagnostics.data
  const problems = data ? diagnosticsProblems(data) : []
  return (
    <div className="space-y-5">
      {data ? (
        problems.length === 0 ? (
          <p role="status" className="flex items-center gap-2 border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
            <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
            Everything checked is working. Checked {formatDateTime(data.generatedAt)}; this tab refreshes every 30 seconds.
          </p>
        ) : (
          <div role="alert" className="border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
            <p className="flex items-center gap-2 font-semibold">
              <TriangleAlert className="h-5 w-5 shrink-0" aria-hidden="true" />
              {problems.length} thing{problems.length === 1 ? ' needs' : 's need'} attention
            </p>
            <ul className="mt-1.5 list-disc space-y-0.5 pl-9">
              {problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          </div>
        )
      ) : null}

      <OpsHealthPanel diagnostics={diagnostics} />

      <Panel
        title="Background jobs"
        description="Work the server does on its own: sending emails, importing accounts, and similar. Failed jobs show their error, never their data."
        icon={<Cog />}
      >
        {data ? (
          <div className="grid gap-3 lg:grid-cols-3">
            {data.queues.map((queue) => (
              <QueueCard key={queue.name} queue={queue} />
            ))}
          </div>
        ) : (
          <p className="text-sm text-zinc-500">Reading the job queues…</p>
        )}
      </Panel>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Email" description="Invitations, password-reset links and sign-in codes." icon={<Mail />}>
          {data ? (
            <>
              <div className="mb-3">
                <div className="mb-1 flex items-baseline justify-between text-sm">
                  <span className="font-semibold">Sent today</span>
                  <span className="tabular-nums">
                    {data.mail.sentToday} of {data.mail.dailyCap}
                  </span>
                </div>
                <RateMeter rate={data.mail.dailyCap ? (data.mail.sentToday / data.mail.dailyCap) * 100 : 0} />
              </div>
              <FactGrid
                facts={[
                  {
                    label: 'Sending',
                    value: data.mail.configured ? `On (${data.mail.driver})` : 'Off: no provider set up',
                    tone: data.mail.configured ? 'good' : 'warn',
                  },
                  { label: 'Waiting / sending now', value: `${data.mail.queued} / ${data.mail.sending}` },
                  { label: 'Failed, last 7 days', value: String(data.mail.failedLast7Days), tone: data.mail.failedLast7Days > 0 ? 'bad' : undefined },
                  { label: 'Last sent', value: data.mail.lastSentAt ? formatDateTime(data.mail.lastSentAt) : 'Never' },
                  { label: 'Delivery receipts', value: data.mail.webhookConfigured ? 'On: bounces are recorded' : 'Off' },
                ]}
              />
              {data.mail.recentFailures.length > 0 ? (
                <FailureList
                  items={data.mail.recentFailures.map((failure, index) => ({
                    key: `${failure.at}-${index}`,
                    title: failure.kind.replace(/_/g, ' '),
                    detail: failure.errorCode ?? 'unknown error',
                    at: failure.at,
                  }))}
                />
              ) : null}
            </>
          ) : null}
        </Panel>
        <Panel title="File storage" description="Where class photos, proofs and report screenshots are kept." icon={<HardDrive />}>
          {data ? (
            <FactGrid
              facts={[
                { label: 'Where', value: data.storage.driver === 's3' ? 'S3 bucket' : 'Server disk' },
                {
                  label: 'Test write',
                  value: data.storage.writable ? `Worked in ${data.storage.latencyMs ?? 0} ms` : 'Failed',
                  tone: data.storage.writable ? 'good' : 'bad',
                },
                ...(data.storage.error ? [{ label: 'Error', value: data.storage.error, tone: 'bad' as const }] : []),
                { label: 'Checked', value: formatDateTime(data.storage.checkedAt) },
              ]}
            />
          ) : null}
        </Panel>
      </div>
      <p className="flex items-center gap-2 text-xs text-zinc-500">
        <LifeBuoy className="h-4 w-4" aria-hidden="true" />
        Job data and email contents are never shown here, only counts and error reasons.
      </p>
    </div>
  )
}

function QueueCard({ queue }: { queue: ItQueueDiagnostics }) {
  const counts: Array<[string, number, string?]> = [
    ['Waiting', queue.counts.waiting],
    ['Running', queue.counts.active],
    ['Delayed', queue.counts.delayed],
    ['Failed', queue.counts.failed, queue.counts.failed > 0 ? 'text-red-700 dark:text-red-300' : undefined],
  ]
  return (
    <div
      data-testid="it-queue"
      className={cn(
        'border border-t-[3px] p-3',
        !queue.available
          ? 'border-zinc-200 border-t-amber-500 dark:border-zinc-800'
          : queue.counts.failed > 0
            ? 'border-zinc-200 border-t-red-600 dark:border-zinc-800'
            : 'border-zinc-200 border-t-emerald-500 dark:border-zinc-800',
      )}
    >
      <p className="font-semibold text-foreground">{queue.label}</p>
      <p className="font-mono text-xs text-zinc-500">{queue.name}</p>
      {queue.available ? (
        <>
          <dl className="mt-2 grid grid-cols-4 gap-1 text-center">
            {counts.map(([label, value, tone]) => (
              <div key={label} className="bg-zinc-50 py-1.5 dark:bg-zinc-800/60">
                <dt className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">{label}</dt>
                <dd className={cn('font-heading text-lg font-bold tabular-nums', tone)}>{value}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-1.5 text-xs text-zinc-500">{queue.counts.completed} finished and kept for review.</p>
          {queue.recentFailures.length > 0 ? (
            <FailureList
              items={queue.recentFailures.map((failure) => ({
                key: failure.id,
                title: `${failure.jobName} · ${failure.attempts} ${failure.attempts === 1 ? 'try' : 'tries'}`,
                detail: failure.reason,
                at: failure.failedAt ?? null,
              }))}
            />
          ) : null}
        </>
      ) : (
        <p className="mt-2 text-sm text-amber-700 dark:text-amber-400">Not reachable: Redis is not set up or not answering.</p>
      )}
    </div>
  )
}

function FactGrid({ facts }: { facts: Array<{ label: string; value: string; tone?: 'good' | 'warn' | 'bad' }> }) {
  const tones = {
    good: 'font-semibold text-emerald-700 dark:text-emerald-400',
    warn: 'font-semibold text-amber-700 dark:text-amber-400',
    bad: 'font-semibold text-red-700 dark:text-red-300',
  }
  return (
    <dl className="divide-y divide-zinc-100 border border-zinc-200 text-sm dark:divide-zinc-800 dark:border-zinc-800">
      {facts.map((fact) => (
        <div key={fact.label} className="grid grid-cols-[10rem_minmax(0,1fr)] gap-3 px-3 py-2 max-sm:grid-cols-1 max-sm:gap-0.5">
          <dt className="text-zinc-500">{fact.label}</dt>
          <dd className={cn('break-words tabular-nums', fact.tone ? tones[fact.tone] : undefined)}>{fact.value}</dd>
        </div>
      ))}
    </dl>
  )
}

function FailureList({ items }: { items: Array<{ key: string; title: string; detail: string; at: string | null }> }): ReactNode {
  return (
    <ul className="mt-3 space-y-1.5 text-xs">
      {items.map((item) => (
        <li key={item.key} className="border-l-2 border-red-400 pl-2">
          <span className="font-semibold">{item.title}</span>
          {item.at ? <span className="text-zinc-500"> · {formatDateTime(item.at)}</span> : null}
          <span className="block break-words text-zinc-600 dark:text-zinc-400">{item.detail}</span>
        </li>
      ))}
    </ul>
  )
}
