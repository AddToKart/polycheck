import { Test } from '@nestjs/testing'
import { ScanValidatorService } from './scan-validator.service'
import { PrismaService } from '../prisma/prisma.service'
import { RedisService } from '../infrastructure/redis.service'
import { GeofenceService } from './geofence.service'
import type { RequestUser } from '../auth/authenticated-principal'
import { createSigningKeyPair, signQRToken } from '@polycheck/shared/utils'
import { attestActivatedQr } from './qr-activation-proof'
import { ISSUED_AT, makeCachedSession, makeEvidence, validPayload } from '../../test/test-fixtures'

jest.mock('@polycheck/shared', () => ({
  verifyMeetingPin: jest.fn(),
  haversineDistance: jest.fn(),
}))

jest.mock('@polycheck/shared/token-node', () => ({
  verifyQRTokenNative: jest.fn(),
}))

import { verifyMeetingPin, haversineDistance } from '@polycheck/shared'
import { verifyQRTokenNative } from '@polycheck/shared/token-node'

const mockedVerify = verifyQRTokenNative as jest.MockedFunction<typeof verifyQRTokenNative>
const mockedVerifyPin = verifyMeetingPin as jest.MockedFunction<typeof verifyMeetingPin>
const mockedHaversine = haversineDistance as jest.MockedFunction<typeof haversineDistance>

const studentUser: RequestUser = { id: 'stu-1', role: 'student', studentId: 'S-1' }

describe('ScanValidatorService', () => {
  let service: ScanValidatorService
  let prisma: any
  let redis: any
  let geofence: any

  beforeEach(async () => {
    prisma = {
      session: { findUnique: jest.fn() },
      enrollment: { findUnique: jest.fn() },
      user: { findUnique: jest.fn() },
      scanAttempt: { findUnique: jest.fn() },
    }
    redis = { getJson: jest.fn() }
    geofence = { calculateDistance: jest.fn().mockReturnValue(5) }

    const module = await Test.createTestingModule({
      providers: [
        ScanValidatorService,
        { provide: PrismaService, useValue: prisma },
        { provide: RedisService, useValue: redis },
        { provide: GeofenceService, useValue: geofence },
      ],
    }).compile()
    service = module.get(ScanValidatorService)
    jest.clearAllMocks()
    mockedHaversine.mockReturnValue(5)
  })

  describe('validateScan — core validation flow', () => {
    const cached = makeCachedSession()

    beforeEach(() => {
      redis.getJson.mockResolvedValue(cached)
      prisma.session.findUnique.mockResolvedValue(cached)
      prisma.enrollment.findUnique.mockResolvedValue({ studentId: 'stu-1', sectionId: 'sec-1' })
      prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: 'pk-test' })
      mockedVerify.mockReturnValue(validPayload() as any)
    })

    it('returns absent when session not found', async () => {
      redis.getJson.mockResolvedValue(null)
      prisma.session.findUnique.mockResolvedValue(null)
      const result = await service.validateScan(studentUser, makeEvidence(), false, new Date())
      expect(result.success).toBe(false)
      expect(result.status).toBe('absent')
      expect(result.reason).toBe('session_not_found')
    })

    it('returns absent when student is not enrolled', async () => {
      prisma.enrollment.findUnique.mockResolvedValue(null)
      const result = await service.validateScan(studentUser, makeEvidence(), false, new Date())
      expect(result.success).toBe(false)
      expect(result.status).toBe('absent')
      expect(result.reason).toBe('not_enrolled')
    })

    it('returns disputed when teacher signing key is unavailable', async () => {
      redis.getJson.mockResolvedValue({ ...cached, teacherPublicKey: undefined })
      prisma.user.findUnique.mockResolvedValue(null)
      const result = await service.validateScan(studentUser, makeEvidence(), false, new Date())
      expect(result.success).toBe(false)
      expect(result.status).toBe('disputed')
      expect(result.reason).toBe('invalid_signature')
    })

    describe('typing or uploading the code (in person)', () => {
      const withChannel = (inputChannel: 'manual' | 'image' | 'camera') => makeEvidence({ inputChannel })

      it.each(['manual', 'image'] as const)(
        'refuses %s entry unless the professor allowed it for this class',
        async (channel) => {
          mockedVerify.mockReturnValue(validPayload() as any)
          const result = await service.validateScan(studentUser, withChannel(channel), false, new Date())
          expect(result).toMatchObject({ success: false, status: 'absent', reason: 'code_entry_not_allowed' })
          expect(result.message).toContain('Scan the QR code')
        },
      )

      it('never blocks a live camera scan', async () => {
        mockedVerify.mockReturnValue(validPayload() as any)
        const result = await service.validateScan(studentUser, withChannel('camera'), false, new Date())
        expect(result.reason).not.toBe('code_entry_not_allowed')
      })

      it('lets a typed code through when the professor allowed it and the school has not turned it off', async () => {
        mockedVerify.mockReturnValue(validPayload({ allowCodeEntry: true }) as any)
        prisma.institutionSetting = { findUnique: jest.fn().mockResolvedValue(null) }
        const result = await service.validateScan(studentUser, withChannel('manual'), false, new Date())
        expect(result.reason).not.toBe('code_entry_not_allowed')
        expect(result.reason).not.toBe('code_entry_off')
      })

      it('refuses it when the school turned it off for every class', async () => {
        mockedVerify.mockReturnValue(validPayload({ allowCodeEntry: true }) as any)
        prisma.institutionSetting = { findUnique: jest.fn().mockResolvedValue({ value: 'false' }) }
        const result = await service.validateScan(studentUser, withChannel('image'), false, new Date())
        expect(result).toMatchObject({ success: false, reason: 'code_entry_off' })
      })

      it('does not apply to online classes', async () => {
        mockedVerify.mockReturnValue(validPayload({ mode: 'online', checkpoint: 'start', validitySeconds: 120 }) as any)
        const result = await service.validateScan(studentUser, withChannel('manual'), false, new Date())
        expect(result.reason).not.toBe('code_entry_not_allowed')
      })
    })

    it('returns disputed when QR token signature is invalid', async () => {
      mockedVerify.mockReturnValue(null as any)
      const result = await service.validateScan(studentUser, makeEvidence(), false, new Date())
      expect(result.success).toBe(false)
      expect(result.status).toBe('disputed')
      expect(result.reason).toBe('invalid_signature')
    })

    it('replays a server-authorized token after device rotation and rejects it after revocation', async () => {
      const previousSecret = process.env.ATTENDANCE_QR_SIGNING_SECRET
      process.env.ATTENDANCE_QR_SIGNING_SECRET = 'test-issuer-secret-for-activation-proof'
      try {
        const original = signQRToken(validPayload(), createSigningKeyPair().secretKey)
        const qrToken = attestActivatedQr(original, 3)
        const evidence = makeEvidence({ qrToken })
        const receivedAt = new Date(ISSUED_AT + 5_000)
        prisma.session.findUnique.mockResolvedValue({ ...cached, qrToken })
        prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: 'rotated-key', attendanceQrKeyVersion: 3 })
        mockedVerify.mockReturnValue(null)

        await expect(service.validateScan(studentUser, evidence, true, receivedAt)).resolves.toMatchObject({
          success: true,
          status: 'present',
        })
        await expect(
          service.validateScan(studentUser, { ...evidence, qrToken: original }, true, receivedAt),
        ).resolves.toMatchObject({ success: true })
        await expect(
          service.validateScan(
            studentUser,
            {
              ...evidence,
              qrToken: qrToken.slice(0, qrToken.lastIndexOf('.') + 1) + 'A'.repeat(86),
            },
            true,
            receivedAt,
          ),
        ).resolves.toMatchObject({ success: false, reason: 'invalid_signature' })

        prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: 'reprovisioned-key', attendanceQrKeyVersion: 4 })
        await expect(service.validateScan(studentUser, evidence, true, receivedAt)).resolves.toMatchObject({
          success: false,
          reason: 'invalid_signature',
        })
      } finally {
        if (previousSecret === undefined) delete process.env.ATTENDANCE_QR_SIGNING_SECRET
        else process.env.ATTENDANCE_QR_SIGNING_SECRET = previousSecret
      }
    })

    it('returns disputed when token does not match session', async () => {
      mockedVerify.mockReturnValue(validPayload({ sessionId: 'other-sess' }) as any)
      const result = await service.validateScan(studentUser, makeEvidence(), false, new Date())
      expect(result.success).toBe(false)
      expect(result.reason).toBe('token_mismatch')
    })

    it('rejects a signed token whose timing exceeds policy', async () => {
      mockedVerify.mockReturnValue(validPayload({ validityMinutes: 60 }) as any)
      const result = await service.validateScan(studentUser, makeEvidence(), true, new Date())
      expect(result.success).toBe(false)
      expect(result.reason).toBe('token_mismatch')
    })

    it('returns absent when session is inactive (online)', async () => {
      prisma.session.findUnique.mockResolvedValue({ ...cached, isActive: false })
      const result = await service.validateScan(studentUser, makeEvidence(), false, new Date())
      expect(result.success).toBe(false)
      expect(result.status).toBe('absent')
      expect(result.reason).toBe('session_inactive')
    })

    it('rejects stale active cache when PostgreSQL says the session ended', async () => {
      redis.getJson.mockResolvedValue({ ...cached, isActive: true, endedAt: null })
      prisma.session.findUnique.mockResolvedValue({ ...cached, isActive: false, endedAt: new Date() })

      const result = await service.validateScan(studentUser, makeEvidence(), false, new Date())

      expect(result).toEqual(expect.objectContaining({ success: false, reason: 'session_inactive' }))
      expect(mockedVerify).toHaveBeenCalledWith(expect.any(String), 'pk-test')
    })

    it('rejects a stale cached key after PostgreSQL rotates the teacher key', async () => {
      redis.getJson.mockResolvedValue({ ...cached, teacherPublicKey: 'old-key' })
      prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: 'new-key' })
      mockedVerify.mockImplementation((_token, key) => (key === 'new-key' ? null : (validPayload() as any)))

      const result = await service.validateScan(studentUser, makeEvidence(), false, new Date())

      expect(result).toEqual(expect.objectContaining({ success: false, reason: 'invalid_signature' }))
      expect(mockedVerify).toHaveBeenCalledWith(expect.any(String), 'new-key')
    })

    it('rejects a stale cached key after PostgreSQL revokes the teacher key', async () => {
      redis.getJson.mockResolvedValue({ ...cached, teacherPublicKey: 'revoked-key' })
      prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: null })

      const result = await service.validateScan(studentUser, makeEvidence(), false, new Date())

      expect(result).toEqual(expect.objectContaining({ success: false, reason: 'invalid_signature' }))
      expect(mockedVerify).not.toHaveBeenCalled()
    })

    describe('which key a session is checked against', () => {
      const keyUsed = async (columns: Record<string, unknown>) => {
        const row = { ...cached, ...columns }
        prisma.session.findUnique.mockResolvedValue(row)
        await service.validateScan(studentUser, makeEvidence(), false, new Date())
        return mockedVerify.mock.calls[0]?.[1]
      }

      it("uses the professor's key for an ordinary session", async () => {
        expect(await keyUsed({ hostStudentId: null, hostPublicKey: null, hostStartedAt: null })).toBe('pk-test')
      })

      it("uses the professor's key when a president created it but did not start it", async () => {
        expect(await keyUsed({ hostStudentId: 'pres-1', hostPublicKey: 'session-key', hostStartedAt: null })).toBe(
          'pk-test',
        )
      })

      it("uses only the session's own key once the president started it", async () => {
        expect(
          await keyUsed({ hostStudentId: 'pres-1', hostPublicKey: 'session-key', hostStartedAt: new Date() }),
        ).toBe('session-key')
        expect(prisma.user.findUnique).not.toHaveBeenCalled()
      })

      it('never takes the president key from the cache', async () => {
        redis.getJson.mockResolvedValue({ ...cached, hostPublicKey: 'forged', hostStartedAt: new Date() })
        expect(await keyUsed({ hostPublicKey: null, hostStartedAt: null })).toBe('pk-test')
      })
    })

    it('returns disputed for mocked location', async () => {
      const result = await service.validateScan(studentUser, makeEvidence({ mocked: true }), false, new Date())
      expect(result.success).toBe(false)
      expect(result.status).toBe('disputed')
      expect(result.reason).toBe('mocked_location')
    })

    it('returns absent when outside geofence', async () => {
      geofence.calculateDistance.mockReturnValue(100)
      const result = await service.validateScan(studentUser, makeEvidence(), false, new Date())
      expect(result.success).toBe(false)
      expect(result.status).toBe('absent')
      expect(result.reason).toBe('outside_geofence')
    })

    it('returns absent when outside geofence even with broad accuracy circle', async () => {
      geofence.calculateDistance.mockReturnValue(100)
      const result = await service.validateScan(studentUser, makeEvidence({ accuracyMeters: 80 }), false, new Date())
      expect(result.success).toBe(false)
      expect(result.status).toBe('absent')
      expect(result.reason).toBe('outside_geofence')
    })

    it('returns disputed when location uncertainty extends outside geofence', async () => {
      geofence.calculateDistance.mockReturnValue(45) // 45 + 10 accuracy = 55 > 50 radius
      const result = await service.validateScan(studentUser, makeEvidence({ accuracyMeters: 10 }), false, new Date())
      expect(result.success).toBe(false)
      expect(result.status).toBe('disputed')
      expect(result.reason).toBe('geofence_uncertain')
    })

    it('returns disputed/missing_geofence for an in-person session with no geofence configured', async () => {
      // Legacy row: geometry would compute `NaN`, and `NaN > radius` is false,
      // so the scan used to be accepted with a NaN distance.
      prisma.session.findUnique.mockResolvedValue({
        ...cached,
        geofenceLatitude: null,
        geofenceLongitude: null,
        geofenceRadiusMeters: null,
      })

      const result = await service.validateScan(studentUser, makeEvidence(), false, new Date())

      expect(result.success).toBe(false)
      expect(result.status).toBe('disputed')
      expect(result.reason).toBe('missing_geofence')
      expect(geofence.calculateDistance).not.toHaveBeenCalled()
    })

    it('returns disputed for stale location', async () => {
      const staleTime = new Date(ISSUED_AT - 5 * 60_000).toISOString() // 5 min before ISSUED_AT
      const result = await service.validateScan(
        studentUser,
        makeEvidence({ locationCapturedAt: staleTime }),
        false,
        new Date(),
      )
      expect(result.success).toBe(false)
      expect(result.status).toBe('disputed')
      expect(result.reason).toBe('stale_location')
    })

    it('accepts GPS that finished up to 90 s after the QR was read, and no later', async () => {
      const validate = (secondsAfter: number) =>
        service.validateScan(
          studentUser,
          makeEvidence({
            scannedAt: new Date(ISSUED_AT + 5_000).toISOString(),
            locationCapturedAt: new Date(ISSUED_AT + 5_000 + secondsAfter * 1000).toISOString(),
          }),
          false,
          new Date(ISSUED_AT + 120_000),
        )

      expect((await validate(75)).reason).not.toBe('stale_location')
      expect((await validate(91)).reason).toBe('stale_location')
    })

    it('returns disputed for poor location accuracy', async () => {
      const result = await service.validateScan(studentUser, makeEvidence({ accuracyMeters: 100 }), false, new Date())
      expect(result.success).toBe(false)
      expect(result.status).toBe('disputed')
      expect(result.reason).toBe('poor_location_accuracy')
    })

    it('returns success with present status for valid scan within validity window', async () => {
      const result = await service.validateScan(studentUser, makeEvidence(), false, new Date())
      expect(result.success).toBe(true)
      expect(result.status).toBe('present')
      expect(result.distanceMeters).toBe(5)
    })

    describe('an offline check-in that reaches the server after the class window', () => {
      const lateBy = (minutes: number) => new Date(ISSUED_AT + minutes * 60_000)

      it('counts by itself when it was made in class and arrives within the school limit (default 24 h)', async () => {
        prisma.institutionSetting = { findUnique: jest.fn().mockResolvedValue(null) }
        const result = await service.validateScan(studentUser, makeEvidence(), true, lateBy(90))
        expect(result).toMatchObject({ success: true, status: 'present' })
        expect(result.riskSignals).toEqual(expect.arrayContaining(['delayed_offline_sync', 'delayed_offline_accepted']))
      })

      it('still counts when the professor ended the class before the phone reconnected', async () => {
        prisma.institutionSetting = { findUnique: jest.fn().mockResolvedValue(null) }
        const closed = makeCachedSession({ isActive: false, endedAt: lateBy(20) })
        redis.getJson.mockResolvedValue(closed)
        prisma.session.findUnique.mockResolvedValue(closed)
        const result = await service.validateScan(studentUser, makeEvidence(), true, lateBy(60))
        expect(result).toMatchObject({ success: true, status: 'present' })
        expect(result.riskSignals).toContain('delayed_offline_accepted')
      })

      it('goes to the professor when the school limit is 0', async () => {
        prisma.institutionSetting = { findUnique: jest.fn().mockResolvedValue({ value: '0' }) }
        const result = await service.validateScan(studentUser, makeEvidence(), true, lateBy(90))
        expect(result).toMatchObject({ success: true, status: 'disputed', reason: 'delayed_offline_sync' })
      })

      it('goes to the professor when it arrives after the school limit', async () => {
        prisma.institutionSetting = { findUnique: jest.fn().mockResolvedValue({ value: '24' }) }
        const result = await service.validateScan(studentUser, makeEvidence(), true, lateBy(25 * 60))
        expect(result).toMatchObject({ success: true, status: 'disputed', reason: 'delayed_offline_sync' })
      })

      it('goes to the professor when the phone says it scanned after the class had closed', async () => {
        prisma.institutionSetting = { findUnique: jest.fn().mockResolvedValue(null) }
        const closed = makeCachedSession({ isActive: false, endedAt: new Date(ISSUED_AT - 60_000 + 1_000) })
        redis.getJson.mockResolvedValue(closed)
        prisma.session.findUnique.mockResolvedValue(closed)
        const result = await service.validateScan(studentUser, makeEvidence(), true, lateBy(60))
        expect(result).toMatchObject({ success: true, status: 'disputed', reason: 'delayed_offline_sync' })
      })
    })

    it('keeps a clock-behind offline replay as a reviewable dispute instead of a dead end', async () => {
      const scannedAt = ISSUED_AT - 60_000
      const result = await service.validateScan(
        studentUser,
        makeEvidence({
          scannedAt: new Date(scannedAt).toISOString(),
          locationCapturedAt: new Date(scannedAt + 1_000).toISOString(),
        }),
        true,
        new Date(),
      )
      expect(result).toMatchObject({ success: true, status: 'disputed', reason: 'implausible_client_timestamp' })
      expect(result.riskSignals).toContain('implausible_client_timestamp')
      expect(result.distanceMeters).toBe(5)
    })

    it('still rejects a clock-behind live scan', async () => {
      mockedVerify.mockReturnValue(validPayload({ issuedAt: Date.now() + 60_000 }))

      const result = await service.validateScan(studentUser, makeEvidence(), false, new Date())

      expect(result).toMatchObject({ success: false, reason: 'invalid_timestamp' })
    })

    it('still rejects a future-dated offline scan', async () => {
      const scannedAt = new Date(Date.now() + 10 * 60_000).toISOString()
      const result = await service.validateScan(
        studentUser,
        makeEvidence({ scannedAt, locationCapturedAt: scannedAt }),
        true,
        new Date(),
      )
      expect(result).toMatchObject({ success: false, reason: 'invalid_timestamp' })
    })

    it('rejects offline evidence when enrollment was removed before sync', async () => {
      prisma.enrollment.findUnique.mockResolvedValue(null)
      const result = await service.validateScan(studentUser, makeEvidence(), true, new Date(ISSUED_AT + 60_000))
      expect(result).toMatchObject({ success: false, reason: 'not_enrolled' })
    })

    it('returns late status when scanned after validity window but within grace', async () => {
      const lateTime = ISSUED_AT + 12 * 60_000 // 12 min after issued (validity=10)
      mockedVerify.mockReturnValue(validPayload({ validityMinutes: 10, gracePeriodMinutes: 5 }) as any)
      const result = await service.validateScan(
        studentUser,
        makeEvidence({
          scannedAt: new Date(lateTime).toISOString(),
          locationCapturedAt: new Date(lateTime - 2_000).toISOString(), // 2s before scan
        }),
        false,
        new Date(lateTime),
      )
      expect(result.success).toBe(true)
      expect(result.status).toBe('late')
    })

    it('flags emulator as disputed with emulator_detected reason', async () => {
      const result = await service.validateScan(
        studentUser,
        makeEvidence({ deviceSecurity: { emulatorDetected: true } }),
        false,
        new Date(ISSUED_AT + 60_000),
      )
      expect(result.success).toBe(false)
      expect(result.status).toBe('disputed')
      expect(result.reason).toBe('emulator_detected')
      expect(result.riskSignals).toContain('emulator_detected')
    })

    it('flags rooted device as disputed with rooted_device reason', async () => {
      const result = await service.validateScan(
        studentUser,
        makeEvidence({ deviceSecurity: { rootDetected: true } }),
        false,
        new Date(ISSUED_AT + 60_000),
      )
      expect(result.success).toBe(false)
      expect(result.status).toBe('disputed')
      expect(result.reason).toBe('rooted_device')
      expect(result.riskSignals).toContain('rooted_device')
      expect(result.riskSignals?.filter((signal) => signal === 'rooted_device')).toHaveLength(1)
    })

    it('enforces the geofence before retaining rooted-device evidence for review', async () => {
      geofence.calculateDistance.mockReturnValue(100)

      const result = await service.validateScan(
        studentUser,
        makeEvidence({ deviceSecurity: { rootDetected: true } }),
        false,
        new Date(ISSUED_AT + 60_000),
      )

      expect(result.success).toBe(false)
      expect(result.status).toBe('absent')
      expect(result.reason).toBe('outside_geofence')
      expect(result.riskSignals).toContain('rooted_device')
    })

    it('flags hooking framework as disputed with hook_detected reason', async () => {
      const result = await service.validateScan(
        studentUser,
        makeEvidence({ deviceSecurity: { hookDetected: true } }),
        false,
        new Date(ISSUED_AT + 60_000),
      )
      expect(result.success).toBe(false)
      expect(result.status).toBe('disputed')
      expect(result.reason).toBe('hook_detected')
      expect(result.riskSignals).toContain('hook_detected')
    })
  })

  describe('findReplay', () => {
    it('returns null when no clientAttemptId', async () => {
      const result = await service.findReplay('stu-1', makeEvidence({ clientAttemptId: undefined }), 'hash')
      expect(result).toBeNull()
    })

    it('returns null when attempt not found', async () => {
      prisma.scanAttempt.findUnique.mockResolvedValue(null)
      const result = await service.findReplay('stu-1', makeEvidence(), 'hash')
      expect(result).toBeNull()
    })

    it('returns disputed when exact replay with different payload', async () => {
      prisma.scanAttempt.findUnique.mockResolvedValue({
        sessionId: 'other-sess',
        tokenHash: 'hash',
        latitude: 99,
        longitude: 99,
        deviceId: 'device-1',
        inputChannel: 'camera',
        accuracyMeters: 10,
        mocked: false,
        clientScannedAt: new Date(ISSUED_AT),
        locationCapturedAt: new Date(ISSUED_AT + 2_000),
        acceptedAttendanceRecord: null,
        reason: null,
        message: null,
      })
      const result = await service.findReplay('stu-1', makeEvidence(), 'hash')
      expect(result).not.toBeNull()
      expect(result!.success).toBe(false)
      expect(result!.status).toBe('disputed')
    })

    it('returns success when exact replay with accepted record', async () => {
      const record = { id: 'rec-1', status: 'present' }
      prisma.scanAttempt.findUnique.mockResolvedValue({
        sessionId: 'sess-1',
        tokenHash: 'hash',
        latitude: 14.5863,
        longitude: 121.0,
        deviceId: 'device-1',
        inputChannel: 'camera',
        accuracyMeters: 10,
        mocked: false,
        clientScannedAt: new Date(ISSUED_AT),
        locationCapturedAt: new Date(ISSUED_AT + 2_000),
        acceptedAttendanceRecord: record,
        reason: null,
        message: null,
      })
      const result = await service.findReplay('stu-1', makeEvidence(), 'hash')
      expect(result).not.toBeNull()
      expect(result!.success).toBe(true)
      expect(result!.record).toBe(record)
    })

    it('treats changed device-security evidence as a conflicting replay', async () => {
      prisma.scanAttempt.findUnique.mockResolvedValue({
        sessionId: 'sess-1',
        tokenHash: 'hash',
        latitude: 14.5863,
        longitude: 121.0,
        deviceId: 'device-1',
        inputChannel: 'camera',
        accuracyMeters: 10,
        mocked: false,
        clientScannedAt: new Date(ISSUED_AT),
        locationCapturedAt: new Date(ISSUED_AT + 2_000),
        riskSignals: [],
        acceptedAttendanceRecord: { id: 'rec-1', status: 'present' },
        reason: null,
        message: null,
      })

      const result = await service.findReplay('stu-1', makeEvidence({ deviceSecurity: { rootDetected: true } }), 'hash')

      expect(result).toEqual(expect.objectContaining({ success: false, reason: 'client_attempt_conflict' }))
    })
  })

  describe('validateScan — online checkpoints (hybrid)', () => {
    const PIN_HASH = 'pin-hash-abc'
    const onlineSession = (overrides: Record<string, unknown> = {}) =>
      makeCachedSession({
        mode: 'online',
        qrToken: null,
        qrTokenExpiresAt: null,
        startQrToken: 'start-token',
        startTokenExpiresAt: new Date(ISSUED_AT + 90_000),
        startQrGeneratedAt: new Date(ISSUED_AT),
        startQrValiditySeconds: 90,
        startGraceMinutes: 10,
        startPinHash: PIN_HASH,
        endQrToken: null,
        endTokenExpiresAt: null,
        endQrGeneratedAt: null,
        endQrValiditySeconds: 90,
        endGraceMinutes: 0,
        endPinHash: null,
        geofenceLatitude: null,
        geofenceLongitude: null,
        geofenceRadiusMeters: null,
        ...overrides,
      })
    const onlinePayload = (overrides: Record<string, unknown> = {}) =>
      validPayload({
        mode: 'online',
        checkpoint: 'start',
        pinRequired: true,
        pinHash: PIN_HASH,
        validitySeconds: 90,
        gracePeriodMinutes: 10,
        validityMinutes: 2,
        ...overrides,
      })
    const onlineEvidence = (overrides: Record<string, unknown> = {}) =>
      makeEvidence({
        qrToken: 'start-token',
        latitude: undefined,
        longitude: undefined,
        accuracyMeters: undefined,
        locationCapturedAt: undefined,
        mocked: false,
        inputChannel: 'image',
        ...overrides,
      } as any)

    beforeEach(() => {
      redis.getJson.mockResolvedValue(onlineSession())
      prisma.session.findUnique.mockResolvedValue(onlineSession())
      prisma.enrollment.findUnique.mockResolvedValue({ studentId: 'stu-1', sectionId: 'sec-1' })
      prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: 'pk-test' })
      redis.consumeRateLimit = jest.fn().mockResolvedValue(true)
      mockedVerify.mockReturnValue(onlinePayload() as any)
      mockedVerifyPin.mockResolvedValue(true)
    })

    it('accepts a location-free check-in and never touches geofence math', async () => {
      mockedVerify.mockReturnValue(onlinePayload({ pinRequired: false, pinHash: undefined }) as any)

      const result = await service.validateScan(studentUser, onlineEvidence(), false, new Date())

      expect(result.success).toBe(true)
      expect(result.status).toBe('present')
      expect(result.mode).toBe('online')
      expect(result.checkpoint).toBe('start')
      expect(result.distanceMeters).toBeUndefined()
      expect(result.riskSignals).toEqual(expect.arrayContaining(['mode_online_no_gps', 'fallback_image']))
      expect(geofence.calculateDistance).not.toHaveBeenCalled()
    })

    it('verifies a correct meeting PIN and records the flag only', async () => {
      const result = await service.validateScan(studentUser, onlineEvidence({ pin: '83' }), false, new Date())

      expect(result.success).toBe(true)
      expect(result.pinVerified).toBe(true)
      expect(mockedVerifyPin).toHaveBeenCalledWith('83', PIN_HASH)
      expect(result.riskSignals).toContain('pin_verified')
    })

    it('rejects a wrong meeting PIN', async () => {
      mockedVerifyPin.mockResolvedValue(false)

      const result = await service.validateScan(studentUser, onlineEvidence({ pin: '84' }), false, new Date())

      expect(result.success).toBe(false)
      expect(result.reason).toBe('pin_incorrect')
      expect(result.pinVerified).toBe(false)
    })

    it('locks PIN attempts after the per-student limit', async () => {
      ;(redis.consumeRateLimit as jest.Mock).mockResolvedValue(false)

      const result = await service.validateScan(studentUser, onlineEvidence({ pin: '83' }), false, new Date())

      expect(result.success).toBe(false)
      expect(result.reason).toBe('pin_locked')
      expect(mockedVerifyPin).not.toHaveBeenCalled()
    })

    it('skips PIN verification entirely when the token does not require one', async () => {
      mockedVerify.mockReturnValue(onlinePayload({ pinRequired: false, pinHash: undefined }) as any)

      const result = await service.validateScan(studentUser, onlineEvidence({ pin: '83' }), false, new Date())

      expect(result.success).toBe(true)
      expect(mockedVerifyPin).not.toHaveBeenCalled()
      expect(result.riskSignals).toContain('pin_supplied_but_disabled')
      expect(result.pinVerified).toBeUndefined()
    })

    it('rejects an un-armed checkpoint', async () => {
      prisma.session.findUnique.mockResolvedValue(onlineSession({ startQrToken: null }))

      const result = await service.validateScan(studentUser, onlineEvidence(), false, new Date())

      expect(result.success).toBe(false)
      expect(result.reason).toBe('checkpoint_not_armed')
    })

    it('keeps a verified offline checkout when the class closed and nulled the armed token', async () => {
      // end()/the auto-end cron null the token columns after closing the class.
      mockedVerify.mockReturnValue(
        onlinePayload({ checkpoint: 'end', gracePeriodMinutes: 0, pinRequired: false, pinHash: undefined }),
      )
      const closed = onlineSession({
        isActive: false,
        endedAt: new Date(ISSUED_AT + 20 * 60_000),
        endQrToken: null,
      })
      redis.getJson.mockResolvedValue(closed)
      prisma.session.findUnique.mockResolvedValue(closed)

      const result = await service.validateScan(
        studentUser,
        onlineEvidence({ qrToken: 'end-token' }),
        true,
        new Date(ISSUED_AT + 25 * 60_000),
      )

      expect(result).toMatchObject({ success: true, status: 'disputed', reason: 'delayed_offline_sync' })
      expect(result.riskSignals).toContain('received_after_session_end')
    })

    it('still rejects an offline checkpoint that was never armed while the class is live', async () => {
      prisma.session.findUnique.mockResolvedValue(onlineSession({ startQrToken: null }))

      const result = await service.validateScan(studentUser, onlineEvidence(), true, new Date())

      expect(result.success).toBe(false)
      expect(result.reason).toBe('checkpoint_not_armed')
    })

    it('rejects an in-person token presented to an online session', async () => {
      mockedVerify.mockReturnValue(validPayload() as any)

      const result = await service.validateScan(studentUser, onlineEvidence(), false, new Date())

      expect(result.success).toBe(false)
      expect(result.reason).toBe('token_mismatch')
    })

    it('rejects end-of-class tokens carrying a grace period', async () => {
      mockedVerify.mockReturnValue(onlinePayload({ checkpoint: 'end', gracePeriodMinutes: 5 }) as any)
      prisma.session.findUnique.mockResolvedValue(
        onlineSession({ endQrToken: 'start-token', endTokenExpiresAt: new Date(ISSUED_AT + 90_000) }),
      )

      const result = await service.validateScan(studentUser, onlineEvidence(), false, new Date())

      expect(result.success).toBe(false)
      expect(result.reason).toBe('token_mismatch')
    })
  })
})
