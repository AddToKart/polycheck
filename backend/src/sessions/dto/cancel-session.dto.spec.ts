import 'reflect-metadata'
import { plainToInstance } from 'class-transformer'
import { validate } from 'class-validator'
import { CancelSessionDto } from './cancel-session.dto'

const check = async (reason: unknown) => validate(plainToInstance(CancelSessionDto, { reason }))

describe('CancelSessionDto', () => {
  it('accepts a real reason, trimmed', async () => {
    const dto = plainToInstance(CancelSessionDto, { reason: '  Professor is sick  ' })
    expect(dto.reason).toBe('Professor is sick')
    expect(await validate(dto)).toHaveLength(0)
  })

  it.each([
    ['empty', ''],
    ['only spaces', '      '],
    ['too short', 'no'],
    ['missing', undefined],
    ['not text', 12345],
  ])('refuses a reason that is %s', async (_label, reason) => {
    expect((await check(reason)).length).toBeGreaterThan(0)
  })

  it('refuses a reason longer than 300 characters', async () => {
    expect((await check('x'.repeat(301))).length).toBeGreaterThan(0)
    expect(await check('x'.repeat(300))).toHaveLength(0)
  })
})
