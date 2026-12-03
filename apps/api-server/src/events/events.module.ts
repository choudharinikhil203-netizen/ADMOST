import { Module } from '@nestjs/common';
import { EventsService } from './events.service';
import { EventsController } from './events.controller';
import { AdserverModule } from '../adserver/adserver.module';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../database/database.module';
import { FraudModule } from '../fraud/fraud.module';

@Module({
  imports: [DatabaseModule, AdserverModule, AuthModule, FraudModule],
  controllers: [EventsController],
  providers: [EventsService],
  exports: [EventsService]
})
export class EventsModule {}
