import { Injectable, CanActivate, ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { CryptoUtil } from '../../common/utils/crypto.util';
import { API_KEY_HEADER } from '../../common/constants';

@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(private db: DatabaseService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const apiKey = request.headers[API_KEY_HEADER] as string;

    if (!apiKey) {
      throw new UnauthorizedException(`Missing required ${API_KEY_HEADER} header`);
    }

    const keyHash = CryptoUtil.sha256(apiKey);
    const keyRecord = await this.db.findApiKeyByHash(keyHash);

    if (!keyRecord || !keyRecord.isActive) {
      throw new UnauthorizedException('Invalid or revoked API Key');
    }

    if (keyRecord.expiresAt && new Date(keyRecord.expiresAt) < new Date()) {
      throw new UnauthorizedException('API Key has expired');
    }

    // Attach user and apiKey context to request
    const user = await this.db.findUserById(keyRecord.userId);
    if (!user || !user.isActive) {
      throw new UnauthorizedException('Associated account is inactive');
    }

    await this.db.markApiKeyUsed(keyRecord.id);

    request.apiKey = keyRecord;
    request.user = {
      sub: user.id,
      email: user.email,
      role: user.role,
      verificationStatus: user.verificationStatus,
      mfaAuthenticated: false
    };

    return true;
  }
}
