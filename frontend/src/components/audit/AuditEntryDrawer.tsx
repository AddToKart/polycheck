'use client'

import { useState } from 'react'
import Link from 'next/link'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { Check, Copy, ExternalLink, Eye, ShieldAlert, X } from 'lucide-react'
import type { AuditLogEntry, AuditOutcome } from '@polycheck/shared'
import { describeAuditAction } from '@polycheck/shared/utils'
import { Button } from '@/components/ui/button'

const ROLE_LABELS: Record<string, string> = {
  student: 'Student',
  teacher: 'Professor',
  super_admin: 'Administrator',
  system: 'System',
}
const OUTCOME_LABELS: Record<AuditOutcome, string> = {
  succeeded: 'Succeeded',
  failed: 'Refused or failed',
  initiated: 'Unfinished (no result was recorded)',
}

const campusTime = (iso: string) =>
  new Intl.DateTimeFormat('en-US', {
    dateStyle: 'full',
    timeStyle: 'medium',
    timeZone: 'Asia/Manila',
  }).format(new Date(iso))

/** Plain-text version for the clipboard: an investigator can paste it into a ticket or an email. */
export function auditEntryText(entry: AuditLogEntry): string {
  const lines = [
    `PolyCheck audit entry ${entry.id}`,
    `When: ${campusTime(entry.createdAt)} (Philippine time) · ${entry.createdAt} UTC`,
    `Who: ${entry.actorName} (${ROLE_LABELS[entry.actorRole] ?? entry.actorRole}) · account ${entry.actorId}`,
    `IP address: ${entry.ipAddress ?? 'not recorded'}`,
    `What: ${entry.summary ?? describeAuditAction(entry.action)}`,
    `Action: ${entry.action}`,
    ...(entry.context ? [`About: ${entry.context}`] : []),
    ...(entry.detail ? [`Detail: ${entry.detail}`] : []),
    `Target: ${entry.entityType}${entry.entityId ? ` ${entry.entityId}` : ''}`,
    `Result: ${OUTCOME_LABELS[entry.outcome]}`,
    ...(entry.flag ? [`Highlighted: ${entry.severity === 'critical' ? 'Rule broken' : 'Review'} — ${entry.flag}`] : []),
  ]
  return lines.join('\n')
}

/**
 * The full record behind one audit row. A right-side panel on wide screens and a full-height sheet on phones;
 * Radix gives it dialog semantics, Escape to close and focus back on the row that opened it.
 */
export function AuditEntryDrawer({
  entry,
  onOpenChange,
}: {
  entry: AuditLogEntry | null
  onOpenChange: (open: boolean) => void
}) {
  const [copied, setCopied] = useState(false)

  const copy = async () => {
    if (!entry) return
    try {
      await navigator.clipboard.writeText(auditEntryText(entry))
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  const severity = entry?.severity ?? 'normal'
  return (
    <DialogPrimitive.Root open={entry !== null} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/40 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          data-testid="audit-entry-drawer"
          className="fixed inset-y-0 right-0 z-50 flex h-[100dvh] w-full flex-col border-l border-zinc-200 bg-white shadow-2xl outline-none sm:max-w-lg data-[state=open]:animate-in data-[state=open]:slide-in-from-right dark:border-zinc-800 dark:bg-zinc-950 motion-reduce:animate-none"
        >
          {entry ? (
            <>
              <header className="flex items-start justify-between gap-3 border-b-2 border-golden bg-maroon-dark px-5 py-4 text-white">
                <div className="min-w-0">
                  <p className="text-xs font-bold uppercase tracking-widest text-golden">Audit entry</p>
                  <DialogPrimitive.Title className="mt-1 break-words font-heading text-lg font-bold">
                    {entry.summary ?? describeAuditAction(entry.action)}
                  </DialogPrimitive.Title>
                  <DialogPrimitive.Description className="mt-1 text-sm text-white/75">
                    {campusTime(entry.createdAt)}
                  </DialogPrimitive.Description>
                </div>
                <DialogPrimitive.Close
                  aria-label="Close entry details"
                  className="flex h-10 w-10 shrink-0 items-center justify-center text-white/80 hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-golden"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </DialogPrimitive.Close>
              </header>

              <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
                {entry.flag ? (
                  <p
                    className={`mb-4 flex items-start gap-2 px-3 py-2 text-sm font-semibold ${
                      severity === 'critical' ? 'bg-red-700 text-white' : 'bg-golden text-maroon-dark'
                    }`}
                  >
                    {severity === 'critical' ? (
                      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    ) : (
                      <Eye className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    )}
                    <span>
                      {severity === 'critical' ? 'Rule broken' : 'Review'}: {entry.flag}
                    </span>
                  </p>
                ) : null}

                <Section title="When">
                  <Fact label="Philippine time" value={campusTime(entry.createdAt)} />
                  <Fact label="Exact (UTC)" value={entry.createdAt} mono />
                </Section>

                <Section title="Who">
                  <Fact label="Name" value={entry.actorName} />
                  <Fact label="Role" value={ROLE_LABELS[entry.actorRole] ?? entry.actorRole} />
                  <Fact label="Account ID" value={entry.actorId} mono />
                  <Fact label="IP address" value={entry.ipAddress ?? 'Not recorded'} mono={Boolean(entry.ipAddress)} />
                </Section>

                <Section title="What">
                  <Fact label="In plain words" value={entry.summary ?? describeAuditAction(entry.action)} />
                  {entry.context ? <Fact label="About" value={entry.context} /> : null}
                  {entry.detail ? <Fact label="Detail" value={entry.detail} /> : null}
                  <Fact label="Recorded action" value={entry.action} mono />
                </Section>

                <Section title="Target">
                  <Fact label="Kind" value={entry.entityType} />
                  <Fact label="ID" value={entry.entityId ?? '—'} mono={Boolean(entry.entityId)} />
                </Section>

                <Section title="Result">
                  <Fact label="Outcome" value={OUTCOME_LABELS[entry.outcome]} />
                  <Fact label="Highlight" value={entry.flag ? (severity === 'critical' ? 'Rule broken' : 'Review') : 'None'} />
                  <Fact label="Entry ID" value={entry.id} mono />
                </Section>
              </div>

              <footer className="flex flex-wrap gap-2 border-t border-zinc-200 px-5 py-3 dark:border-zinc-800">
                <Button type="button" variant="outline" onClick={() => void copy()} data-testid="audit-copy-details">
                  {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                  {copied ? 'Copied' : 'Copy details'}
                </Button>
                {entry.href ? (
                  <Button asChild>
                    <Link href={entry.href}>
                      <ExternalLink aria-hidden="true" />
                      Open {entry.entityType}
                    </Link>
                  </Button>
                ) : null}
                <span role="status" aria-live="polite" className="sr-only">
                  {copied ? 'Details copied' : ''}
                </span>
              </footer>
            </>
          ) : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-4">
      <h3 className="mb-1.5 text-xs font-bold uppercase tracking-widest text-maroon dark:text-golden">{title}</h3>
      <dl className="border border-zinc-200 dark:border-zinc-800">{children}</dl>
    </section>
  )
}

function Fact({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="grid grid-cols-[8.5rem_minmax(0,1fr)] gap-3 border-b border-zinc-100 px-3 py-2 last:border-b-0 dark:border-zinc-800">
      <dt className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">{label}</dt>
      <dd className={`break-all text-sm text-foreground ${mono ? 'font-mono text-[13px]' : ''}`}>{value}</dd>
    </div>
  )
}
