import * as crypto from 'crypto';

export class CryptoUtil {
  /**
   * Generates a SHA-256 hash of a string
   */
  static sha256(data: string): string {
    return crypto.createHash('sha256').update(data).digest('hex');
  }

  /**
   * Generates an HMAC-SHA256 signature for ad tracking tokens
   */
  static hmacSha256(payload: string, secret: string): string {
    return crypto.createHmac('sha256', secret).update(payload).digest('hex');
  }

  /**
   * Verifies an HMAC signature using timing-safe comparison to prevent timing attacks
   */
  static verifyHmac(payload: string, signature: string, secret: string): boolean {
    const expected = this.hmacSha256(payload, secret);
    try {
      return crypto.timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(expected, 'hex'));
    } catch {
      return false;
    }
  }

  /**
   * Generates a cryptographically secure random token/key with specified prefix
   */
  static generateApiKey(prefix: 'adm_pub' | 'adm_adv' | 'adm_sec'): { rawKey: string; keyPrefix: string; keyHash: string } {
    const randomBytes = crypto.randomBytes(24).toString('hex');
    const rawKey = `${prefix}_${randomBytes}`;
    const keyPrefix = rawKey.substring(0, 14); // e.g. "adm_pub_a1b2c3"
    const keyHash = this.sha256(rawKey);
    return { rawKey, keyPrefix, keyHash };
  }

  /**
   * Computes the SHA-256 hash for an immutable ledger block entry in the hash chain
   */
  static computeLedgerHash(
    previousHash: string,
    transactionId: string,
    accountId: string,
    amount: number,
    entryType: string,
    referenceId: string,
    createdAt: string
  ): string {
    const canonicalString = `${previousHash}|${transactionId}|${accountId}|${amount.toFixed(4)}|${entryType}|${referenceId}|${createdAt}`;
    return this.sha256(canonicalString);
  }

  /**
   * Generates a cryptographically secure random UUID or nonce
   */
  static generateNonce(): string {
    return crypto.randomBytes(16).toString('hex');
  }

  /**
   * Hashes client IP addresses for privacy compliance (GDPR/DPDP)
   */
  static hashIpAddress(ip: string, salt: string): string {
    return crypto.createHmac('sha256', salt).update(ip).digest('hex').substring(0, 32);
  }
}
