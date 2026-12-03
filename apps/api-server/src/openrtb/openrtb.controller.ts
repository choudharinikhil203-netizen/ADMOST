import {
  Controller,
  Post,
  Get,
  Body,
  Param,
  Res,
  HttpCode,
  HttpStatus
} from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { Response } from 'express';
import { OpenRtbService, OpenRtbBidRequest } from './openrtb.service';
import { Public } from '../auth/decorators/public.decorator';

@ApiTags('OpenRTB 2.6 & SupplyChain Transparency')
@Controller()
export class OpenRtbController {
  constructor(private readonly openRtbService: OpenRtbService) {}

  @Public()
  @Post('api/v1/openrtb/bid')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'OpenRTB 2.6 Programmatic Bidding endpoint' })
  async handleBidRequest(@Body() bidRequest: OpenRtbBidRequest) {
    return this.openRtbService.processOpenRtbBid(bidRequest);
  }

  @Public()
  @Get('sellers.json')
  @ApiOperation({ summary: 'IAB TechLab sellers.json transparency declaration' })
  async getSellersJson() {
    return this.openRtbService.generateSellersJson();
  }

  @Public()
  @Get('app-ads.txt')
  @ApiOperation({ summary: 'Generic network app-ads.txt declaration' })
  async getNetworkAppAdsTxt(@Res() res: Response) {
    res.setHeader('Content-Type', 'text/plain');
    return res.status(200).send('# ADMOST Network app-ads.txt\nadmost.network, DIRECT, f08c47fec0942fa0\n');
  }

  @Public()
  @Get('api/v1/publishers/:id/app-ads.txt')
  @ApiOperation({ summary: 'Generate custom app-ads.txt for publisher' })
  async getPublisherAppAdsTxt(@Param('id') publisherId: string, @Res() res: Response) {
    const text = await this.openRtbService.generateAppAdsTxt(publisherId);
    res.setHeader('Content-Type', 'text/plain');
    return res.status(200).send(text);
  }
}
