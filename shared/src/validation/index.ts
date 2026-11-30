import { z } from 'zod'

// Keep browser validation compatible with the production CSP. Zod's optional
// JIT path probes `Function(...)`, which Firefox reports as a CSP violation even
// though Zod catches the failure and falls back to its interpreter.
z.config({ jitless: true })

export const DayOfWeekEnum = z.enum(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])

const TimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Must be a real HH:mm time')
const IsoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD format')
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`)
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
  }, 'Must be a real calendar date')

export const ScheduleDaySchema = z.object({
  day: DayOfWeekEnum,
  startTime: TimeSchema,
  endTime: TimeSchema,
  room: z.string().optional(),
  roomId: z.string().optional(),
}).refine((value) => value.endTime > value.startTime, {
  message: 'End time must be after start time',
  path: ['endTime'],
})

export const GeofenceConfigSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  radiusMeters: z.number().int().min(10).max(500),
})

export const SessionModeSchema = z.enum(['in_person', 'online'])
export const MeetingPinSchema = z.string().regex(/^\d{2,4}$/, 'Meeting PIN must be 2-4 digits')
export const CheckpointTypeSchema = z.enum(['start', 'end'])

export const SubjectCreateSchema = z.object({
  name: z.string().min(1, 'Subject name is required'),
  code: z.string().min(1, 'Subject code is required'),
  description: z.string().optional(),
})

export const SubjectUpdateSchema = z.object({
  name: z.string().min(1).optional(),
  code: z.string().min(1).optional(),
  description: z.string().optional(),
})

export const RoomCreateSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1, 'Room code is required')
    .max(40, 'Room code is limited to 40 characters'),
  name: z.string().trim().max(100, 'Room name is limited to 100 characters').optional(),
  building: z.string().trim().max(100, 'Building is limited to 100 characters').optional(),
  capacity: z.number().int().min(1, 'Capacity must be at least 1').max(1000).optional(),
})

export const RoomUpdateSchema = RoomCreateSchema.partial().extend({
  isActive: z.boolean().optional(),
})

export const RoomAvailabilityWindowSchema = z.object({
  date: IsoDateSchema,
  startTime: TimeSchema,
  endTime: TimeSchema,
}).refine((value) => value.endTime > value.startTime, {
  message: 'End time must be after start time',
  path: ['endTime'],
})

export const RoomAvailabilityQuerySchema = RoomAvailabilityWindowSchema.extend({
  roomId: z.string().optional(),
})

export const SectionCreateSchema = z.object({
  subjectId: z.string().min(1, 'Subject is required'),
  section: z.string().min(1, 'Section is required'),
  course: z
    .string()
    .trim()
    .min(1, 'Course is required')
    .max(30, 'Course must be 30 characters or fewer')
    .optional(),
  room: z.string().min(1, 'Room is required'),
  roomId: z.string().optional(),
  schedule: z.array(ScheduleDaySchema).min(1, 'At least one schedule day required'),
  semester: z.string().min(1, 'Semester is required'),
  // Derived from the authenticated teacher by the API; accepted only for
  // backward-compatible callers that still include them.
  teacherId: z.string().min(1).optional(),
  teacherName: z.string().min(1).optional(),
})

export const SessionCreateSchema = z.object({
  sectionId: z.string().min(1),
  subjectName: z.string().min(1, 'Subject name is required'),
  date: IsoDateSchema,
  startTime: TimeSchema,
  endTime: TimeSchema,
  room: z.string().optional(),
  roomId: z.string().optional(),
  allowRoomOverlap: z.boolean().optional(),
  reserveRoom: z.boolean().optional(),
  onlinePlatform: z.string().max(60).optional(),
  meetingLink: z.string().max(2000).optional(),
  mode: SessionModeSchema.default('in_person'),
  qrValidityMinutes: z.number().min(1).max(15).default(15),
  gracePeriodMinutes: z.number().min(0).max(60).default(15),
  startQrValiditySeconds: z.number().int().min(60).max(300).optional(),
  startGraceMinutes: z.number().int().min(0).max(60).optional(),
  endQrValiditySeconds: z.number().int().min(60).max(300).optional(),
  geofence: GeofenceConfigSchema.optional(),
  teacherId: z.string().min(1, 'Teacher is required'),
  isRescheduled: z.boolean().optional(),
  rescheduledFromDate: IsoDateSchema.optional(),
  originalScheduleTime: z.string().optional(),
  originalRoom: z.string().optional(),
}).refine((value) => value.endTime > value.startTime, {
  message: 'End time must be after start time',
  path: ['endTime'],
}).superRefine((value, ctx) => {
  if (value.mode === 'in_person' && !value.geofence) {
    ctx.addIssue({
      code: 'custom',
      path: ['geofence'],
      message: 'Geofence is required for in-person sessions',
    })
  }
  if (value.mode === 'online' && value.geofence) {
    ctx.addIssue({
      code: 'custom',
      path: ['geofence'],
      message: 'Online sessions must not include a geofence (RA 10173 zero-GPS)',
    })
  }
})

export const BulkSessionSlotSchema = z
  .object({
    day: DayOfWeekEnum,
    startTime: TimeSchema,
    endTime: TimeSchema,
  })
  .refine((value) => value.endTime > value.startTime, {
    message: 'End time must be after start time',
    path: ['endTime'],
  })

/**
 * Bulk session creation accepts two shapes:
 * - Legacy: `daysOfWeek` + one `startTime`/`endTime` pair (applied to every day).
 * - Slot-aware: `slots` (one entry per class meeting), each with its own times.
 * When `slots` is present it wins; `daysOfWeek`/`startTime`/`endTime` may be omitted.
 */
export const BulkSessionCreateSchema = z.object({
  sectionId: z.string().min(1),
  subjectName: z.string().min(1),
  startDate: IsoDateSchema,
  endDate: IsoDateSchema,
  daysOfWeek: z.array(DayOfWeekEnum).min(1).max(7).optional(),
  startTime: TimeSchema.optional(),
  endTime: TimeSchema.optional(),
  slots: z.array(BulkSessionSlotSchema).min(1).max(7).optional(),
  room: z.string().optional(),
  roomId: z.string().optional(),
  allowRoomOverlap: z.boolean().optional(),
  reserveRoom: z.boolean().optional(),
  onlinePlatform: z.string().max(60).optional(),
  meetingLink: z.string().max(2000).optional(),
  mode: SessionModeSchema.default('in_person'),
  qrValidityMinutes: z.number().min(1).max(15).default(15),
  gracePeriodMinutes: z.number().min(0).max(60).default(15),
  startQrValiditySeconds: z.number().int().min(60).max(300).optional(),
  startGraceMinutes: z.number().int().min(0).max(60).optional(),
  endQrValiditySeconds: z.number().int().min(60).max(300).optional(),
  geofence: GeofenceConfigSchema.optional(),
}).refine((value) => value.endDate >= value.startDate, {
  message: 'End date must be on or after start date',
  path: ['endDate'],
}).superRefine((value, ctx) => {
  if (value.slots && value.slots.length > 0) {
    const seen = new Set<string>()
    value.slots.forEach((slot, index) => {
      const key = `${slot.day}-${slot.startTime}-${slot.endTime}`
      if (seen.has(key)) {
        ctx.addIssue({
          code: 'custom',
          path: ['slots', index],
          message: 'Duplicate class slot',
        })
      }
      seen.add(key)
    })
  } else {
    if (!value.daysOfWeek || value.daysOfWeek.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['daysOfWeek'],
        message: 'Select at least one day',
      })
    }
    if (!value.startTime || !value.endTime) {
      ctx.addIssue({
        code: 'custom',
        path: ['startTime'],
        message: 'Start and end time are required',
      })
    } else if (value.endTime <= value.startTime) {
      ctx.addIssue({
        code: 'custom',
        path: ['endTime'],
        message: 'End time must be after start time',
      })
    }
  }
  if (value.mode === 'in_person' && !value.geofence) {
    ctx.addIssue({
      code: 'custom',
      path: ['geofence'],
      message: 'Geofence is required for in-person sessions',
    })
  }
  if (value.mode === 'online' && value.geofence) {
    ctx.addIssue({
      code: 'custom',
      path: ['geofence'],
      message: 'Online sessions must not include a geofence (RA 10173 zero-GPS)',
    })
  }
})

export const ActivateCheckpointSchema = z.object({
  checkpoint: CheckpointTypeSchema.default('start'),
  validityMinutes: z.number().int().min(1).max(15).optional(),
  gracePeriodMinutes: z.number().int().min(0).max(60).optional(),
  validitySeconds: z.number().int().min(60).max(300).optional(),
  regenerate: z.boolean().optional(),
  token: z.string().min(80),
})

export const AttendanceStatusSchema = z.enum(['present', 'late', 'absent', 'pending', 'disputed', 'excused', 'incomplete'])

export const AttendanceRecordSchema = z.object({
  sessionId: z.string().min(1),
  sectionId: z.string().min(1),
  studentId: z.string().min(1),
  status: AttendanceStatusSchema,
  timestamp: z.string().datetime().optional(),
  coordinates: z.object({
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
  }).optional(),
  deviceId: z.string().optional(),
  excuseStatus: z.enum(['requested', 'approved', 'rejected']).optional(),
  excuseReason: z.enum(['medical', 'family_emergency', 'school_activity', 'transportation', 'bereavement', 'other']).optional(),
  excuseDescription: z.string().max(1_000).optional(),
  excuseEvidencePath: z.string().optional(),
  excuseReviewedBy: z.string().optional(),
  excuseReviewedAt: z.string().optional(),
  excuseReviewNote: z.string().max(500).optional(),
})

export const SectionRoleTypeEnum = z.enum(['president', 'qac'])

export const AssignSectionRoleSchema = z.object({
  sectionId: z.string().min(1),
  studentId: z.string().min(1),
  role: SectionRoleTypeEnum,
})

export const ProofOfClassUploadSchema = z.object({
  sectionId: z.string().min(1),
  sessionId: z.string().min(1),
  photoData: z.string().min(1),
  description: z.string().optional(),
  uploadedBy: z.string().min(1),
  uploadedByStudentName: z.string().min(1),
})

// ── Account governance (GOV) ──

export const EmergencyDeviceReleaseReasonSchema = z.enum([
  'dead_battery',
  'lost_or_damaged',
  'borrowed_device',
  'other',
])

export const TeacherResetStudentPasswordSchema = z.object({
  sectionId: z.string().min(1, 'Section is required').max(64),
})

export const EmergencyDeviceReleaseSchema = z.object({
  sectionId: z.string().min(1, 'Section is required').max(64),
  reason: EmergencyDeviceReleaseReasonSchema,
  note: z.string().trim().max(280, 'Reason note must be 280 characters or fewer').optional(),
})

const OptionalEmailOrEmptySchema = z
  .string()
  .trim()
  .max(254)
  .refine((value) => value === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value), 'Must be a valid email address')

const OptionalPhoneOrEmptySchema = z
  .string()
  .trim()
  .max(20)
  .refine((value) => value === '' || /^\+?[0-9\s-]{7,20}$/.test(value), 'Must be a valid phone number')

export const UpdateContactsSchema = z
  .object({
    contactEmail: OptionalEmailOrEmptySchema.optional(),
    contactPhone: OptionalPhoneOrEmptySchema.optional(),
  })
  .refine((value) => value.contactEmail !== undefined || value.contactPhone !== undefined, {
    message: 'Provide at least one contact field',
  })

export const DeviceCooldownHoursSchema = z.number().int().min(1).max(24)

// ── System issue & feedback reporting (SR) ──

export const ReportCategorySchema = z.enum([
  'scanner_camera',
  'geofence_gps',
  'ui_display',
  'enrollment_roster',
  'account_login',
  'feedback_suggestion',
])

export const ReportSeveritySchema = z.enum(['low', 'medium', 'high', 'critical'])

export const ReportStatusSchema = z.enum(['open', 'in_review', 'resolved', 'dismissed'])

const BoundedTelemetrySchema = z.string().trim().max(200)

export const CreateSystemReportSchema = z.object({
  category: ReportCategorySchema,
  severity: ReportSeveritySchema,
  title: z
    .string()
    .trim()
    .min(5, 'Title must be 5-120 characters')
    .max(120, 'Title must be 5-120 characters'),
  description: z
    .string()
    .trim()
    .min(10, 'Describe the issue in at least 10 characters')
    .max(4_000, 'Description must be 4,000 characters or fewer'),
  screenshotData: z
    .string()
    .max(7_500_000)
    .regex(/^data:image\/(?:jpeg|png|webp);base64,/, 'Screenshot must be a JPEG, PNG, or WebP data URL')
    .optional(),
  deviceInfo: BoundedTelemetrySchema.optional(),
  appVersion: BoundedTelemetrySchema.optional(),
  route: BoundedTelemetrySchema.optional(),
  networkType: z.string().trim().max(20).optional(),
})

export const UpdateSystemReportStatusSchema = z.object({
  status: ReportStatusSchema,
  adminNotes: z.string().trim().max(2_000, 'Admin notes must be 2,000 characters or fewer').optional(),
})

export * from './bulk-import'
export * from './ai'
export * from './excuse'
export * from './maintenance'
export * from './at-risk'
export * from './attendance-import'
export * from './monitoring-form'
