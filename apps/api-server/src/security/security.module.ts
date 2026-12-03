import { Global, Module } from '@nestjs/common';
import { RateLimitService } from './rate-limit.service';
import { TrustedGeoService } from './trusted-geo.service';

@Global()
@Module({
  providers: [RateLimitService, TrustedGeoService],
  exports: [RateLimitService, TrustedGeoService],
})
export class SecurityModule {}
