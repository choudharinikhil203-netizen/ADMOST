import { CryptoUtil } from '../common/utils/crypto.util';
import { TrustedGeoService } from './trusted-geo.service';

describe('TrustedGeoService', () => {
  const originalSecret = process.env.EDGE_GEO_HEADER_SECRET;

  afterEach(() => {
    if (originalSecret === undefined) delete process.env.EDGE_GEO_HEADER_SECRET;
    else process.env.EDGE_GEO_HEADER_SECRET = originalSecret;
  });

  it('accepts a country only when signed by the trusted edge secret', () => {
    const secret = 'geo-secret-that-is-long-enough-for-trusted-edge';
    process.env.EDGE_GEO_HEADER_SECRET = secret;
    const service = new TrustedGeoService();
    expect(service.resolveCountry({
      'x-qorvyntara-geo-country': 'IN',
      'x-qorvyntara-geo-signature': CryptoUtil.hmacSha256('IN', secret),
    })).toBe('IN');
  });

  it('rejects spoofed or unsigned country headers', () => {
    process.env.EDGE_GEO_HEADER_SECRET = 'geo-secret-that-is-long-enough-for-trusted-edge';
    expect(new TrustedGeoService().resolveCountry({ 'x-qorvyntara-geo-country': 'US' })).toBe('ZZ');
  });
});
