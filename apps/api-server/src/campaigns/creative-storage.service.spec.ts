import { AdFormat, PricingModel } from '@admost/shared-types';
import { CreateBucketCommand, GetObjectCommand, HeadBucketCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { Readable } from 'node:stream';
import { DatabaseService } from '../database/database.service';
import { CampaignsService } from './campaigns.service';
import { CreateCampaignDto } from './dto/create-campaign.dto';
import { CreativeStorageService, detectCreativeAssetType } from './creative-storage.service';

const s3EnvironmentKeys = [
  'STORAGE_DRIVER', 'API_BASE_URL', 'S3_ENDPOINT', 'S3_REGION', 'S3_BUCKET',
  'S3_ACCESS_KEY', 'S3_SECRET_KEY', 'S3_AUTO_CREATE_BUCKET',
];
const originalS3Environment: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const key of s3EnvironmentKeys) originalS3Environment[key] = process.env[key];
  process.env.STORAGE_DRIVER = 's3';
  process.env.API_BASE_URL = 'https://ads.example.test';
  process.env.S3_ENDPOINT = 'http://minio.test:9000';
  process.env.S3_REGION = 'us-east-1';
  process.env.S3_BUCKET = 'creative-assets-test';
  process.env.S3_ACCESS_KEY = 'test-access-key';
  process.env.S3_SECRET_KEY = 'test-secret-key';
  process.env.S3_AUTO_CREATE_BUCKET = 'true';
});

afterEach(() => {
  for (const key of s3EnvironmentKeys) {
    const value = originalS3Environment[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  jest.restoreAllMocks();
});

describe('creative asset validation', () => {
  it('detects supported image and MP4 signatures from file bytes', () => {
    expect(detectCreativeAssetType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
      .toEqual({ extension: 'png', mimeType: 'image/png' });
    expect(detectCreativeAssetType(Buffer.from([0xff, 0xd8, 0xff, 0x00])))
      .toEqual({ extension: 'jpg', mimeType: 'image/jpeg' });
    expect(detectCreativeAssetType(Buffer.from('RIFF0000WEBP')))
      .toEqual({ extension: 'webp', mimeType: 'image/webp' });
    expect(detectCreativeAssetType(Buffer.from('GIF89a')))
      .toEqual({ extension: 'gif', mimeType: 'image/gif' });
    expect(detectCreativeAssetType(Buffer.from('0000ftypisom')))
      .toEqual({ extension: 'mp4', mimeType: 'video/mp4' });
  });

  it('rejects SVG and files without an allowed signature', () => {
    expect(detectCreativeAssetType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
    expect(detectCreativeAssetType(Buffer.from('MZ executable'))).toBeNull();
  });

  it('uploads to an S3-compatible store, creates the configured bucket, and serves the stored asset', async () => {
    const send = jest.spyOn(S3Client.prototype, 'send') as jest.SpyInstance;
    const sentCommands: unknown[] = [];
    send.mockImplementation(async (command: unknown) => {
      sentCommands.push(command);
      if (command instanceof HeadBucketCommand) {
        throw Object.assign(new Error('bucket does not exist'), {
          name: 'NotFound',
          $metadata: { httpStatusCode: 404 },
        });
      }
      if (command instanceof GetObjectCommand) {
        return { Body: Readable.from(['stored-asset']), ContentLength: 12 };
      }
      return {};
    });

    const storage = new CreativeStorageService();
    const saved = await storage.save({ buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) });
    const filename = saved.assetUrl.slice(saved.assetUrl.lastIndexOf('/') + 1);
    const asset = await storage.getAsset(filename);

    expect(saved.assetUrl).toMatch(/^https:\/\/ads\.example\.test\/api\/v1\/creatives\/assets\/[a-f0-9]{32}\.png$/);
    expect(saved.mimeType).toBe('image/png');
    expect(asset.mimeType).toBe('image/png');
    expect(asset.sizeBytes).toBe(12);
    expect(asset.body).toBeInstanceOf(Readable);
    expect(sentCommands.some(command => command instanceof CreateBucketCommand)).toBe(true);
    expect(sentCommands.some(command => command instanceof PutObjectCommand)).toBe(true);
    expect(sentCommands.some(command => command instanceof GetObjectCommand)).toBe(true);
  });

  it('rejects image creatives for rewarded campaigns and video creatives for display campaigns', async () => {
    const service = new CampaignsService({} as DatabaseService);
    const base = {
      dailyBudget: 10,
      totalBudget: 20,
      pricingModel: PricingModel.CPM,
      creative: { videoDuration: 15 },
    };

    await expect(service.createCampaign('advertiser-1', {
      ...base,
      format: AdFormat.REWARDED,
      creative: { ...base.creative, mimeType: 'image/png' },
    } as CreateCampaignDto)).rejects.toThrow('Rewarded video creatives require');

    await expect(service.createCampaign('advertiser-1', {
      ...base,
      format: AdFormat.BANNER,
      creative: { ...base.creative, mimeType: 'video/mp4' },
    } as CreateCampaignDto)).rejects.toThrow('Banner, interstitial, and native creatives require');
  });
});
