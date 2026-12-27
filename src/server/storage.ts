import fs from 'fs';
import { Readable } from 'stream';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export interface StorageUploadInput {
  key: string;
  filePath: string;
  contentType: string;
}

export interface StorageUploadResult {
  provider: 'r2';
  key: string;
  url: string;
}

export interface R2HeadResult {
  contentLength: number;
  contentType: string;
  etag: string;
  lastModified: string;
}

export interface R2GetResult {
  stream: Readable;
  contentLength: number;
  contentType: string;
  contentRange?: string;
  etag: string;
  lastModified: string;
}

export function getMissingR2ConfigKeys(): string[] {
  const required = [
    'R2_ACCOUNT_ID',
    'R2_ACCESS_KEY_ID',
    'R2_SECRET_ACCESS_KEY',
    'R2_BUCKET_NAME',
  ] as const;
  return required.filter((k) => !(process.env[k] || '').trim());
}

export function isR2Configured(): boolean {
  return getMissingR2ConfigKeys().length === 0;
}

class CloudflareR2StorageAdapter {
  readonly provider = 'r2' as const;
  private client: S3Client;
  private bucket: string;
  private publicBaseUrl: string;
  private configSignature: string;

  constructor() {
    const accountId = process.env.R2_ACCOUNT_ID!.trim();
    const accessKeyId = process.env.R2_ACCESS_KEY_ID!.trim();
    const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY!.trim();
    this.bucket = process.env.R2_BUCKET_NAME!.trim();
    this.publicBaseUrl = (process.env.R2_PUBLIC_URL || '').trim().replace(/\/+$/, '');
    this.configSignature = `${accountId}|${accessKeyId}|${this.bucket}|${this.publicBaseUrl}`;
    this.client = new S3Client({
      region: 'auto',
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId,
        secretAccessKey,
      },
    });
  }

  matchesCurrentEnv(): boolean {
    const sig = `${(process.env.R2_ACCOUNT_ID || '').trim()}|${(
      process.env.R2_ACCESS_KEY_ID || ''
    ).trim()}|${(process.env.R2_BUCKET_NAME || '').trim()}|${(
      process.env.R2_PUBLIC_URL || ''
    )
      .trim()
      .replace(/\/+$/, '')}`;
    return sig === this.configSignature;
  }

  getPublicUrl(key: string): string {
    const normalizedKey = key.replace(/^\/+/, '');
    if (this.publicBaseUrl) {
      return `${this.publicBaseUrl}/${normalizedKey}`;
    }
    const encodedSegments = normalizedKey.split('/').map(encodeURIComponent).join('/');
    return `/api/media/file/${encodedSegments}`;
  }

  async upload(input: StorageUploadInput): Promise<StorageUploadResult> {
    const stream = fs.createReadStream(input.filePath);
    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: input.key,
          Body: stream,
          ContentType: input.contentType,
          CacheControl: 'public, max-age=31536000, immutable',
        })
      );
    } finally {
      await fs.promises.unlink(input.filePath).catch(() => {});
    }
    return {
      provider: this.provider,
      key: input.key,
      url: this.getPublicUrl(input.key),
    };
  }

  async delete(key: string): Promise<void> {
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: key,
      })
    );
  }

  async headObject(key: string): Promise<R2HeadResult | null> {
    try {
      const resp = await this.client.send(
        new HeadObjectCommand({
          Bucket: this.bucket,
          Key: key,
        })
      );
      return {
        contentLength: Number(resp.ContentLength || 0),
        contentType: resp.ContentType || 'application/octet-stream',
        etag: resp.ETag || '',
        lastModified: resp.LastModified ? resp.LastModified.toUTCString() : new Date().toUTCString(),
      };
    } catch (err: any) {
      if (err?.$metadata?.httpStatusCode === 404 || err?.name === 'NotFound') {
        return null;
      }
      throw err;
    }
  }

  async getObjectStream(key: string, range?: string): Promise<R2GetResult | null> {
    try {
      const resp = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: key,
          ...(range ? { Range: range } : {}),
        })
      );
      if (!resp.Body) return null;
      const stream =
        resp.Body instanceof Readable
          ? resp.Body
          : Readable.fromWeb(resp.Body.transformToWebStream() as any);
      return {
        stream,
        contentLength: Number(resp.ContentLength || 0),
        contentType: resp.ContentType || 'application/octet-stream',
        contentRange: resp.ContentRange,
        etag: resp.ETag || '',
        lastModified: resp.LastModified ? resp.LastModified.toUTCString() : new Date().toUTCString(),
      };
    } catch (err: any) {
      if (err?.$metadata?.httpStatusCode === 404 || err?.name === 'NoSuchKey' || err?.name === 'NotFound') {
        return null;
      }
      throw err;
    }
  }

  async createPresignedPutUrl(key: string, contentType: string, expiresIn = 900): Promise<string> {
    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ContentType: contentType,
    });
    return getSignedUrl(this.client, command, { expiresIn });
  }
}

let cachedR2Adapter: CloudflareR2StorageAdapter | null = null;

export function getR2StorageAdapter(): CloudflareR2StorageAdapter | null {
  if (!isR2Configured()) return null;
  if (!cachedR2Adapter || !cachedR2Adapter.matchesCurrentEnv()) {
    cachedR2Adapter = new CloudflareR2StorageAdapter();
  }
  return cachedR2Adapter;
}

export async function createR2PresignedUpload(
  key: string,
  contentType: string
): Promise<{ uploadUrl: string; publicUrl: string } | null> {
  const adapter = getR2StorageAdapter();
  if (!adapter) return null;
  const uploadUrl = await adapter.createPresignedPutUrl(key, contentType);
  return {
    uploadUrl,
    publicUrl: adapter.getPublicUrl(key),
  };
}

export async function deleteStoredObject(provider: string, key: string): Promise<void> {
  if (!key || provider !== 'r2') return;
  const adapter = getR2StorageAdapter();
  if (!adapter) return;
  await adapter.delete(key).catch(() => {});
}
