import {
  Controller,
  Post,
  Get,
  Body,
  Query,
  Req,
  Res,
  HttpCode,
  HttpStatus,
  UseGuards
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse as SwaggerResponse } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { AdserverService } from './adserver.service';
import { AdRequestDto } from './dto/ad-request.dto';
import { Public } from '../auth/decorators/public.decorator';
import { AdFormat } from '@admost/shared-types';
import { ApiKeyGuard } from '../auth/guards/api-key.guard';
import { TrustedGeoService } from '../security/trusted-geo.service';
import { Optional } from '@nestjs/common';

function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&apos;',
  })[character]!);
}

function safeHttpUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

@ApiTags('Ad Server & Delivery')
@Controller('api/v1/ad')
export class AdserverController {
  constructor(
    private readonly adserverService: AdserverService,
    @Optional() private readonly trustedGeo?: TrustedGeoService,
  ) {}

  @Public()
  @Post('request')
  @UseGuards(ApiKeyGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Request an advertisement placement (Banner, Interstitial, Rewarded, Native)' })
  @SwaggerResponse({ status: 200, description: 'Returns winning creative with signed event tokens, or clean no-fill' })
  async requestAd(@Body() dto: AdRequestDto, @Req() request: Request) {
    const adRequest = {
      ...dto,
      // Client-supplied country is not a trusted geolocation signal.
      device: { ...dto.device, ip: request.ip, country: this.trustedGeo?.resolveCountry(request.headers) || undefined }
    };
    const publisherId = (request as any).user?.sub as string | undefined;
    return publisherId
      ? this.adserverService.processAdRequest(adRequest, request.headers.origin, publisherId)
      : this.adserverService.processAdRequest(adRequest, request.headers.origin);
  }

  @Public()
  @Get('vast')
  @UseGuards(ApiKeyGuard)
  @ApiOperation({ summary: 'VAST 4.2 XML video tag for rewarded video ads' })
  async getVastXml(
    @Query('appId') appId: string,
    @Query('adUnitId') adUnitId: string,
    @Query('testMode') testMode: string,
    @Res() res: Response,
    @Req() request: Request
  ) {
    const adRequest = {
      appId,
      adUnitId,
      format: AdFormat.REWARDED,
      testMode: testMode === 'true',
      device: { ip: request.ip, country: this.trustedGeo?.resolveCountry(request.headers) || undefined }
    };
    const publisherId = (request as any).user?.sub as string | undefined;
    const adResponse = publisherId
      ? await this.adserverService.processAdRequest(adRequest, request.headers.origin, publisherId)
      : await this.adserverService.processAdRequest(adRequest, request.headers.origin);

    if (!adResponse.success || !adResponse.creative) {
      res.setHeader('Content-Type', 'application/xml');
      return res.status(200).send('<VAST version="4.2"></VAST>');
    }

    const creative = adResponse.creative;
    const tracking = adResponse.tracking;
    const assetUrl = safeHttpUrl(creative.assetUrl);
    const impressionUrl = safeHttpUrl(tracking.impressionUrl);
    const clickUrl = safeHttpUrl(tracking.clickUrl);
    if (!assetUrl || !impressionUrl || !clickUrl) {
      res.setHeader('Content-Type', 'application/xml');
      return res.status(200).send('<VAST version="4.2"></VAST>');
    }
    const duration = Math.max(0, Math.floor(creative.videoDuration || 0));
    const durationText = `${String(Math.floor(duration / 3600)).padStart(2, '0')}:${String(Math.floor((duration % 3600) / 60)).padStart(2, '0')}:${String(duration % 60).padStart(2, '0')}`;
    const width = Number.isFinite(creative.width) && creative.width! > 0 ? Math.floor(creative.width!) : 1920;
    const height = Number.isFinite(creative.height) && creative.height! > 0 ? Math.floor(creative.height!) : 1080;

    const vastXml = `<?xml version="1.0" encoding="UTF-8"?>
<VAST version="4.2">
  <Ad id="${escapeXml(adResponse.adId || '')}">
    <InLine>
      <AdSystem version="1.0">ADMOST Global Ad Network</AdSystem>
      <AdTitle>${escapeXml(creative.title)}</AdTitle>
      <Impression>${escapeXml(impressionUrl)}</Impression>
      <Creatives>
        <Creative id="${escapeXml(creative.id)}">
          <Linear>
            <Duration>${durationText}</Duration>
            <TrackingEvents>
              <Tracking event="start">${escapeXml(tracking.videoStartUrl || '')}</Tracking>
              <Tracking event="complete">${escapeXml(tracking.videoCompleteUrl || '')}</Tracking>
            </TrackingEvents>
            <VideoClicks>
              <ClickThrough>${escapeXml(clickUrl)}</ClickThrough>
            </VideoClicks>
            <MediaFiles>
              <MediaFile delivery="progressive" type="${escapeXml(creative.mimeType)}" width="${width}" height="${height}">
                ${escapeXml(assetUrl)}
              </MediaFile>
            </MediaFiles>
          </Linear>
        </Creative>
      </Creatives>
    </InLine>
  </Ad>
</VAST>`;

    res.setHeader('Content-Type', 'application/xml');
    return res.status(200).send(vastXml);
  }
}
