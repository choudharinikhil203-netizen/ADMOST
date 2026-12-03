import { AuditService } from './audit.service';

describe('AuditService recent event limit', () => {
  it('clamps requested audit history to a safe range', async () => {
    const listAuditLogs = jest.fn().mockResolvedValue([]);
    const service = new AuditService({ listAuditLogs } as any);

    await service.listRecentEvents(500);
    expect(listAuditLogs).toHaveBeenLastCalledWith(200);

    await service.listRecentEvents(-5);
    expect(listAuditLogs).toHaveBeenLastCalledWith(1);

    await service.listRecentEvents(Number.NaN);
    expect(listAuditLogs).toHaveBeenLastCalledWith(100);
  });
});
