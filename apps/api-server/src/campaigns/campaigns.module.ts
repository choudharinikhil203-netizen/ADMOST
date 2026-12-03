import { Module } from '@nestjs/common';
import { CampaignsService } from './campaigns.service';
import { CampaignsController } from './campaigns.controller';
import { AuthModule } from '../auth/auth.module';
import { CreativeAssetsController } from './creative-assets.controller';
import { CreativeStorageService } from './creative-storage.service';

@Module({
  imports: [AuthModule],
  controllers: [CampaignsController, CreativeAssetsController],
  providers: [CampaignsService, CreativeStorageService],
  exports: [CampaignsService]
})
export class CampaignsModule {}
