import { AI_DAILY_LIMIT_DEFAULTS, AI_DAILY_LIMIT_MAX, type AiCapabilities } from '@polycheck/shared'

/** Pure settings-tab configuration and derivations (no React). */

export const SETTINGS_TABS = [
  { id: 'institution', label: 'Institution' },
  { id: 'sessions', label: 'Sessions & attendance' },
  { id: 'accounts', label: 'Accounts & access' },
  { id: 'ai', label: 'AI Assistant' },
  { id: 'system', label: 'System' },
  { id: 'privacy', label: 'Privacy (RA 10173)' },
] as const

export type SettingsTabId = (typeof SETTINGS_TABS)[number]['id']

export const DEFAULT_SETTINGS_TAB: SettingsTabId = 'institution'

export function resolveSettingsTab(value: string | null | undefined): SettingsTabId {
  return SETTINGS_TABS.some((tab) => tab.id === value)
    ? (value as SettingsTabId)
    : DEFAULT_SETTINGS_TAB
}

export interface SettingFieldDefinition {
  key: string
  tab: SettingsTabId
  label: string
  type: 'text' | 'number' | 'datetime-local' | 'textarea'
  defaultValue: string
  min?: number
  max?: number
  optional?: boolean
  placeholder?: string
  caption: string
}

export const SETTING_FIELDS: readonly SettingFieldDefinition[] = [
  {
    key: 'institution_name',
    tab: 'institution',
    label: 'Institution name',
    type: 'text',
    defaultValue: 'Your Institution',
    caption: 'Shown on the login screen, ID cards and the header of generated documents.',
  },
  {
    key: 'institution_short_name',
    tab: 'institution',
    label: 'Short name',
    type: 'text',
    defaultValue: '',
    optional: true,
    placeholder: 'e.g. ABC',
    caption: 'Used in tight spaces and the document seal. Leave empty to derive it from the institution name.',
  },
  {
    key: 'institution_campus',
    tab: 'institution',
    label: 'Campus',
    type: 'text',
    defaultValue: '',
    optional: true,
    placeholder: 'e.g. Main Campus',
    caption: 'Printed under the institution name on documents. Leave empty for a single-site institution.',
  },
  {
    key: 'form_academic_head_name',
    tab: 'institution',
    label: 'Head of Academic Programs (name)',
    type: 'text',
    defaultValue: '',
    optional: true,
    placeholder: 'e.g. Dr. Maria B. Santos',
    caption: 'Printed as the reviewer on monitoring forms. Leave empty for a blank line to write on.',
  },
  {
    key: 'form_campus_director_name',
    tab: 'institution',
    label: 'Campus Director (name)',
    type: 'text',
    defaultValue: '',
    optional: true,
    placeholder: 'e.g. Dr. Pedro C. Reyes',
    caption: 'Printed as the approver on the monthly monitoring form. Leave empty for a blank line to write on.',
  },
  {
    key: 'current_term',
    tab: 'institution',
    label: 'Current term',
    type: 'text',
    defaultValue: '',
    optional: true,
    placeholder: 'e.g. 1st Semester AY 2026-2027',
    caption:
      'Lists and reports start on this term. Leave empty to use the newest term that has classes.',
  },
  {
    key: 'default_geofence_radius_meters',
    tab: 'sessions',
    label: 'Default geofence radius (meters)',
    type: 'number',
    defaultValue: '40',
    min: 10,
    max: 500,
    caption: 'Session prefill — professors can still adjust the radius before activating.',
  },
  {
    key: 'default_qr_validity_minutes',
    tab: 'sessions',
    label: 'Face to face: grace period, minutes counted present (student handbook)',
    type: 'number',
    defaultValue: '15',
    min: 1,
    max: 15,
    caption:
      'Counted from the moment the professor actually starts the QR, not the scheduled time. Students who scan within this time are present.',
  },
  {
    key: 'default_grace_period_minutes',
    tab: 'sessions',
    label: 'Face to face: considered absent after (minutes late after the grace period)',
    type: 'number',
    defaultValue: '15',
    min: 0,
    max: 60,
    caption:
      'After the present time, scans count as late for this long; then check-in closes and the rest are absent. 0 closes check-in right away.',
  },
  {
    key: 'default_online_checkpoint_minutes',
    tab: 'sessions',
    label: 'Online class: minutes each QR stays open',
    type: 'number',
    defaultValue: '10',
    min: 1,
    max: 60,
    caption: 'Online classes have a start-of-class and an end-of-class QR. Each stays open this long from when it is started.',
  },
  {
    key: 'default_online_start_grace_minutes',
    tab: 'sessions',
    label: 'Online class: considered absent after (minutes late after the start QR timer)',
    type: 'number',
    defaultValue: '0',
    min: 0,
    max: 30,
    caption: 'Scans of the start-of-class QR after its timer count as late for this long. 0 means no late window.',
  },
  {
    key: 'enrollment_code_expiry_days',
    tab: 'sessions',
    label: 'Enrollment code expiry (days)',
    type: 'number',
    defaultValue: '14',
    min: 1,
    max: 90,
    caption: 'Section enrollment — codes stop accepting students after this many days.',
  },
  {
    key: 'attendance_min_rate_percent',
    tab: 'sessions',
    label: 'Minimum attendance rate (%)',
    type: 'number',
    defaultValue: '75',
    min: 0,
    max: 100,
    caption: 'Standing threshold — students below this rate are flagged on their dashboard.',
  },
  {
    key: 'offline_sync_accept_hours',
    tab: 'sessions',
    label: 'Hours after class an offline check-in still counts',
    type: 'number',
    defaultValue: '24',
    min: 0,
    max: 168,
    caption:
      'A student who scanned in class with no internet is counted automatically if the check-in reaches the server within this many hours after the class ended. Later ones go to the professor for review. 0 sends every late one to the professor.',
  },
  {
    key: 'attendance_edit_window_hours',
    tab: 'sessions',
    label: 'Hours after class a professor may still correct marks',
    type: 'number',
    defaultValue: '24',
    min: 0,
    max: 168,
    caption:
      'After a class ends, the professor can still change marks by hand for this many hours. After that the attendance is recorded: a mark changes only when a student files a dispute or asks for an excuse, or when the professor imports a sheet for students who never checked in. 0 records it as soon as the class ends.',
  },
  {
    key: 'request_window_days',
    tab: 'sessions',
    label: 'Days after class a student may dispute or ask for an excuse',
    type: 'number',
    defaultValue: '14',
    min: 0,
    max: 365,
    caption:
      'After this many days a class can no longer be disputed or excused by the student, so old classes are not reopened after their marks are recorded. 0 means no limit.',
  },
  {
    key: 'temporary_password_length',
    tab: 'accounts',
    label: 'Temporary password length (characters)',
    type: 'number',
    defaultValue: '8',
    min: 6,
    max: 16,
    caption:
      'Length of the passwords PolyCheck makes when an account is created or a password is reset. They use letters and digits only, without look-alike characters, so they are easy to read out and type.',
  },
  {
    key: 'temporary_password_valid_hours',
    tab: 'accounts',
    label: 'Hours a temporary password works',
    type: 'number',
    defaultValue: '24',
    min: 0,
    max: 720,
    caption:
      'After this many hours an unused temporary password stops working and must be reset again. The person is asked to choose their own password at first sign-in. 0 means it never expires. Administrators’ own temporary passwords never expire.',
  },
  {
    key: 'device_cooldown_hours',
    tab: 'accounts',
    label: 'Device change cooldown (hours)',
    type: 'number',
    defaultValue: '2',
    min: 1,
    max: 24,
    caption:
      'After a student unregisters their mobile device, mobile logins stay locked for this many hours. Instructors can release a student sooner.',
  },
  {
    key: 'activation_link_ttl_hours',
    tab: 'accounts',
    label: 'Activation link lifetime (hours)',
    type: 'number',
    defaultValue: '168',
    min: 24,
    max: 336,
    caption:
      'How long an emailed activation link stays valid (default 7 days). Students on mobile data may open the email late; an expired link can be re-requested from the activation page.',
  },
  {
    key: 'ai_base_url',
    tab: 'ai',
    label: 'AI endpoint base URL (optional)',
    type: 'text',
    defaultValue: '',
    optional: true,
    placeholder: 'https://api.commandcode.ai/provider/v1',
    caption:
      'OpenAI-compatible base URL, without /chat/completions. Command Code: https://api.commandcode.ai/provider/v1. OpenCode Go: https://opencode.ai/inference/go/openai/v1.',
  },
  {
    key: 'ai_model',
    tab: 'ai',
    label: 'AI model name (optional)',
    type: 'text',
    defaultValue: '',
    optional: true,
    placeholder: 'deepseek/deepseek-v4-flash',
    caption:
      'Model ID exactly as your provider lists it. Command Code’s Claude models use a different format and do not work here.',
  },
  {
    key: 'ai_vision_model',
    tab: 'ai',
    label: 'Sheet reading model',
    type: 'text',
    defaultValue: '',
    optional: true,
    placeholder: 'A model that can read images',
    caption: 'Must accept pictures. Test its accuracy on made-up sheets before professors rely on it.',
  },
  {
    key: 'ai_vision_base_url',
    tab: 'ai',
    label: 'Sheet reading base URL (optional)',
    type: 'text',
    defaultValue: '',
    optional: true,
    placeholder: 'Leave empty to use the assistant’s provider',
    caption: 'Only when pictures go to a different OpenAI-compatible provider. It then needs its own key below.',
  },
  {
    key: 'ai_daily_limit_student',
    tab: 'ai',
    label: 'Per student',
    type: 'number',
    defaultValue: String(AI_DAILY_LIMIT_DEFAULTS.student),
    min: 0,
    max: AI_DAILY_LIMIT_MAX,
    caption: '0 turns the assistant off for students.',
  },
  {
    key: 'ai_daily_limit_teacher',
    tab: 'ai',
    label: 'Per professor',
    type: 'number',
    defaultValue: String(AI_DAILY_LIMIT_DEFAULTS.teacher),
    min: 0,
    max: AI_DAILY_LIMIT_MAX,
    caption: '0 turns the assistant off for professors.',
  },
  {
    key: 'ai_daily_limit_super_admin',
    tab: 'ai',
    label: 'Per super admin',
    type: 'number',
    defaultValue: String(AI_DAILY_LIMIT_DEFAULTS.super_admin),
    min: 0,
    max: AI_DAILY_LIMIT_MAX,
    caption: '0 turns the assistant off for super admins. These settings stay available.',
  },
  {
    key: 'maintenance_message',
    tab: 'system',
    label: 'Maintenance announcement (optional)',
    type: 'textarea',
    defaultValue: '',
    optional: true,
    placeholder: 'PolyCheck is undergoing scheduled server maintenance…',
    caption:
      'Shown on the branded maintenance screen. Leave blank to use the built-in copy about offline attendance preservation.',
  },
  {
    key: 'maintenance_starts_at',
    tab: 'system',
    label: 'Scheduled start (optional)',
    type: 'datetime-local',
    defaultValue: '',
    optional: true,
    caption:
      'Leave maintenance off and set a time: PolyCheck switches it on by itself then (within half a minute) and clears this field.',
  },
  {
    key: 'maintenance_until',
    tab: 'system',
    label: 'End time (optional)',
    type: 'datetime-local',
    defaultValue: '',
    optional: true,
    caption:
      'Shown to students as the expected return. With “End automatically” on, maintenance switches itself off at this time.',
  },
  {
    key: 'geolocation_retention_days',
    tab: 'system',
    label: 'Geolocation retention (days)',
    type: 'number',
    defaultValue: '30',
    min: 7,
    max: 90,
    caption:
      'RA 10173 ephemeral-telemetry window — the nightly shredder strips stored coordinates older than this. Dispute outcomes and distances are kept.',
  },
]

export interface SettingSwitchDefinition {
  key: string
  tab: SettingsTabId
  label: string
  caption: string
  defaultValue: 'true' | 'false'
}

export const SETTING_SWITCHES: readonly SettingSwitchDefinition[] = [
  {
    key: 'admin_managed_schedules',
    tab: 'institution',
    label: 'The office manages class schedules',
    caption:
      'On: schedules are uploaded on the Class Schedules page, and professors cannot add subjects or create, edit or delete sections. Upload and check the schedules before turning this on.',
    defaultValue: 'false',
  },
  {
    key: 'allow_teacher_student_provisioning',
    tab: 'accounts',
    label: 'Allow professor student provisioning',
    caption:
      'Let professors auto-provision inactive student accounts when importing an enrollment list for a student without an account.',
    defaultValue: 'false',
  },
  {
    key: 'activation_email_enabled',
    tab: 'accounts',
    label: 'Email activation links for imported students',
    caption:
      'Lets administrators choose "Email an activation link" when importing students. Requires the mail provider to be configured on the server; turn it off to go back to temporary passwords only.',
    defaultValue: 'false',
  },
  {
    key: 'qr_timing_locked',
    tab: 'sessions',
    label: 'Professors must use the school QR timing',
    caption:
      'When on, every QR uses the handbook times above and professors cannot pick other minutes. When off, the times above are only the starting choice.',
    defaultValue: 'false',
  },
  {
    key: 'allow_code_entry',
    tab: 'sessions',
    label: 'Let professors allow typing or uploading the QR code',
    caption:
      'When on, a professor can allow students to type the class code or upload a QR photo for a class (off by default for each class). When off, students must scan the live QR, in every class.',
    defaultValue: 'true',
  },
  {
    key: 'allow_teacher_password_reset',
    tab: 'accounts',
    label: 'Allow professor password resets',
    caption:
      'Let professors issue temporary passwords to students enrolled in their own sections. Per-professor overrides can restrict this further.',
    defaultValue: 'true',
  },
  {
    key: 'allow_teacher_emergency_device_unbind',
    tab: 'accounts',
    label: 'Allow emergency device release',
    caption:
      'Let professors clear a student device binding and cooldown from the roster when a phone is lost, damaged, or borrowed.',
    defaultValue: 'true',
  },
  {
    key: 'mfa_required_professors',
    tab: 'accounts',
    label: 'Require two-step sign-in for professors',
    caption:
      'When on, every professor must connect an authenticator app before using PolyCheck (they are asked at their next page load). Administrators always must. Takes effect within a minute.',
    defaultValue: 'false',
  },
  {
    key: 'ai_assistant_enabled',
    tab: 'ai',
    label: 'AI assistant enabled',
    caption:
      'Master switch — turns the assistant off for the entire system. With it on, super admins always retain access.',
    defaultValue: 'true',
  },
  {
    key: 'ai_assistant_teacher_enabled',
    tab: 'ai',
    label: 'Available to professors',
    caption: 'Hides the assistant entry point for professors and administrators with a limited scope.',
    defaultValue: 'true',
  },
  {
    key: 'ai_assistant_student_enabled',
    tab: 'ai',
    label: 'Available to students',
    caption: 'Hides the assistant entry point for students on web and mobile.',
    defaultValue: 'true',
  },
  {
    key: 'ai_sheet_reading_enabled',
    tab: 'ai',
    label: 'AI reading of scanned and photographed sheets',
    caption:
      'Lets professors send a page of their attendance sheet to an AI provider while importing. Pages can show student names and numbers, so get your data protection officer’s approval first. The AI master switch must also be on.',
    defaultValue: 'false',
  },
  {
    key: 'maintenance_mode_enabled',
    tab: 'system',
    label: 'Maintenance mode',
    caption:
      'Closes PolyCheck for students and non-designated professors. Super admins and IT coordinators stay signed in; health probes remain open.',
    defaultValue: 'false',
  },
  {
    key: 'maintenance_auto_end',
    tab: 'system',
    label: 'End automatically at the end time',
    caption:
      'On: maintenance switches itself off at the end time, so a forgotten switch never leaves the campus closed. Off: someone must switch it off; IT coordinators and super admins are alerted if it stays on past the end time.',
    defaultValue: 'true',
  },
]

export const TAB_SETTING_KEYS: Record<SettingsTabId, readonly string[]> = {
  institution: [
    ...SETTING_FIELDS.filter((field) => field.tab === 'institution').map((field) => field.key),
    ...SETTING_SWITCHES.filter((item) => item.tab === 'institution').map((item) => item.key),
  ],
  sessions: SETTING_FIELDS.filter((field) => field.tab === 'sessions').map((field) => field.key),
  accounts: [
    ...SETTING_SWITCHES.filter((item) => item.tab === 'accounts').map((item) => item.key),
    ...SETTING_FIELDS.filter((field) => field.tab === 'accounts').map((field) => field.key),
  ],
  ai: [
    ...SETTING_SWITCHES.filter((item) => item.tab === 'ai').map((item) => item.key),
    ...SETTING_FIELDS.filter((field) => field.tab === 'ai').map((field) => field.key),
  ],
  system: [
    ...SETTING_SWITCHES.filter((item) => item.tab === 'system').map((item) => item.key),
    ...SETTING_FIELDS.filter((field) => field.tab === 'system').map((field) => field.key),
  ],
  // F6: the privacy tab is a read-only transparency dashboard — no saveable keys,
  // so the Save row is hidden while `isTabDirty`/`isTabSaveable` stay safe (empty `.some`/`.every`).
  privacy: [],
}

export const SETTING_DEFAULTS: Record<string, string> = Object.fromEntries([
  ...SETTING_FIELDS.map((field) => [field.key, field.defaultValue] as const),
  ...SETTING_SWITCHES.map((item) => [item.key, item.defaultValue] as const),
])

/** Merge API rows over defaults so missing rows keep their documented fallback. */
export function mergeSettingValues(
  settings: readonly { key: string; value: string }[],
): Record<string, string> {
  return {
    ...SETTING_DEFAULTS,
    ...Object.fromEntries(settings.map((setting) => [setting.key, setting.value])),
  }
}

export function isTabDirty(
  tab: SettingsTabId,
  values: Record<string, string>,
  saved: Record<string, string>,
): boolean {
  return TAB_SETTING_KEYS[tab].some((key) => (values[key] ?? '') !== (saved[key] ?? ''))
}

export function isTabSaveable(tab: SettingsTabId, values: Record<string, string>): boolean {
  return SETTING_FIELDS.filter((field) => field.tab === tab && !field.optional).every(
    (field) => (values[field.key] ?? '').trim().length > 0,
  )
}

export const AI_AVAILABILITY_KEYS = [
  'ai_assistant_enabled',
  'ai_assistant_teacher_enabled',
  'ai_assistant_student_enabled',
] as const

const AI_MISSING_LABELS: Record<string, string> = {
  base_url: 'endpoint base URL',
  model: 'model name',
  api_key: 'API key',
}

export type AssistantStatusTone = 'ready' | 'warning' | 'neutral'

export interface AssistantStatus {
  tone: AssistantStatusTone
  message: string
}

export interface AssistantStatusInput {
  values: Record<string, string>
  saved: Record<string, string>
  capabilities: AiCapabilities | null
  capabilitiesLoading?: boolean
}

/**
 * Narrates the live assistant state for the AI tab. Persisted availability
 * wins over provider capabilities (which reflect the super admin's own role).
 */
export function describeAssistantStatus({
  values,
  saved,
  capabilities,
  capabilitiesLoading = false,
}: AssistantStatusInput): AssistantStatus {
  const availabilityDirty = AI_AVAILABILITY_KEYS.some(
    (key) => (values[key] ?? '') !== (saved[key] ?? ''),
  )
  if (availabilityDirty) {
    return { tone: 'warning', message: 'Unsaved availability changes — save to apply.' }
  }

  if (saved.ai_assistant_enabled === 'false') {
    return { tone: 'warning', message: 'Disabled for everyone.' }
  }

  const teachersEnabled = saved.ai_assistant_teacher_enabled !== 'false'
  const studentsEnabled = saved.ai_assistant_student_enabled !== 'false'
  if (!teachersEnabled && !studentsEnabled) {
    return { tone: 'warning', message: 'Disabled for professors and students.' }
  }
  if (!teachersEnabled) return { tone: 'warning', message: 'Disabled for professors.' }
  if (!studentsEnabled) return { tone: 'warning', message: 'Disabled for students.' }

  if (capabilitiesLoading && !capabilities) {
    return { tone: 'neutral', message: 'Checking assistant status…' }
  }
  if (!capabilities) {
    return { tone: 'warning', message: 'Unable to read the assistant configuration.' }
  }
  if (capabilities.enabled) {
    return {
      tone: 'ready',
      message: `Assistant ready${capabilities.model ? ` (${capabilities.model})` : ''}.`,
    }
  }
  if (capabilities.policyBlocked) {
    return { tone: 'warning', message: 'The assistant is disabled by policy.' }
  }

  const missing = capabilities.missing ?? []
  if (missing.length > 0) {
    return {
      tone: 'warning',
      message: `Not configured — missing ${missing
        .map((item) => AI_MISSING_LABELS[item] ?? item)
        .join(', ')}.`,
    }
  }
  return { tone: 'warning', message: 'Not configured yet — add an endpoint, model, and API key.' }
}
