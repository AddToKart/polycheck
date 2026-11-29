import { AI_SHEET_NOTICE_VERSION } from '@polycheck/shared'
import { AiProviderService, type AiFetch } from '../ai/ai-provider.service'
import { assertSheetImage, SheetReadingService } from './sheet-reading.service'

const TEACHER = { id: 'teacher-1', role: 'teacher' }
const JPEG = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]).toString('base64')}`
const TABLE = '{"headers":["Name","8/3"],"rows":[["Reyes, Ana","P"]],"studentRowCount":1}'

interface Sent {
  url: string
  authorization: string
  body: { model: string; temperature: number; tools?: unknown; messages: Array<{ role: string; content: unknown }> }
}

function reply(content: string, finish = 'stop') {
  const event = JSON.stringify({ choices: [{ delta: { content }, finish_reason: finish }] })
  return new Response(`data: ${event}\n\ndata: [DONE]\n\n`, { status: 200 })
}

function setup(
  options: {
    settings?: Record<string, string>
    booleans?: Record<string, boolean>
    chatKey?: string | null
    visionKey?: string | null
    replies?: Array<() => Response | Promise<Response>>
    used?: number
    limit?: number
  } = {},
) {
  const settings = options.settings ?? { ai_base_url: 'https://chat.example/v1', ai_vision_model: 'vision-1' }
  const booleans = options.booleans ?? { ai_sheet_reading_enabled: true }
  const sent: Sent[] = []
  let call = 0
  const fetchImpl: AiFetch = async (url, init) => {
    sent.push({
      url: String(url),
      authorization: (init?.headers as Record<string, string>).authorization,
      body: JSON.parse(String(init?.body)),
    })
    const next = options.replies?.[call] ?? (() => reply(TABLE))
    call += 1
    return next()
  }
  const prisma = {
    institutionSetting: {
      findUnique: jest.fn(async ({ where }: { where: { key: string } }) =>
        where.key in settings ? { value: settings[where.key] } : null,
      ),
    },
    auditLog: { create: jest.fn(async () => ({})) },
  }
  const settingsService = {
    getAiApiKey: jest.fn(async () => (options.chatKey === undefined ? 'chat-key-123' : options.chatKey)),
    getAiVisionApiKey: jest.fn(async () => options.visionKey ?? null),
    getBoolean: jest.fn(async (key: string, fallback = false) => (key in booleans ? booleans[key] : fallback)),
  }
  let count = options.used ?? 0
  const redis = {
    readRateLimit: jest.fn(async () => count),
    consumeRateLimit: jest.fn(async (_key: string, limit: number) => (count += 1) <= limit),
    releaseRateLimit: jest.fn(async () => {
      count -= 1
    }),
    acquireLock: jest.fn(async (): Promise<string | null> => 'lock'),
    releaseLock: jest.fn(async () => true),
  }
  const config = {
    get: jest.fn((key: string) => (key === 'AI_SHEET_PAGES_PER_DAY' ? options.limit : undefined)),
  }
  const provider = new AiProviderService(prisma as never, config as never, settingsService as never, fetchImpl)
  const service = new SheetReadingService(
    provider,
    settingsService as never,
    redis as never,
    prisma as never,
    config as never,
  )
  return { service, sent, redis, prisma, used: () => count }
}

const read = (service: SheetReadingService, noticeVersion = AI_SHEET_NOTICE_VERSION) =>
  service.readPage(TEACHER, 'section-1', { imageDataUrl: JPEG, pageNumber: 1, noticeVersion })

describe('SheetReadingService', () => {
  it('is off until an administrator turns it on, and sends nothing', async () => {
    const { service, sent } = setup({ booleans: {} })

    expect((await service.capabilities('teacher-1')).aiReading).toMatchObject({ enabled: false })
    await expect(read(service)).rejects.toThrow(/not turned on/)
    expect(sent).toEqual([])
  })

  it('stays off when all AI is off or no vision model is chosen', async () => {
    const allOff = setup({ booleans: { ai_sheet_reading_enabled: true, ai_assistant_enabled: false } })
    await expect(read(allOff.service)).rejects.toThrow(/turned the AI features off/)

    const noModel = setup({ settings: { ai_base_url: 'https://chat.example/v1', ai_model: 'chat-only' } })
    await expect(read(noModel.service)).rejects.toThrow(/not set up/)
    expect(noModel.sent).toEqual([])
  })

  it('never sends the assistant key to a different vision host', async () => {
    const settings = {
      ai_base_url: 'https://chat.example/v1',
      ai_vision_base_url: 'https://vision.example/v1',
      ai_vision_model: 'vision-1',
    }
    const withoutKey = setup({ settings })
    await expect(read(withoutKey.service)).rejects.toThrow(/not set up/)
    expect(withoutKey.sent).toEqual([])

    const withKey = setup({ settings, visionKey: 'vision-key-456' })
    await read(withKey.service)
    expect(withKey.sent.map((request) => [request.url, request.authorization])).toEqual([
      ['https://vision.example/v1/chat/completions', 'Bearer vision-key-456'],
      ['https://vision.example/v1/chat/completions', 'Bearer vision-key-456'],
    ])
    expect((await withKey.service.capabilities('teacher-1')).aiReading.provider).toBe('vision.example')
  })

  it('reads twice with no tools, sending only the rules and the picture', async () => {
    const { service, sent } = setup()

    const result = await read(service)

    expect(sent).toHaveLength(2)
    for (const request of sent) {
      expect(request.body.tools).toBeUndefined()
      expect(request.body.temperature).toBe(0)
      expect(request.body.messages.map((message) => message.role)).toEqual(['system', 'user'])
      expect(JSON.stringify(request.body.messages[1].content)).toContain(JPEG)
    }
    expect(result.table.rows).toEqual([
      ['Name', '8/3'],
      ['Reyes, Ana', 'P'],
    ])
    expect(result).toMatchObject({ model: 'vision-1', provider: 'chat.example', pagesUsedToday: 1 })
  })

  it('marks disagreement between the readings as unclear', async () => {
    const { service } = setup({ replies: [() => reply(TABLE), () => reply(TABLE.replace('"P"]]', '"A"]]'))] })

    const result = await read(service)

    expect(result.table.rows[1]).toEqual(['Reyes, Ana', '?'])
    expect(result.unclearCells).toEqual([{ row: 1, column: 1, readings: ['P', 'A'] }])
  })

  it('records counts for audit and never the picture or the names', async () => {
    const { service, prisma } = setup()
    await read(service)

    const written = JSON.stringify(prisma.auditLog.create.mock.calls)
    expect(written).toContain('attendance.import.page_read')
    expect(written).not.toContain('Reyes')
    expect(written).not.toContain('base64')
  })

  it.each([
    ['one reading fails', [() => reply(TABLE), () => new Response('nope', { status: 500 })], /may not read images/],
    ['the reply is cut off', [() => reply(TABLE, 'length')], /Crop it into two halves/],
    ['the reply is not a table', [() => reply('I cannot see images.')], /no table/],
  ])('gives the page back to the daily limit when %s', async (_name, replies, message) => {
    const { service, used } = setup({ replies })

    await expect(read(service)).rejects.toThrow(message)
    expect(used()).toBe(0)
  })

  it('stops at the daily limit without calling the AI service', async () => {
    const { service, sent, used } = setup({ used: 2, limit: 2 })

    await expect(read(service)).rejects.toThrow(/limit of 2/)
    expect(sent).toEqual([])
    expect(used()).toBe(2)
  })

  it('reads one page at a time for each professor', async () => {
    const { service, redis, sent } = setup()
    redis.acquireLock.mockResolvedValueOnce(null)

    await expect(read(service)).rejects.toThrow(/already being read/)
    expect(sent).toEqual([])
  })

  it('refuses an out-of-date notice', async () => {
    const { service, sent } = setup()
    await expect(read(service, '2020-01-01')).rejects.toThrow(/notice/)
    expect(sent).toEqual([])
  })
})

describe('assertSheetImage', () => {
  it('accepts a real JPEG and refuses other or disguised content', () => {
    expect(() => assertSheetImage(JPEG)).not.toThrow()
    expect(() => assertSheetImage('data:image/svg+xml;base64,PHN2Zy8+')).toThrow()
    expect(() => assertSheetImage(`data:image/png;base64,${JPEG.split(',')[1]}`)).toThrow(/claims to be/)
    expect(() => assertSheetImage('https://elsewhere.example/sheet.jpg')).toThrow()
    const huge = Buffer.alloc(2 * 1024 * 1024 + 10, 0xff).toString('base64')
    expect(() => assertSheetImage(`data:image/jpeg;base64,${huge}`)).toThrow(/too large/)
  })
})
