import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { AdserverService } from '../adserver/adserver.service';
import { AdFormat, AppStatus } from '@admost/shared-types';

export interface OpenRtbBidRequest {
  id: string;
  imp: Array<{
    id: string;
    banner?: { w?: number; h?: number; pos?: number };
    video?: { w?: number; h?: number; mimes?: string[]; minduration?: number; maxduration?: number; protocols?: number[] };
    bidfloor?: number;
    bidfloorcur?: string;
    tagid?: string;
  }>;
  app?: {
    id?: string;
    name?: string;
    bundle?: string;
    domain?: string;
    publisher?: { id: string; name?: string };
  };
  device?: {
    ip?: string;
    ua?: string;
    geo?: { country?: string };
    make?: string;
    model?: string;
    os?: string;
    osv?: string;
    devicetype?: number;
  };
  user?: {
    id?: string;
    consent?: string;
  };
  bcat?: string[];
  badv?: string[];
  tmax?: number;
}

export interface OpenRtbBidResponse {
  id: string;
  bidid?: string;
  cur: string;
  seatbid: Array<{
    bid: Array<{
      id: string;
      impid: string;
      price: number;
      adid?: string;
      nurl?: string;
      burl?: string;
      adm?: string;
      adomain?: string[];
      iurl?: string;
      cid?: string;
      crid?: string;
      w?: number;
      h?: number;
    }>;
    seat?: string;
  }>;
  nbr?: number; // No-bid reason code
}

@Injectable()
export class OpenRtbService {
  constructor(
    private db: DatabaseService,
    private adserverService: AdserverService
  ) {}

  /**
   * Processes an incoming IAB OpenRTB 2.6 Bid Request
   */
  async processOpenRtbBid(req: OpenRtbBidRequest): Promise<OpenRtbBidResponse> {
    if (!req.imp || req.imp.length === 0) {
      return { id: req.id, cur: 'USD', seatbid: [], nbr: 2 }; // Invalid Request
    }

    const imp = req.imp[0];
    const adFormat = imp.video ? AdFormat.REWARDED : AdFormat.BANNER;
    const appId = req.app?.id || '';
    const adUnitId = imp.tagid || '';

    // Route request through internal auction delivery engine
    const result = await this.adserverService.processAdRequest({
      appId,
      adUnitId,
      format: adFormat,
      device: {
        ip: req.device?.ip,
        userAgent: req.device?.ua,
        // No trusted edge geolocation provider is configured; do not trust a
        // country asserted by an unauthenticated exchange request.
        country: 'ZZ',
        deviceMake: req.device?.make,
        deviceModel: req.device?.model,
        osVersion: req.device?.osv
      }
    });

    if (!result.success || !result.creative) {
      return { id: req.id, cur: 'USD', seatbid: [], nbr: 1 }; // No Fill
    }

    const creative = result.creative;
    const clearingPrice = result.effectiveCpm || 0.50;
    const clickUrl = this.safeHttpUrl(result.tracking.clickUrl);
    const assetUrl = this.safeHttpUrl(creative.assetUrl);
    if (!clickUrl || !assetUrl) {
      return { id: req.id, cur: 'USD', seatbid: [], nbr: 1 };
    }
    const width = this.safeDimension(creative.width, 320);
    const height = this.safeDimension(creative.height, 50);
    const adm = `<a href="${this.escapeHtmlAttribute(clickUrl)}" target="_blank" rel="noopener sponsored"><img src="${this.escapeHtmlAttribute(assetUrl)}" width="${width}" height="${height}" alt="${this.escapeHtmlAttribute(creative.title)}"/></a>`;

    return {
      id: req.id,
      bidid: result.bidId || `bid_${Date.now()}`,
      cur: 'USD',
      seatbid: [
        {
          seat: 'admost_marketplace',
          bid: [
            {
              id: result.adId || `ad_${Date.now()}`,
              impid: imp.id,
              price: Number(clearingPrice.toFixed(4)),
              adid: creative.id,
              nurl: result.tracking.impressionUrl,
              adm,
              crid: creative.id,
              w: creative.width || 320,
              h: creative.height || 50
            }
          ]
        }
      ]
    };
  }

  private escapeHtmlAttribute(value: string): string {
    return value.replace(/[&<>"']/g, character => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    })[character]!);
  }

  private safeHttpUrl(value: string): string | null {
    try {
      const url = new URL(value);
      return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null;
    } catch {
      return null;
    }
  }

  private safeDimension(value: number | undefined, fallback: number): number {
    return Number.isFinite(value) && value! > 0 ? Math.floor(value!) : fallback;
  }

  /**
   * Generates IAB compliant app-ads.txt content for publishers
   */
  async generateAppAdsTxt(publisherId: string): Promise<string> {
    return `# ADMOST Global Advertising Network - app-ads.txt
# Place this file at the root of your developer website domain
admost.network, ${publisherId}, DIRECT, f08c47fec0942fa0
`;
  }

  /**
   * Generates IAB TechLab sellers.json specification
   */
  async generateSellersJson(): Promise<any> {
    const publishers = await this.db.listUsers('PUBLISHER' as any);

    return {
      seller_network: 'admost.network',
      version: '1.0',
      identifiers: [
        {
          name: 'TAG-ID',
          value: 'f08c47fec0942fa0'
        }
      ],
      sellers: publishers.map(p => ({
        seller_id: p.id,
        name: p.companyName || p.fullName,
        seller_type: 'PUBLISHER',
        domain: p.websiteUrl || 'admost.network',
        is_passthrough: false
      }))
    };
  }
}
