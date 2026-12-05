import { BadRequestException } from '@nestjs/common'
import { SettingsService } from './settings.service'
import { openSecret } from '../common/utils/secret-box'

const config = { get: jest.fn(() => 'a'.repeat(32)) }

describe('SettingsService', () => {
  beforeEach(() => {
    config.get.mockReset()
    config.get.mockReturnValue('a'.repeat(32))
  })

  it('lists institution settings ordered by key without the AI API key', async () => {
    const rows = [
      { key: 'institution_name', value: 'Polytechnic University', updatedBy: 'admin-1' },
      { key: 'default_qr_validity_minutes', value: '5', updatedBy: 'admin-1' },
    ]
    const prisma = { institutionSetting: { findMany: jest.fn().mockResolvedValue(rows) } }
    const service = new SettingsService(prisma as never, config as never)

    const result = await service.list()

    expect(prisma.institutionSetting.findMany).toHaveBeenCalledWith({
      where: { key: { notIn: ['ai_api_key', 'ai_vision_api_key', 'institution_logo'] } },
      orderBy: { key: 'asc' },
    })
    expect(result).toBe(rows)
  })

  describe('read exposure (BE-09)', () => {
    const rows = [
      { key: 'ai_base_url', value: 'https://ai.example/v1' },
      { key: 'ai_model', value: 'model-x' },
      { key: 'attendance_min_rate_percent', value: '75' },
      { key: 'allow_teacher_password_reset', value: 'true' },
      { key: 'default_geofence_radius_meters', value: '50' },
      { key: 'default_grace_period_minutes', value: '15' },
      { key: 'default_qr_validity_minutes', value: '5' },
      { key: 'institution_name', value: 'EPP' },
      { key: 'maintenance_message', value: 'Closed' },
      { key: 'maintenance_mode_enabled', value: 'true' },
      { key: 'maintenance_until', value: '2026-11-30T00:00:00.000Z' },
    ]

    function serviceWithRows() {
      const prisma = { institutionSetting: { findMany: jest.fn().mockResolvedValue(rows) } }
      return { prisma, service: new SettingsService(prisma as never, config as never) }
    }

    it('keeps the full administrative surface for institution super admins', async () => {
      const { prisma, service } = serviceWithRows()

      await service.list({ role: 'super_admin' })

      expect(prisma.institutionSetting.findMany).toHaveBeenCalledWith({
        where: { key: { notIn: ['ai_api_key', 'ai_vision_api_key', 'institution_logo'] } },
        orderBy: { key: 'asc' },
      })
    })

    it('keeps the full administrative surface for IT coordinators', async () => {
      const { prisma, service } = serviceWithRows()

      await service.list({ role: 'teacher', isItCoordinator: true })

      expect(prisma.institutionSetting.findMany).toHaveBeenCalledWith({
        where: { key: { notIn: ['ai_api_key', 'ai_vision_api_key', 'institution_logo'] } },
        orderBy: { key: 'asc' },
      })
    })

    it('gives plain teachers only the classroom defaults through a default-deny allowlist', async () => {
      const { prisma, service } = serviceWithRows()

      await service.list({ role: 'teacher' })

      // Default-deny: a plain teacher's read is an allowlist, so a future
      // administrative key cannot leak just because nobody added it to a
      // denylist.
      expect(prisma.institutionSetting.findMany).toHaveBeenCalledWith({
        where: {
          key: {
            in: [
              'default_geofence_radius_meters',
              'default_qr_validity_minutes',
              'default_grace_period_minutes',
              'default_online_checkpoint_minutes',
              'default_online_start_grace_minutes',
              'qr_timing_locked',
              'allow_code_entry',
              'attendance_edit_window_hours',
            ],
          },
        },
        orderBy: { key: 'asc' },
      })
    })

    it('gives plain teachers nothing when the actor carries no designation', async () => {
      const { prisma, service } = serviceWithRows()

      // `isItCoordinator` is the only teacher key; `undefined`/`false` must not
      // widen the read.
      await service.list({ role: 'teacher', isItCoordinator: false })
      expect(prisma.institutionSetting.findMany.mock.calls[0][0].where).toEqual({
        key: {
          in: [
            'default_geofence_radius_meters',
            'default_qr_validity_minutes',
            'default_grace_period_minutes',
            'default_online_checkpoint_minutes',
            'default_online_start_grace_minutes',
            'qr_timing_locked',
            'allow_code_entry',
            'attendance_edit_window_hours',
          ],
        },
      })
    })
  })

  it('validates and defaults the teacher student-provisioning flag', async () => {
    const prisma = {
      institutionSetting: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue({ key: 'allow_teacher_student_provisioning', value: 'true' }),
      },
    }
    const service = new SettingsService(prisma as never, config as never)

    await expect(service.getBoolean('allow_teacher_student_provisioning')).resolves.toBe(false)
    await service.set('allow_teacher_student_provisioning', 'true', 'admin-1')
    expect(prisma.institutionSetting.upsert).toHaveBeenCalledWith({
      where: { key: 'allow_teacher_student_provisioning' },
      create: { key: 'allow_teacher_student_provisioning', value: 'true', updatedBy: 'admin-1' },
      update: { value: 'true', updatedBy: 'admin-1' },
    })

    prisma.institutionSetting.findUnique.mockResolvedValue({ value: 'true' })
    await expect(service.getBoolean('allow_teacher_student_provisioning')).resolves.toBe(true)
    await expect(service.set('allow_teacher_student_provisioning', 'yes', 'admin-1')).rejects.toBeInstanceOf(
      BadRequestException,
    )
  })

  it('validates and round-trips the AI assistant availability switches', async () => {
    const stored = new Map<string, string>()
    const prisma = {
      institutionSetting: {
        findUnique: jest.fn(async ({ where }: { where: { key: string } }) =>
          stored.has(where.key) ? { value: stored.get(where.key) } : null,
        ),
        upsert: jest.fn(async ({ create }: { create: { key: string; value: string } }) => {
          stored.set(create.key, create.value)
          return create
        }),
      },
    }
    const service = new SettingsService(prisma as never, config as never)

    for (const key of [
      'ai_assistant_enabled',
      'ai_assistant_teacher_enabled',
      'ai_assistant_student_enabled',
    ] as const) {
      // Missing rows fall back to the caller default (enabled by default).
      await expect(service.getBoolean(key, true)).resolves.toBe(true)
      await service.set(key, 'false', 'admin-1')
      await expect(service.getBoolean(key, true)).resolves.toBe(false)
      await service.set(key, 'true', 'admin-1')
      await expect(service.getBoolean(key, true)).resolves.toBe(true)
      await expect(service.set(key, 'on', 'admin-1')).rejects.toBeInstanceOf(BadRequestException)
    }
  })

  it('reads integer settings with a fallback for missing or malformed rows', async () => {
    const prisma = {
      institutionSetting: {
        findUnique: jest
          .fn()
          .mockResolvedValueOnce({ value: '30' })
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ value: 'not-a-number' })
          .mockResolvedValueOnce({ value: ' 21 ' })
          .mockResolvedValueOnce({ value: '14days' }),
      },
    }
    const service = new SettingsService(prisma as never, config as never)

    await expect(service.getInteger('enrollment_code_expiry_days', 14)).resolves.toBe(30)
    await expect(service.getInteger('enrollment_code_expiry_days', 14)).resolves.toBe(14)
    await expect(service.getInteger('enrollment_code_expiry_days', 14)).resolves.toBe(14)
    await expect(service.getInteger('enrollment_code_expiry_days', 14)).resolves.toBe(21)
    await expect(service.getInteger('enrollment_code_expiry_days', 14)).resolves.toBe(14)
    expect(prisma.institutionSetting.findUnique).toHaveBeenCalledWith({
      where: { key: 'enrollment_code_expiry_days' },
      select: { value: true },
    })
  })

  it('upserts institution settings with the acting administrator', async () => {
    const upserted = { key: 'default_qr_validity_minutes', value: '5', updatedBy: 'admin-1' }
    const prisma = { institutionSetting: { upsert: jest.fn().mockResolvedValue(upserted) } }
    const service = new SettingsService(prisma as never, config as never)

    const result = await service.set('default_qr_validity_minutes', '05', 'admin-1')

    expect(prisma.institutionSetting.upsert).toHaveBeenCalledWith({
      where: { key: 'default_qr_validity_minutes' },
      create: { key: 'default_qr_validity_minutes', value: '5', updatedBy: 'admin-1' },
      update: { value: '5', updatedBy: 'admin-1' },
    })
    expect(result).toBe(upserted)
  })

  it('accepts an optional AI base URL and model', async () => {
    const prisma = { institutionSetting: { upsert: jest.fn().mockImplementation(async ({ create }) => create) } }
    const service = new SettingsService(prisma as never, config as never)

    await service.set('ai_base_url', 'https://opencode.ai/inference/go/openai/v1/', 'admin-1')
    expect(prisma.institutionSetting.upsert).toHaveBeenCalledWith({
      where: { key: 'ai_base_url' },
      create: { key: 'ai_base_url', value: 'https://opencode.ai/inference/go/openai/v1', updatedBy: 'admin-1' },
      update: { value: 'https://opencode.ai/inference/go/openai/v1', updatedBy: 'admin-1' },
    })
    await service.set('ai_model', 'deepseek-v4.1-flash', 'admin-1')

    await expect(service.set('ai_base_url', 'not-a-url', 'admin-1')).rejects.toBeInstanceOf(BadRequestException)
    await expect(service.set('ai_model', 'model with spaces', 'admin-1')).rejects.toBeInstanceOf(BadRequestException)
  })

  it('seals the AI API key at rest and decrypts it on read', async () => {
    let stored = ''
    const prisma = {
      institutionSetting: {
        upsert: jest.fn(async ({ create }) => {
          stored = create.value as string
          return create
        }),
        findUnique: jest.fn(async () => (stored ? { value: stored } : null)),
        deleteMany: jest.fn(async () => {
          stored = ''
          return { count: 1 }
        }),
      },
    }
    const service = new SettingsService(prisma as never, config as never)

    const result = await service.set('ai_api_key', 'sk-super-secret-value', 'admin-1')
    expect(result).toMatchObject({ key: 'ai_api_key', value: '' })
    expect(stored.startsWith('enc:v1:')).toBe(true)
    expect(stored).not.toContain('sk-super-secret-value')
    expect(openSecret(stored, 'a'.repeat(32))).toBe('sk-super-secret-value')
    await expect(service.getAiApiKey()).resolves.toBe('sk-super-secret-value')
    expect(JSON.stringify(prisma.institutionSetting.upsert.mock.calls)).not.toContain('sk-super-secret-value')

    await service.set('ai_api_key', '', 'admin-1')
    expect(prisma.institutionSetting.deleteMany).toHaveBeenCalledWith({ where: { key: 'ai_api_key' } })
    await expect(service.getAiApiKey()).resolves.toBeNull()
  })

  it('rejects malformed AI API keys', async () => {
    const prisma = { institutionSetting: { upsert: jest.fn(), deleteMany: jest.fn() } }
    const service = new SettingsService(prisma as never, config as never)

    await expect(service.set('ai_api_key', 'short', 'admin-1')).rejects.toBeInstanceOf(BadRequestException)
    await expect(service.set('ai_api_key', 'key with spaces in it', 'admin-1')).rejects.toBeInstanceOf(
      BadRequestException,
    )
    expect(prisma.institutionSetting.upsert).not.toHaveBeenCalled()
  })

  it('validates the delegated-governance switches and cooldown range', async () => {
    const stored = new Map<string, string>()
    const prisma = {
      institutionSetting: {
        findUnique: jest.fn(async ({ where }: { where: { key: string } }) =>
          stored.has(where.key) ? { value: stored.get(where.key) } : null,
        ),
        upsert: jest.fn(async ({ create }: { create: { key: string; value: string } }) => {
          stored.set(create.key, create.value)
          return create
        }),
      },
    }
    const service = new SettingsService(prisma as never, config as never)

    await expect(service.getTeacherDelegationPolicies()).resolves.toEqual({
      teacherPasswordReset: true,
      teacherEmergencyUnbind: true,
      deviceCooldownHours: 2,
    })

    await service.set('allow_teacher_password_reset', 'false', 'admin-1')
    await service.set('allow_teacher_emergency_device_unbind', 'false', 'admin-1')
    await service.set('device_cooldown_hours', '8', 'admin-1')
    await expect(service.getTeacherDelegationPolicies()).resolves.toEqual({
      teacherPasswordReset: false,
      teacherEmergencyUnbind: false,
      deviceCooldownHours: 8,
    })

    await expect(service.set('device_cooldown_hours', '0', 'admin-1')).rejects.toBeInstanceOf(BadRequestException)
    await expect(service.set('device_cooldown_hours', '25', 'admin-1')).rejects.toBeInstanceOf(BadRequestException)
    await expect(service.set('device_cooldown_hours', '2.5', 'admin-1')).rejects.toBeInstanceOf(BadRequestException)
    await expect(service.set('allow_teacher_password_reset', 'yes', 'admin-1')).rejects.toBeInstanceOf(
      BadRequestException,
    )
  })

  it('clamps a hand-edited cooldown row into the documented range', async () => {
    const prisma = {
      institutionSetting: {
        findUnique: jest.fn(async ({ where }: { where: { key: string } }) => {
          if (where.key === 'device_cooldown_hours') return { value: '96' }
          if (where.key === 'allow_teacher_password_reset') return { value: 'true' }
          if (where.key === 'allow_teacher_emergency_device_unbind') return { value: 'false' }
          return null
        }),
      },
    }
    const service = new SettingsService(prisma as never, config as never)

    await expect(service.getTeacherDelegationPolicies()).resolves.toEqual({
      teacherPasswordReset: true,
      teacherEmergencyUnbind: false,
      deviceCooldownHours: 24,
    })
  })

  it.each([
    ['unknown_setting', '1'],
    ['default_qr_validity_minutes', '16'],
    ['default_geofence_radius_meters', '9'],
    ['default_grace_period_minutes', '-1'],
    ['enrollment_code_expiry_days', '91'],
    ['device_cooldown_hours', '0'],
    ['device_cooldown_hours', '25'],
  ])('rejects unsupported or out-of-range values: %s=%s', async (key, value) => {
    const prisma = { institutionSetting: { upsert: jest.fn() } }
    const service = new SettingsService(prisma as never, config as never)

    await expect(service.set(key, value, 'admin-1')).rejects.toBeInstanceOf(BadRequestException)
    expect(prisma.institutionSetting.upsert).not.toHaveBeenCalled()
  })
})
