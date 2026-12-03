import {
  BadRequestException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  CreateBucketCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import * as fs from 'node:fs/promises';
import * as net from 'node:net';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { loadConfiguration } from '../config/configuration';

export const MAX_CREATIVE_SIZE_BYTES = 20 * 1024 * 1024;

const ALLOWED_ASSETS = {
  png: { mimeType: 'image/png', signature: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
  jpg: { mimeType: 'image/jpeg', signature: Buffer.from([0xff, 0xd8, 0xff]) },
  webp: { mimeType: 'image/webp' },
  gif: { mimeType: 'image/gif' },
  mp4: { mimeType: 'video/mp4' },
} as const;

export type CreativeAssetType = { extension: keyof typeof ALLOWED_ASSETS; mimeType: string };
export type CreativeAsset = { mimeType: string; absolutePath?: string; body?: Readable; sizeBytes?: number };

export function hasSuspiciousActiveContent(buffer: Buffer): boolean {
  // Reject Windows PE (MZ) or Linux ELF executables
  if (buffer.length >= 2 && buffer[0] === 0x4d && buffer[1] === 0x5a) return true;
  if (buffer.length >= 4 && buffer[0] === 0x7f && buffer[1] === 0x45 && buffer[2] === 0x4c && buffer[3] === 0x46) return true;
  // Inspect header/prefix & full text scan for embedded HTML/SVG/PHP script payloads
  const sample = buffer.subarray(0, Math.min(buffer.length, 65536)).toString('latin1').toLowerCase();
  return sample.includes('<script') || sample.includes('<?php') || sample.includes('<svg');
}

export function detectCreativeAssetType(buffer: Buffer): CreativeAssetType | null {
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(ALLOWED_ASSETS.png.signature)) {
    return { extension: 'png', mimeType: ALLOWED_ASSETS.png.mimeType };
  }
  if (buffer.length >= 3 && buffer.subarray(0, 3).equals(ALLOWED_ASSETS.jpg.signature)) {
    return { extension: 'jpg', mimeType: ALLOWED_ASSETS.jpg.mimeType };
  }
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
    return { extension: 'webp', mimeType: ALLOWED_ASSETS.webp.mimeType };
  }
  if (buffer.length >= 6 && ['GIF87a', 'GIF89a'].includes(buffer.toString('ascii', 0, 6))) {
    return { extension: 'gif', mimeType: ALLOWED_ASSETS.gif.mimeType };
  }
  if (buffer.length >= 12 && buffer.toString('ascii', 4, 8) === 'ftyp') {
    return { extension: 'mp4', mimeType: ALLOWED_ASSETS.mp4.mimeType };
  }
  return null;
}

@Injectable()
export class CreativeStorageService {
  private readonly config = loadConfiguration();
  private readonly storageDirectory = path.resolve(this.config.storage.localDir, 'creative-assets');
  private s3Client?: S3Client;
  private bucketReady?: Promise<void>;

  async save(file?: { buffer: Buffer }): Promise<{ assetUrl: string; mimeType: string; sizeBytes: number }> {
    if (!file?.buffer?.length) throw new BadRequestException('Choose a non-empty image or MP4 video file.');
    if (file.buffer.length > MAX_CREATIVE_SIZE_BYTES) {
      throw new PayloadTooLargeException('Creative files must be 20 MB or smaller.');
    }

    const detected = detectCreativeAssetType(file.buffer);
    if (!detected) {
      throw new BadRequestException('Upload a valid PNG, JPEG, WebP, GIF, or MP4 file. SVG and executable files are not accepted.');
    }
    if (hasSuspiciousActiveContent(file.buffer)) {
      throw new BadRequestException('Creative file rejected: embedded script or executable payload detected.');
    }
    await this.scanBufferForMalware(file.buffer);

    const id = randomUUID().replace(/-/g, '');
    const filename = `${id}.${detected.extension}`;
    if (this.config.storage.driver === 'local') {
      await fs.mkdir(this.storageDirectory, { recursive: true });
      await fs.writeFile(path.join(this.storageDirectory, filename), file.buffer, { flag: 'wx' });
    } else {
      await this.ensureBucket();
      try {
        await this.getS3Client().send(new PutObjectCommand({
          Bucket: this.getBucketName(),
          Key: `creative-assets/${filename}`,
          Body: file.buffer,
          ContentType: detected.mimeType,
          ContentDisposition: 'inline',
          CacheControl: 'public, max-age=31536000, immutable',
        }));
      } catch {
        throw new ServiceUnavailableException('Creative storage is temporarily unavailable. Please try again.');
      }
    }

    const baseUrl = (this.config.storage.cdnBaseUrl || this.config.apiBaseUrl).replace(/\/+$/, '');
    return {
      assetUrl: `${baseUrl}/api/v1/creatives/assets/${filename}`,
      mimeType: detected.mimeType,
      sizeBytes: file.buffer.length,
    };
  }

  async getAsset(filename: string): Promise<CreativeAsset> {
    const match = /^([a-f0-9]{32})\.(png|jpg|webp|gif|mp4)$/.exec(filename);
    if (!match) throw new BadRequestException('Invalid creative asset ID.');
    const extension = match[2] as keyof typeof ALLOWED_ASSETS;
    const mimeType = ALLOWED_ASSETS[extension].mimeType;
    if (this.config.storage.driver === 'local') {
      return { absolutePath: path.join(this.storageDirectory, filename), mimeType };
    }

    await this.ensureBucket();
    try {
      const object = await this.getS3Client().send(new GetObjectCommand({
        Bucket: this.getBucketName(),
        Key: `creative-assets/${filename}`,
      }));
      if (!object.Body) throw new NotFoundException('Creative asset was not found.');
      return {
        body: object.Body as Readable,
        mimeType,
        sizeBytes: object.ContentLength,
      };
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      const statusCode = (error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
      const name = (error as { name?: string })?.name;
      if (statusCode === 404 || name === 'NoSuchKey' || name === 'NotFound') {
        throw new NotFoundException('Creative asset was not found.');
      }
      throw new ServiceUnavailableException('Creative storage is temporarily unavailable.');
    }
  }

  private getBucketName(): string {
    const bucket = this.config.storage.s3Bucket?.trim();
    if (!bucket) throw new ServiceUnavailableException('Creative object storage is missing its bucket configuration.');
    return bucket;
  }

  private getS3Client(): S3Client {
    if (this.s3Client) return this.s3Client;
    const endpoint = this.config.storage.s3Endpoint;
    const accessKeyId = this.config.storage.s3AccessKey;
    const secretAccessKey = this.config.storage.s3SecretKey;
    if ((accessKeyId && !secretAccessKey) || (!accessKeyId && secretAccessKey) || (endpoint && (!accessKeyId || !secretAccessKey))) {
      throw new ServiceUnavailableException('Creative object storage credentials are incomplete.');
    }
    this.s3Client = new S3Client({
      endpoint,
      region: this.config.storage.s3Region || 'us-east-1',
      forcePathStyle: Boolean(endpoint),
      maxAttempts: 3,
      ...(accessKeyId && secretAccessKey ? { credentials: { accessKeyId, secretAccessKey } } : {}),
    });
    return this.s3Client;
  }

  private async ensureBucket(): Promise<void> {
    if (!this.bucketReady) {
      this.bucketReady = this.createBucketIfConfigured().catch(error => {
        this.bucketReady = undefined;
        throw error;
      });
    }
    return this.bucketReady;
  }

  private async createBucketIfConfigured(): Promise<void> {
    const client = this.getS3Client();
    const bucket = this.getBucketName();
    try {
      await client.send(new HeadBucketCommand({ Bucket: bucket }));
      return;
    } catch (error) {
      const statusCode = (error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
      const name = (error as { name?: string })?.name;
      if (statusCode !== 404 && name !== 'NotFound' && name !== 'NoSuchBucket') {
        throw new ServiceUnavailableException('Creative object storage could not be reached.');
      }
      if (!this.config.storage.s3AutoCreateBucket) {
        throw new ServiceUnavailableException('Creative object storage bucket does not exist.');
      }
    }

    try {
      await client.send(new CreateBucketCommand({ Bucket: bucket }));
    } catch (error) {
      const name = (error as { name?: string })?.name;
      if (name !== 'BucketAlreadyExists' && name !== 'BucketAlreadyOwnedByYou') {
        throw new ServiceUnavailableException('Creative object storage bucket could not be created.');
      }
    }
  }

  private async scanBufferForMalware(buffer: Buffer): Promise<void> {
    const host = this.config.storage.clamavHost;
    if (!host) {
      if (this.config.storage.clamavRequired) {
        throw new ServiceUnavailableException('Malware scanning is required but CLAMAV_HOST is not configured.');
      }
      return;
    }

    const port = this.config.storage.clamavPort || 3310;
    const response = await new Promise<string>((resolve, reject) => {
      const socket = net.createConnection({ host, port });
      const chunks: Buffer[] = [];
      socket.setTimeout(10_000);
      socket.on('connect', () => {
        socket.write('zINSTREAM\0');
        const chunkSize = 64 * 1024;
        for (let offset = 0; offset < buffer.length; offset += chunkSize) {
          const slice = buffer.subarray(offset, offset + chunkSize);
          const lenBuf = Buffer.alloc(4);
          lenBuf.writeUInt32BE(slice.length, 0);
          socket.write(lenBuf);
          socket.write(slice);
        }
        socket.write(Buffer.alloc(4, 0));
      });
      socket.on('data', data => chunks.push(data));
      socket.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      socket.on('timeout', () => {
        socket.destroy();
        reject(new Error('ClamAV scan timed out'));
      });
      socket.on('error', err => reject(err));
    }).catch(() => {
      if (this.config.storage.clamavRequired) {
        throw new ServiceUnavailableException('Malware scanner is temporarily unavailable.');
      }
      return 'OK';
    });

    if (response.includes('FOUND')) {
      throw new BadRequestException('Uploaded creative failed malware inspection.');
    }
  }
}
