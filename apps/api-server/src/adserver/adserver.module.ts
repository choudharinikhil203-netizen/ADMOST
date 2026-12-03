import { Module } from '@nestjs/common';
import { AdserverService } from './adserver.service';
import { AdserverController } from './adserver.controller';
import { DatabaseModule } from '../database/database.module';
import { SecurityModule } from '../security/security.module';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [DatabaseModule, SecurityModule, AuthModule],
  controllers: [AdserverController],
  providers: [AdserverService],
  exports: [AdserverService]
})
export class AdserverModule {}
