import { ConfigModule } from '@nestjs/config'
import { EventEmitterModule } from '@nestjs/event-emitter'
import { Test } from '@nestjs/testing'
import { InfrastructureModule } from '../infrastructure/infrastructure.module'
import { RedisService } from '../infrastructure/redis.service'
import { PrismaModule } from '../prisma/prisma.module'
import { PrismaService } from '../prisma/prisma.service'
import { RoomsService } from '../rooms/rooms.service'
import { SettingsService } from '../settings/settings.service'
import { EnrollmentImportService } from './enrollment-import.service'
import { SectionsService } from './sections.service'
import { SectionsModule } from './sections.module'

/**
 * Unit specs construct each service by hand, which cannot catch a missing
 * `imports:` entry in the module graph — that only explodes when Nest boots
 * (the production boot failure: SectionsService injects RoomsService that
 * SectionsModule never imported). Compiling the real module with only leaf
 * dependencies stubbed validates the wiring exactly like boot does.
 */
describe('SectionsModule wiring', () => {
  it('resolves every provider, including the RoomsService import', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true }),
        EventEmitterModule.forRoot(),
        PrismaModule,
        InfrastructureModule,
        SectionsModule,
      ],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      // The rooms module reaches the notifications service, which needs the (global) Redis service.
      .overrideProvider(RedisService)
      .useValue({})
      .compile()

    expect(moduleRef.get(SectionsService)).toBeInstanceOf(SectionsService)
    expect(moduleRef.get(EnrollmentImportService)).toBeInstanceOf(EnrollmentImportService)
    expect(moduleRef.get(SettingsService)).toBeInstanceOf(SettingsService)
    expect(moduleRef.get(RoomsService)).toBeInstanceOf(RoomsService)
  })
})
