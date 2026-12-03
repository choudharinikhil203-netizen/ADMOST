import { CryptoUtil } from './crypto.util';

describe('CryptoUtil', () => {
  it('should compute valid SHA-256 hash', () => {
    const hash = CryptoUtil.sha256('admost_test_string');
    expect(hash).toHaveLength(64);
    expect(CryptoUtil.sha256('admost_test_string')).toBe(hash);
    expect(CryptoUtil.sha256('different_string')).not.toBe(hash);
  });

  it('should compute and verify HMAC-SHA256 signatures safely', () => {
    const secret = 'super_secret_signing_key_32bytes';
    const payload = JSON.stringify({ adId: 'ad_123', price: 1.5 });
    const signature = CryptoUtil.hmacSha256(payload, secret);

    expect(CryptoUtil.verifyHmac(payload, signature, secret)).toBe(true);
    expect(CryptoUtil.verifyHmac(payload + '_tampered', signature, secret)).toBe(false);
    expect(CryptoUtil.verifyHmac(payload, signature, 'wrong_secret')).toBe(false);
  });

  it('should generate properly formatted API keys with correct prefixes', () => {
    const pubKey = CryptoUtil.generateApiKey('adm_pub');
    expect(pubKey.rawKey.startsWith('adm_pub_')).toBe(true);
    expect(pubKey.keyPrefix.startsWith('adm_pub_')).toBe(true);
    expect(pubKey.keyHash).toBe(CryptoUtil.sha256(pubKey.rawKey));

    const advKey = CryptoUtil.generateApiKey('adm_adv');
    expect(advKey.rawKey.startsWith('adm_adv_')).toBe(true);

    const secKey = CryptoUtil.generateApiKey('adm_sec');
    expect(secKey.rawKey.startsWith('adm_sec_')).toBe(true);
  });

  it('should compute reproducible ledger entry hashes', () => {
    const prevHash = '0000000000000000000000000000000000000000000000000000000000000000';
    const txId = 'tx-123';
    const accId = 'acc-456';
    const amount = 100.00;
    const type = 'CREDIT';
    const refId = 'dep-789';
    const date = '2026-11-13T12:00:00.000Z';

    const hash1 = CryptoUtil.computeLedgerHash(prevHash, txId, accId, amount, type, refId, date);
    const hash2 = CryptoUtil.computeLedgerHash(prevHash, txId, accId, amount, type, refId, date);

    expect(hash1).toBe(hash2);
    expect(hash1).toHaveLength(64);

    // Tampering any field produces a different hash
    const tampered = CryptoUtil.computeLedgerHash(prevHash, txId, accId, 100.01, type, refId, date);
    expect(tampered).not.toBe(hash1);
  });
});
