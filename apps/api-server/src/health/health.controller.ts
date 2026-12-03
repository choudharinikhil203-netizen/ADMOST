import { Controller, Get, Optional, Res } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { Response } from 'express';
import { DatabaseService } from '../database/database.service';
import { Public } from '../auth/decorators/public.decorator';
import { MetricsService } from './metrics.service';

@ApiTags('Health')
@Controller()
export class HealthController {
  constructor(
    private db: DatabaseService,
    @Optional() private readonly metrics?: MetricsService,
  ) {}

  @Public()
  @Get('health')
  @ApiOperation({ summary: 'System health check' })
  async getHealth() {
    const memory = process.memoryUsage();
    const ledgerCheck = await this.db.verifyLedgerIntegrity();

    return {
      status: 'healthy',
      service: 'QORVYNTARA ADS API',
      version: '1.0.0',
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
      system: {
        nodeVersion: process.version,
        memoryRssMb: Math.round(memory.rss / 1024 / 1024),
        memoryHeapUsedMb: Math.round(memory.heapUsed / 1024 / 1024)
      },
      ledger: {
        integrityValid: ledgerCheck.valid,
        totalEntriesAudited: ledgerCheck.inspectedCount
      }
    };
  }

  @Public()
  @Get('api/v1/health')
  @ApiOperation({ summary: 'Versioned API health check' })
  async getV1Health() {
    return this.getHealth();
  }

  @Public()
  @Get('metrics')
  @ApiOperation({ summary: 'Prometheus-compatible operational metrics' })
  async getMetrics(@Res() response: Response) {
    const metricsService = this.metrics || new MetricsService();
    const metrics = await metricsService.renderPrometheusMetrics(this.db);
    response.type('text/plain; version=0.0.4; charset=utf-8').send(metrics);
  }
}
