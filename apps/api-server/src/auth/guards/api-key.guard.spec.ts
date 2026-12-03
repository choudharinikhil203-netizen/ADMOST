import { ExecutionContext } from '@nestjs/common';
import { ApiKeyGuard } from './api-key.guard';
import { CryptoUtil } from '../../common/utils/crypto.util';

describe('ApiKeyGuard', () => {
  it('records successful API key use before authorizing the request', async () => {
    const key = 'adm_pub_test_key';
    const record = {
      id: 'key-1', userId: 'publisher-1', keyHash: CryptoUtil.sha256(key), isActive: true,
      keyPrefix: 'adm_pub', name: 'Test key', permissions: ['read'], createdAt: new Date().toISOString(),
    };
    const db = {
      findApiKeyByHash: jest.fn().mockResolvedValue(record),
      findUserById: jest.fn().mockResolvedValue({
        id: 'publisher-1', email: 'publisher@test.com', role: 'PUBLISHER', isActive: true, verificationStatus: 'VERIFIED',
      }),
      markApiKeyUsed: jest.fn().mockResolvedValue(undefined),
    };
    const request: any = { headers: { 'x-api-key': key } };
    const context = {
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;

    await expect(new ApiKeyGuard(db as any).canActivate(context)).resolves.toBe(true);
    expect(db.markApiKeyUsed).toHaveBeenCalledWith(record.id);
    expect(request.user.sub).toBe('publisher-1');
  });
});
