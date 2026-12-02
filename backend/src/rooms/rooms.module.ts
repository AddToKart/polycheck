import { Module } from '@nestjs/common'
import { NotificationsModule } from '../notifications/notifications.module'
import { RoomsController } from './rooms.controller'
import { RoomsService } from './rooms.service'
import { RoomSwapsController } from './room-swaps.controller'
import { RoomSwapsService } from './room-swaps.service'

@Module({
  imports: [NotificationsModule],
  controllers: [RoomsController, RoomSwapsController],
  providers: [RoomsService, RoomSwapsService],
  exports: [RoomsService],
})
export class RoomsModule {}
