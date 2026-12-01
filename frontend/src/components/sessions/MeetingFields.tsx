'use client'

import { MONITORING_FORM_LIMITS, isWebLink, platformFromLink } from '@polycheck/shared'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

export interface MeetingValue {
  meetingLink: string
  onlinePlatform: string
}

export const EMPTY_MEETING: MeetingValue = { meetingLink: '', onlinePlatform: '' }

const PLATFORM_SUGGESTIONS = ['Microsoft Teams', 'Google Meet', 'Zoom', 'Webex', 'Google Classroom', 'Messenger']

/** Why the link cannot be saved, or `null`. An empty link is fine: it can be added later. */
export function meetingLinkIssue(link: string): string | null {
  const value = link.trim()
  return !value || isWebLink(value) ? null : 'Paste the whole meeting link, starting with https://'
}

/**
 * A new link names its platform. A platform the professor typed themselves is kept: only an empty one, or
 * the name filled in for the previous link, is replaced.
 */
export function withMeetingLink(previous: MeetingValue, meetingLink: string): MeetingValue {
  const suggestedBefore = platformFromLink(previous.meetingLink) ?? ''
  const typed = previous.onlinePlatform.trim()
  const replace = !typed || typed === suggestedBefore
  return { meetingLink, onlinePlatform: replace ? (platformFromLink(meetingLink) ?? '') : previous.onlinePlatform }
}

interface MeetingFieldsProps {
  idPrefix: string
  value: MeetingValue
  onChange: (value: MeetingValue) => void
  hint?: string
  /** Link and platform side by side, for a row in a list. */
  inline?: boolean
}

export function MeetingFields({ idPrefix, value, onChange, hint, inline = false }: MeetingFieldsProps) {
  const issue = meetingLinkIssue(value.meetingLink)
  return (
    <div className={inline ? 'grid items-start gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]' : 'space-y-3'}>
      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-link`}>Meeting link</Label>
        <Input
          id={`${idPrefix}-link`}
          type="url"
          inputMode="url"
          autoComplete="off"
          placeholder="https://…"
          maxLength={MONITORING_FORM_LIMITS.meetingLink}
          value={value.meetingLink}
          onChange={(event) => onChange(withMeetingLink(value, event.target.value))}
          aria-invalid={Boolean(issue)}
          aria-describedby={issue ? `${idPrefix}-link-error` : hint ? `${idPrefix}-link-hint` : undefined}
        />
        {issue ? (
          <p id={`${idPrefix}-link-error`} className="text-xs font-medium text-red-600 dark:text-red-400">
            {issue}
          </p>
        ) : hint ? (
          <p id={`${idPrefix}-link-hint`} className="text-xs text-zinc-500 dark:text-zinc-400">
            {hint}
          </p>
        ) : null}
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-platform`}>Platform</Label>
        <Input
          id={`${idPrefix}-platform`}
          list={`${idPrefix}-platforms`}
          placeholder="Filled in from the link"
          maxLength={MONITORING_FORM_LIMITS.platform}
          value={value.onlinePlatform}
          onChange={(event) => onChange({ ...value, onlinePlatform: event.target.value })}
        />
        <datalist id={`${idPrefix}-platforms`}>
          {PLATFORM_SUGGESTIONS.map((platform) => (
            <option key={platform} value={platform} />
          ))}
        </datalist>
      </div>
    </div>
  )
}
