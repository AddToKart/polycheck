import 'reflect-metadata'
import { plainToInstance } from 'class-transformer'
import { validate } from 'class-validator'
import { CreateSubjectDto } from './create-subject.dto'
import { UpdateSubjectDto } from './update-subject.dto'

const problems = async <T extends object>(type: new () => T, input: object) =>
  (await validate(plainToInstance(type, input), { whitelist: true, forbidNonWhitelisted: true })).map(
    (error) => error.property,
  )

describe('subject inputs', () => {
  it.each(['name', 'code'])('refuses a %s that is only spaces, on create and on edit', async (field) => {
    const create = { name: 'Networks', code: 'IT301', [field]: '    ' }
    expect(await problems(CreateSubjectDto, create)).toContain(field)
    expect(await problems(UpdateSubjectDto, { [field]: '    ' })).toContain(field)
  })

  it('trims a name, a code and a description before keeping them', () => {
    const dto = plainToInstance(CreateSubjectDto, { name: ' Networks ', code: ' IT301 ', description: ' Basics ' })
    expect([dto.name, dto.code, dto.description]).toEqual(['Networks', 'IT301', 'Basics'])
  })

  it('keeps the length limits', async () => {
    expect(await problems(CreateSubjectDto, { name: 'x'.repeat(201), code: 'IT301' })).toContain('name')
    expect(await problems(CreateSubjectDto, { name: 'Networks', code: 'x'.repeat(31) })).toContain('code')
    expect(
      await problems(CreateSubjectDto, { name: 'Networks', code: 'IT301', description: 'x'.repeat(2001) }),
    ).toContain('description')
    expect(await problems(CreateSubjectDto, { name: 'Networks', code: 'IT301' })).toEqual([])
  })
})
