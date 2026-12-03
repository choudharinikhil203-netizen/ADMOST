import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';

@Injectable()
export class AuditService {
  constructor(private db: DatabaseService) {}

  async listRecentEvents(limit = 100) {
    const safeLimit = Number.isFinite(limit) ? Math.min(200, Math.max(1, Math.floor(limit))) : 100;
    return this.db.listAuditLogs(safeLimit);
  }

  async recordSecurityEvent(params: {
    actorId?: string;
    actorEmail?: string;
    action: string;
    resourceType: string;
    resourceId: string;
    ipAddress?: string;
    userAgent?: string;
    changes?: Record<string, any>;
  }) {
    return this.db.logAuditEvent(params);
  }
}
