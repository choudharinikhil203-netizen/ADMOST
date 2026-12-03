import { Module } from '@nestjs/common';
import { ProfilesController } from './profiles.controller';
import { AdvertiserProfileService } from './advertiser-profile.service';
import { PublisherProfileService } from './publisher-profile.service';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [AuthModule],
  controllers: [ProfilesController],
  providers: [AdvertiserProfileService, PublisherProfileService],
  exports: [AdvertiserProfileService, PublisherProfileService],
})
export class ProfilesModule {}
