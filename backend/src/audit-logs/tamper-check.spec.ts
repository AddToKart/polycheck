import { lastCheck, resultFromMetadata } from './tamper-check'

describe('tamper check history', () => {
  const at = new Date('2026-12-04T02:00:00.000Z')

  it('reads a full row back as written', () => {
    const result = resultFromMetadata(
      {
        status: 'broken',
        verified: false,
        recordsChecked: 4,
        sessionsChecked: 2,
        brokenAt: { sessionId: 's', recordId: 'r', reason: 'link_mismatch' },
      },
      at,
    )
    expect(result).toEqual(
      expect.objectContaining({
        status: 'broken',
        recordsChecked: 4,
        checkedAt: at.toISOString(),
        brokenAt: expect.objectContaining({ reason: 'link_mismatch' }),
      }),
    )
  })

  it('reads rows written before the status existed without calling "nothing to check" tampering', () => {
    expect(resultFromMetadata({ verified: true, recordsChecked: 9, sessionsChecked: 2 }, at).status).toBe('verified')
    expect(resultFromMetadata({ verified: false, recordsChecked: 0, sessionsChecked: 0 }, at).status).toBe(
      'insufficient_data',
    )
    expect(resultFromMetadata({ verified: false, recordsChecked: 5, sessionsChecked: 1 }, at).status).toBe('broken')
    expect(resultFromMetadata(null, at).status).toBe('insufficient_data')
  })

  it('returns the latest run with the name of who ran it, or null when none ran', async () => {
    const db = {
      auditLog: {
        findFirst: jest.fn().mockResolvedValue({
          createdAt: at,
          actorId: 'admin-1',
          actorRole: 'super_admin',
          metadata: { status: 'verified', verified: true, recordsChecked: 3, sessionsChecked: 1 },
        }),
      },
      user: { findUnique: jest.fn().mockResolvedValue({ fullName: 'Ana Cruz' }) },
    }
    await expect(lastCheck(db as never)).resolves.toEqual({
      checkedAt: at.toISOString(),
      checkedBy: { id: 'admin-1', name: 'Ana Cruz', role: 'super_admin' },
      result: expect.objectContaining({ status: 'verified', recordsChecked: 3 }),
    })
    expect(db.auditLog.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { action: 'ledger.verified' } }),
    )

    db.auditLog.findFirst.mockResolvedValue(null)
    await expect(lastCheck(db as never)).resolves.toBeNull()
  })
})
