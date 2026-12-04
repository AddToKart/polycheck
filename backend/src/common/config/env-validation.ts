import { z } from 'zod'

const booleanValue = z.preprocess((value) => {
  if (typeof value !== 'string') return value
  if (value.toLowerCase() === 'true') return true
  if (value.toLowerCase() === 'false') return false
  return value
}, z.boolean())

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
    BETTER_AUTH_SECRET: z.string().min(32, 'BETTER_AUTH_SECRET must be at least 32 characters'),
    ATTENDANCE_QR_SIGNING_SECRET: z.string().min(32).optional().or(z.literal('')),
    BETTER_AUTH_URL: z.string().url().optional(),
    REDIS_URL: z.string().url().optional().or(z.literal('')),
    FRONTEND_URL: z.string().url().optional().or(z.literal('')),
    CORS_ORIGINS: z.string().optional().default('http://localhost:3000,http://localhost:8081'),

    TRUST_PROXY: booleanValue.default(false),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(1).max(8).default(1),
    ENABLE_API_DOCS: booleanValue.optional(),
    METRICS_TOKEN: z.string().optional().or(z.literal('')),
    UPLOAD_DIR: z.string().min(1).default('uploads'),
    MAX_PROOF_BYTES: z.coerce.number().int().min(1024).max(10_000_000).default(5_000_000),
    STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
    S3_BUCKET: z.string().min(1).optional(),
    S3_REGION: z.string().min(1).default('us-east-1'),
    S3_ENDPOINT: z.string().url().optional().or(z.literal('')),
    S3_ACCESS_KEY_ID: z.string().min(1).optional().or(z.literal('')),
    S3_SECRET_ACCESS_KEY: z.string().min(1).optional().or(z.literal('')),
    S3_FORCE_PATH_STYLE: booleanValue.default(false),
    PRIVACY_NOTICE_VERSION: z.string().min(1).max(64).default('2026-11-26'),
    PRIVACY_NOTICE_URL: z.string().url().default('https://polycheck.live/privacy'),
    AUDIT_LOG_RETENTION_DAYS: z.coerce.number().int().min(365).max(3650).default(2555),
    DENIED_SCAN_RETENTION_DAYS: z.coerce.number().int().min(30).max(365).default(90),
    AI_BASE_URL: z.string().url().optional().or(z.literal('')),
    AI_API_KEY: z.string().optional().or(z.literal('')),
    AI_MODEL: z.string().max(200).optional().or(z.literal('')),
    AI_KEY_ENCRYPTION_SECRET: z.string().min(32).optional().or(z.literal('')),
    // Google Meet and Microsoft Teams attendance through the professor's own account (report only).
    GOOGLE_MEET_CLIENT_ID: z.string().max(300).optional().or(z.literal('')),
    GOOGLE_MEET_CLIENT_SECRET: z.string().max(300).optional().or(z.literal('')),
    MICROSOFT_TEAMS_CLIENT_ID: z.string().max(300).optional().or(z.literal('')),
    MICROSOFT_TEAMS_CLIENT_SECRET: z.string().max(300).optional().or(z.literal('')),
    MICROSOFT_TEAMS_TENANT: z.string().max(100).optional().or(z.literal('')),
    MEETING_OAUTH_REDIRECT_BASE: z.string().url().optional().or(z.literal('')),
    AI_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(120_000).default(30_000),
    AI_MAX_OUTPUT_TOKENS: z.coerce.number().int().min(64).max(8_192).default(1_024),
    AI_MAX_MESSAGES_PER_DAY: z.coerce.number().int().min(1).max(10_000).default(100),
    // Reading photographed or scanned attendance sheets. The settings screen wins over these three.
    AI_VISION_BASE_URL: z.string().url().optional().or(z.literal('')),
    AI_VISION_MODEL: z.string().max(200).optional().or(z.literal('')),
    AI_VISION_API_KEY: z.string().optional().or(z.literal('')),
    AI_SHEET_PAGES_PER_DAY: z.coerce.number().int().min(1).max(1_000).default(30),
    // Cloudflare drops a request after 100 seconds, so keep the timeout below that.
    AI_SHEET_TIMEOUT_MS: z.coerce.number().int().min(10_000).max(95_000).default(90_000),
    AI_SHEET_MAX_OUTPUT_TOKENS: z.coerce.number().int().min(1_000).max(32_000).default(12_000),
    CONCURRENT_SESSION_CONFLICT_DETECTION: booleanValue.default(true),
    CONCURRENT_SESSION_LOOKBACK_MINUTES: z.coerce.number().int().min(1).max(720).default(30),
    // Occupied-room guard (plan/subject-catalog-rooms-plan.md D-B). 'false' downgrades
    // the room_conflict 409 to warning-only; the availability picker keeps working.
    ROOM_CONFLICT_ENFORCEMENT: booleanValue.default(true),
    TEACHER_ACTIVATION_LOCATION_ENFORCEMENT: booleanValue.default(true),
    TEACHER_ACTIVATION_TOLERANCE_METERS: z.coerce.number().int().min(30).max(2_000).default(150),
    // 'legacy' (default) scopes course heads by department; 'course' scopes them by course.
    // Unknown values are tolerated here and degrade to 'legacy' with a startup warning (common/course-scope.ts).
    COURSE_SCOPE_MODE: z.string().max(32).optional().or(z.literal('')),
    // Offline-sync worker placement/size. Defaults keep today's behaviour: worker in the API process, 20 jobs at once.
    SYNC_WORKER_ENABLED: booleanValue.default(true),
    SYNC_WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(100).default(20),
    // Email delivery for account activation. 'disabled' (default) refuses every send; 'log' writes the
    // message to the server log and is rejected in production; 'resend' needs a key and a sender.
    MAIL_DRIVER: z.enum(['disabled', 'log', 'resend']).default('disabled'),
    RESEND_API_KEY: z.string().optional().or(z.literal('')),
    MAIL_FROM: z.string().max(300).optional().or(z.literal('')),
    MAIL_REPLY_TO: z.string().max(300).optional().or(z.literal('')),
    // Svix signing secret (whsec_…) for delivery/bounce receipts at POST /api/webhooks/resend; inert when unset.
    RESEND_WEBHOOK_SECRET: z.string().max(200).optional().or(z.literal('')),
    MAIL_RATE_PER_SECOND: z.coerce.number().int().min(1).max(10).default(2),
    // Resend's free plan allows 100 emails/day (UTC); raise this on a paid plan.
    MAIL_DAILY_CAP: z.coerce.number().int().min(1).max(100_000).default(100),
    EXPO_ACCESS_TOKEN: z.string().optional().or(z.literal('')),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production' && env.MAIL_DRIVER === 'log') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['MAIL_DRIVER'],
        message: 'MAIL_DRIVER=log is not allowed in production (it would write activation links to the log)',
      })
    }
    if (env.MAIL_DRIVER === 'resend' && (!env.RESEND_API_KEY || !env.MAIL_FROM)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['RESEND_API_KEY'],
        message: 'MAIL_DRIVER=resend requires RESEND_API_KEY and MAIL_FROM',
      })
    }
    const productionOrigins = env.CORS_ORIGINS.split(',')
      .map((origin) => origin.trim())
      .filter(Boolean)

    if (env.NODE_ENV === 'production' && (!env.METRICS_TOKEN || env.METRICS_TOKEN.length < 32)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['METRICS_TOKEN'],
        message: 'METRICS_TOKEN is required in production and must be at least 32 characters',
      })
    }
    if (env.NODE_ENV === 'production' && !env.REDIS_URL) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['REDIS_URL'],
        message: 'REDIS_URL is required in production',
      })
    }
    if (env.NODE_ENV === 'production' && !env.BETTER_AUTH_URL) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['BETTER_AUTH_URL'],
        message: 'BETTER_AUTH_URL is required in production',
      })
    }
    if (env.NODE_ENV === 'production' && !env.FRONTEND_URL) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['FRONTEND_URL'],
        message: 'FRONTEND_URL is required in production',
      })
    }
    if (env.NODE_ENV === 'production' && !env.TRUST_PROXY) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['TRUST_PROXY'],
        message: 'TRUST_PROXY must be enabled in production behind the PolyCheck proxy topology',
      })
    }
    if (env.NODE_ENV === 'production' && !env.DATABASE_URL.includes('pgbouncer=true')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['DATABASE_URL'],
        message: 'Production DATABASE_URL must use PgBouncer transaction-pool compatibility',
      })
    }
    if (
      env.NODE_ENV === 'production' &&
      (!env.DATABASE_URL.includes('connection_limit=') || !env.DATABASE_URL.includes('pool_timeout='))
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['DATABASE_URL'],
        message: 'Production DATABASE_URL must set connection_limit and pool_timeout',
      })
    }
    if (env.NODE_ENV === 'production') {
      const urlParams = new URLSearchParams(env.DATABASE_URL.split('?')[1] ?? '')
      const connectionLimit = urlParams.get('connection_limit')
      const poolTimeout = urlParams.get('pool_timeout')
      if (connectionLimit !== null && isNaN(parseInt(connectionLimit, 10))) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['DATABASE_URL'],
          message: 'connection_limit in DATABASE_URL must be a valid integer',
        })
      }
      if (poolTimeout !== null && isNaN(parseInt(poolTimeout, 10))) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['DATABASE_URL'],
          message: 'pool_timeout in DATABASE_URL must be a valid integer',
        })
      }
    }
    if (
      env.NODE_ENV === 'production' &&
      [env.BETTER_AUTH_URL, env.FRONTEND_URL, ...productionOrigins].some((url) => url && !url.startsWith('https://'))
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['CORS_ORIGINS'],
        message: 'Production public URLs and CORS origins must use HTTPS',
      })
    }
    if (env.NODE_ENV === 'production' && env.STORAGE_DRIVER !== 's3') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['STORAGE_DRIVER'],
        message: 'Production proof storage must use the s3 driver',
      })
    }
    if (env.STORAGE_DRIVER === 's3' && !env.S3_BUCKET) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['S3_BUCKET'],
        message: 'S3_BUCKET is required when STORAGE_DRIVER=s3',
      })
    }
    if (Boolean(env.S3_ACCESS_KEY_ID) !== Boolean(env.S3_SECRET_ACCESS_KEY)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['S3_ACCESS_KEY_ID'],
        message: 'S3 access key ID and secret access key must be configured together',
      })
    }
    if (env.NODE_ENV === 'production' && !env.PRIVACY_NOTICE_URL.startsWith('https://')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['PRIVACY_NOTICE_URL'],
        message: 'PRIVACY_NOTICE_URL must use HTTPS in production',
      })
    }
  })

export type EnvConfig = z.infer<typeof envSchema>

export function validateEnv(config: Record<string, unknown>): EnvConfig {
  const result = envSchema.safeParse(config)
  if (!result.success) {
    const errors = result.error.issues.map((e) => `  • ${e.path.join('.')}: ${e.message}`).join('\n')
    throw new Error(`\n❌ Invalid environment configuration:\n${errors}\n`)
  }
  return result.data
}
