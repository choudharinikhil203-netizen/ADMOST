import { Injectable } from '@nestjs/common';
import { IncomingHttpHeaders } from 'http';
import { loadConfiguration } from '../config/configuration';
import { CryptoUtil } from '../common/utils/crypto.util';

@Injectable()
export class TrustedGeoService {
  private readonly config = loadConfiguration();

  resolveCountry(headers: IncomingHttpHeaders): string {
    const country = this.getHeader(headers, 'x-qorvyntara-geo-country').toUpperCase();
    const signature = this.getHeader(headers, 'x-qorvyntara-geo-signature');
    if (!this.config.edgeGeoHeaderSecret || !/^[A-Z]{2}$/.test(country)) return 'ZZ';
    return CryptoUtil.verifyHmac(country, signature, this.config.edgeGeoHeaderSecret) ? country : 'ZZ';
  }

  private getHeader(headers: IncomingHttpHeaders, name: string): string {
    const value = headers[name];
    return Array.isArray(value) ? value[0] || '' : value || '';
  }
}
