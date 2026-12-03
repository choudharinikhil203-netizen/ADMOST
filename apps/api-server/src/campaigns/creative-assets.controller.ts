import {
  BadRequestException,
  Controller,
  Get,
  HttpStatus,
  Param,
  Post,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { Public } from '../auth/decorators/public.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { UserRole } from '@admost/shared-types';
import { CreativeStorageService, MAX_CREATIVE_SIZE_BYTES } from './creative-storage.service';

interface CreativeUploadFile {
  buffer: Buffer;
}

@ApiTags('Creative Assets')
@Controller('api/v1/creatives/assets')
export class CreativeAssetsController {
  constructor(private readonly storage: CreativeStorageService) {}

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADVERTISER)
  @ApiBearerAuth()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_CREATIVE_SIZE_BYTES, files: 1 } }))
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } }, required: ['file'] } })
  @ApiOperation({ summary: 'Upload an image or MP4 creative (20 MB maximum)' })
  async upload(@UploadedFile() file: CreativeUploadFile | undefined, @CurrentUser('sub') advertiserId: string) {
    if (!advertiserId) throw new BadRequestException('Advertiser account is required.');
    return this.storage.save(file);
  }

  @Get(':filename')
  @Public()
  @ApiOperation({ summary: 'Serve an uploaded creative asset for ad delivery' })
  async serve(@Param('filename') filename: string, @Res() response: Response) {
    const asset = await this.storage.getAsset(filename);
    response.setHeader('Content-Type', asset.mimeType);
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    if (asset.sizeBytes !== undefined) response.setHeader('Content-Length', asset.sizeBytes);
    if (asset.body) {
      asset.body.on('error', (error: Error) => {
        if (!response.headersSent) response.status(HttpStatus.NOT_FOUND).end();
        else response.destroy(error);
      });
      asset.body.pipe(response);
      return;
    }
    if (!asset.absolutePath) {
      response.status(HttpStatus.NOT_FOUND).end();
      return;
    }
    response.sendFile(asset.absolutePath, error => {
      if (error && !response.headersSent) {
        response.status(HttpStatus.NOT_FOUND).end();
      }
    });
  }
}
