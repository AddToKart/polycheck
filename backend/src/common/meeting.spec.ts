import { notifyOnlineClassLink } from './meeting'

const online = (overrides: Record<string, unknown> = {}) => ({
  id: 'sess-1',
  sectionId: 'sec-1',
  subjectName: 'Software Engineering',
  date: '2026-12-07',
  startTime: '09:00',
  endTime: '10:30',
  mode: 'online',
  meetingLink: 'https://meet.google.com/abc-defg-hij',
  onlinePlatform: 'Google Meet',
  endedAt: null,
  ...overrides,
})

describe('notifyOnlineClassLink', () => {
  const setup = () => {
    const prisma = {
      enrollment: { findMany: jest.fn().mockResolvedValue([{ studentId: 's-1' }, { studentId: 's-2' }]) },
    }
    const notifications = { notify: jest.fn().mockResolvedValue(undefined) }
    return { prisma, notifications, log: jest.fn() }
  }

  it('tells every enrolled student about one online class, linking to the class', async () => {
    const { prisma, notifications, log } = setup()
    const sent = await notifyOnlineClassLink(prisma as any, notifications, [online()], log)
    expect(sent).toBe(2)
    expect(notifications.notify).toHaveBeenCalledWith(
      's-1',
      expect.objectContaining({
        type: 'online_class_link',
        title: 'Online class link ready',
        link: '/student/subjects/sec-1/sessions/sess-1',
      }),
    )
  })

  it('sends one notice for a recurring schedule, not one per meeting', async () => {
    const { prisma, notifications, log } = setup()
    await notifyOnlineClassLink(
      prisma as any,
      notifications,
      [online(), online({ id: 'sess-2', date: '2026-12-14' })],
      log,
    )
    expect(notifications.notify).toHaveBeenCalledTimes(2)
    expect(notifications.notify.mock.calls[0][1].title).toBe('Online class links ready')
  })

  it('skips face-to-face classes, classes without a link, and ended classes', async () => {
    const { prisma, notifications, log } = setup()
    const sent = await notifyOnlineClassLink(
      prisma as any,
      notifications,
      [online({ mode: 'in_person' }), online({ meetingLink: null }), online({ endedAt: new Date() })],
      log,
    )
    expect(sent).toBe(0)
    expect(notifications.notify).not.toHaveBeenCalled()
  })

  it('never throws when sending fails', async () => {
    const { notifications, log } = setup()
    const prisma = { enrollment: { findMany: jest.fn().mockRejectedValue(new Error('db down')) } }
    await expect(notifyOnlineClassLink(prisma as any, notifications, [online()], log)).resolves.toBe(0)
    expect(log).toHaveBeenCalled()
  })
})
