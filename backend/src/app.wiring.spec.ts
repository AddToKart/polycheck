import { Test } from '@nestjs/testing'
import { AppModule } from './app.module'
import { PrismaService } from './prisma/prisma.service'

/**
 * Boot-graph validation: unit specs construct services by hand, so a missing
 * `imports:` entry in any feature module is invisible to them and only kills
 * the app when Nest actually wires the graph (the 2026-11-30 production boot
 * failure). Compiling the whole AppModule with external connections stubbed
 * reproduces boot-time resolution for every module in the app.
 */
describe('AppModule wiring', () => {
  it('resolves the dependency graph of every feature module', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue({})
      .compile()

    expect(moduleRef).toBeDefined()
  })
})
