import { z } from 'zod';
import { MONITORING_FORM_LIMITS } from '../types/monitoring-form';

/** Trimmed text that may be cleared: an empty value is stored as nothing. */
const optionalText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} must be ${max} characters or fewer`)
    .nullable()
    .transform((value) => value || null)
    .optional();

/** A link that is safe to put in a document: a full web address, never a script or file path. */
export function isWebLink(value: string): boolean {
  if (/\s/.test(value)) return false;
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.hostname.includes('.');
  } catch {
    return false;
  }
}

const meetingLink = z
  .string()
  .trim()
  .max(
    MONITORING_FORM_LIMITS.meetingLink,
    `The meeting link must be ${MONITORING_FORM_LIMITS.meetingLink} characters or fewer`,
  )
  .refine((value) => value === '' || isWebLink(value), 'Paste the whole link, starting with https://')
  .nullable()
  .transform((value) => value || null)
  .optional();

export const ClassDetailsSchema = z.strictObject({
  onlinePlatform: optionalText(MONITORING_FORM_LIMITS.platform, 'The platform'),
  meetingLink,
  activities: optionalText(MONITORING_FORM_LIMITS.activities, 'Activities'),
  teachingStrategy: optionalText(MONITORING_FORM_LIMITS.teachingStrategy, 'The teaching strategy'),
  heldOnline: z.boolean().optional(),
});

export const MonitoringFormSettingsSchema = z.strictObject({
  printedName: optionalText(MONITORING_FORM_LIMITS.facultyName, 'Your printed name'),
  onlinePlatform: optionalText(MONITORING_FORM_LIMITS.platform, 'The platform'),
  meetingLink,
});

export const MONITORING_MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
