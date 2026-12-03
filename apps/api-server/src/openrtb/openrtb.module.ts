import { Module } from '@nestjs/common';
import { OpenRtbService } from './openrtb.service';
import { OpenRtbController } from './openrtb.controller';
import { DatabaseModule } from '../database/database.module';
import { AdserverModule } from '../adserver/adserver.module';

@Module({
  imports: [DatabaseModule, AdserverModule],
  controllers: [OpenRtbController],
  providers: [OpenRtbService],
  exports: [OpenRtbService]
})
export class OpenRtbModule {}
