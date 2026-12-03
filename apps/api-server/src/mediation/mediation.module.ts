import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { MediationController } from './mediation.controller';
import { MediationService } from './mediation.service';

@Module({
  imports: [AuthModule],
  controllers: [MediationController],
  providers: [MediationService],
  exports: [MediationService],
})
export class MediationModule {}
