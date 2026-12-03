import { Module } from '@nestjs/common';
import { DatabaseModule } from './database/database.module';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { HealthModule } from './health/health.module';
import { AuditModule } from './audit/audit.module';
import { InventoryModule } from './inventory/inventory.module';
import { CampaignsModule } from './campaigns/campaigns.module';
import { AdserverModule } from './adserver/adserver.module';
import { EventsModule } from './events/events.module';
import { FraudModule } from './fraud/fraud.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { OpenRtbModule } from './openrtb/openrtb.module';
import { ProfilesModule } from './profiles/profiles.module';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ApiRateLimitGuard } from './security/api-rate-limit.guard';
import { SecurityModule } from './security/security.module';
import { MetricsInterceptor } from './health/metrics.service';
import { MediationModule } from './mediation/mediation.module';

@Module({
  imports: [
    DatabaseModule,
    AuditModule,
    AuthModule,
    UsersModule,
    HealthModule,
    InventoryModule,
    CampaignsModule,
    AdserverModule,
    EventsModule,
    FraudModule,
    AnalyticsModule,
    OpenRtbModule,
    ProfilesModule, // Phase 2: Advertiser & Publisher profiles, website registration
    SecurityModule,
    MediationModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: ApiRateLimitGuard },
    { provide: APP_INTERCEPTOR, useClass: MetricsInterceptor },
  ],
})
export class AppModule {}
