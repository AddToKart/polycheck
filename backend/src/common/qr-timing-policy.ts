import { BadRequestException } from '@nestjs/common'

/**
 * The school's QR timing, set by the super admin in Institution Settings to match the student handbook. Times are
 * counted from the moment the professor actually starts the QR, not from the scheduled class time.
 *
 * - Face to face: present for `validityMinutes`, then late for `graceMinutes`, then the class closes.
 * - Online: each of the two QR codes stays open `onlineMinutes`; the first allows `onlineGraceMinutes` late.
 *
 * With `locked` on, professors cannot pick other values: the clients offer only the school's values and the server
 * refuses a QR made with anything else.
 */
export interface QrTimingPolicy {
  locked: boolean
  validityMinutes: number
  graceMinutes: number
  onlineMinutes: number
  onlineGraceMinutes: number
}

export const QR_TIMING_DEFAULTS: QrTimingPolicy = {
  locked: false,
  validityMinutes: 15,
  graceMinutes: 15,
  onlineMinutes: 10,
  onlineGraceMinutes: 0,
}

interface SettingRows {
  institutionSetting: {
    findMany(args: {
      where: { key: { in: string[] } }
      select: { key: true; value: true }
    }): Promise<Array<{ key: string; value: string }>>
  }
}

const KEYS = {
  locked: 'qr_timing_locked',
  validityMinutes: 'default_qr_validity_minutes',
  graceMinutes: 'default_grace_period_minutes',
  onlineMinutes: 'default_online_checkpoint_minutes',
  onlineGraceMinutes: 'default_online_start_grace_minutes',
} as const

const RANGES = {
  validityMinutes: [1, 15],
  graceMinutes: [0, 60],
  onlineMinutes: [1, 60],
  onlineGraceMinutes: [0, 30],
} as const

export function qrTimingFromRows(rows: Array<{ key: string; value: string }>): QrTimingPolicy {
  const values = new Map(rows.map((row) => [row.key, row.value.trim()]))
  const number = (field: keyof typeof RANGES) => {
    const raw = values.get(KEYS[field]) ?? ''
    if (!/^\d+$/.test(raw)) return QR_TIMING_DEFAULTS[field]
    const [min, max] = RANGES[field]
    return Math.min(max, Math.max(min, Number.parseInt(raw, 10)))
  }
  return {
    locked: values.get(KEYS.locked) === 'true',
    validityMinutes: number('validityMinutes'),
    graceMinutes: number('graceMinutes'),
    onlineMinutes: number('onlineMinutes'),
    onlineGraceMinutes: number('onlineGraceMinutes'),
  }
}

export async function readQrTimingPolicy(db: SettingRows): Promise<QrTimingPolicy> {
  try {
    const rows = await db.institutionSetting.findMany({
      where: { key: { in: Object.values(KEYS) } },
      select: { key: true, value: true },
    })
    return qrTimingFromRows(rows)
  } catch {
    return QR_TIMING_DEFAULTS
  }
}

const lockedMessage = (what: string) => ({
  code: 'qr_timing_locked',
  message: `Your school sets the QR timing (${what}). Update the app or refresh the page, then start the QR again.`,
})

const minutes = (value: number) => (value === 0 ? 'no late window' : `${value} min`)

/** Face to face: refuses a QR whose timing differs from the school's while timing is locked. */
export function assertInPersonTimingAllowed(policy: QrTimingPolicy, validityMinutes: number, graceMinutes: number) {
  if (!policy.locked) return
  if (validityMinutes !== policy.validityMinutes || graceMinutes !== policy.graceMinutes) {
    throw new BadRequestException(
      lockedMessage(`present ${policy.validityMinutes} min, then late ${minutes(policy.graceMinutes)}`),
    )
  }
}

/** Online: refuses a QR whose timer or late window differs from the school's while timing is locked. */
export function assertOnlineTimingAllowed(
  policy: QrTimingPolicy,
  checkpoint: 'start' | 'end',
  validitySeconds: number,
  graceMinutes: number,
) {
  if (!policy.locked) return
  const wrongTimer = validitySeconds !== policy.onlineMinutes * 60
  const wrongGrace = checkpoint === 'start' && graceMinutes !== policy.onlineGraceMinutes
  if (wrongTimer || wrongGrace) {
    throw new BadRequestException(
      lockedMessage(`QR timer ${policy.onlineMinutes} min, late window ${minutes(policy.onlineGraceMinutes)}`),
    )
  }
}
