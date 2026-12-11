import fs from 'fs';
import path from 'path';
import { DeleteObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export interface StorageUploadInput {
  key: string;
  filePath: string;
  contentType: string;
}

export interface StorageUploadResult {
  provider: 'r2' | 'local';
  key: string;
  url: string;
}

/**
 * Provider-agnostic storage contract so media storage can migrate between
 * Cloudflare R2, local disk, or any S3-compatible object store without touching routes.
 */
export interface StorageAdapter {
  readonly provider: 'r2' | 'local';
  upload(input: StorageUploadInput): Promise<StorageUploadResult>;
  delete(key: string): Promise<void>;
  getPublicUrl(key: string): string;
}

export function isR2Configured(): boolean {
  return Boolean(
    process.env.R2_ACCOUNT_ID &&
      process.env.R2_ACCESS_KEY_ID &&
      process.env.R2_SECRET_ACCESS_KEY &&
      process.env.R2_BUCKET_NAME
  );
}

class CloudflareR2StorageAdapter implements StorageAdapter {
  readonly provider = 'r2' as const;
  private client: S3Client;
  private bucket: string;
  private publicBaseUrl: string;

  constructor() {
    const accountId = process.env.R2_ACCOUNT_ID!.trim();
    this.bucket = process.env.R2_BUCKET_NAME!.trim();
    this.publicBaseUrl = (process.env.R2_PUBLIC_URL || '').trim().replace(/\/+$/, '');
    this.client = new S3Client({
      region: 'auto',
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: process.env.R2_ACCESS_KEY_ID!.trim(),
        secretAccessKey: process.env.R2_SECRET_ACCESS_KEY!.trim(),
      },
    });
  }

  getPublicUrl(key: string): string {
    if (this.publicBaseUrl) {
      return `${this.publicBaseUrl}/${key}`;
    }
    return `/api/media/file/${encodeURIComponent(key)}`;
  }

  async upload(input: StorageUploadInput): Promise<StorageUploadResult> {
    const stream = fs.createReadStream(input.filePath);
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: input.key,
        Body: stream,
        ContentType: input.contentType,
      })
    );
    await fs.promises.unlink(input.filePath).catch(() => {});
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

  async createPresignedPutUrl(key: string, contentType: string, expiresIn = 900): Promise<string> {
    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ContentType: contentType,
    });
    return getSignedUrl(this.client, command, { expiresIn });
  }
}

class LocalStorageAdapter implements StorageAdapter {
  readonly provider = 'local' as const;
  private uploadsDir: string;

  constructor(uploadsDir: string) {
    this.uploadsDir = uploadsDir;
  }

  getPublicUrl(key: string): string {
    return `/api/media/file/${key}`;
  }

  async upload(input: StorageUploadInput): Promise<StorageUploadResult> {
    return {
      provider: this.provider,
      key: input.key,
      url: this.getPublicUrl(input.key),
    };
  }

  async delete(key: string): Promise<void> {
    const resolved = path.resolve(this.uploadsDir, path.basename(key));
    await fs.promises.unlink(resolved).catch(() => {});
  }
}

let cachedR2Adapter: CloudflareR2StorageAdapter | null = null;
let cachedLocalAdapter: LocalStorageAdapter | null = null;

export function getStorageAdapter(uploadsDir: string): StorageAdapter {
  if (isR2Configured()) {
    if (!cachedR2Adapter) {
      cachedR2Adapter = new CloudflareR2StorageAdapter();
    }
    return cachedR2Adapter;
  }
  if (!cachedLocalAdapter) {
    cachedLocalAdapter = new LocalStorageAdapter(uploadsDir);
  }
  return cachedLocalAdapter;
}

export async function createR2PresignedUpload(
  key: string,
  contentType: string
): Promise<{ uploadUrl: string; publicUrl: string } | null> {
  if (!isR2Configured()) return null;
  if (!cachedR2Adapter) {
    cachedR2Adapter = new CloudflareR2StorageAdapter();
  }
  const uploadUrl = await cachedR2Adapter.createPresignedPutUrl(key, contentType);
  return {
    uploadUrl,
    publicUrl: cachedR2Adapter.getPublicUrl(key),
  };
}

export async function deleteStoredObject(
  provider: string,
  key: string,
  uploadsDir = path.resolve(process.cwd(), 'uploads')
): Promise<void> {
  if (!key) return;
  if (provider === 'r2' && isR2Configured()) {
    if (!cachedR2Adapter) {
      cachedR2Adapter = new CloudflareR2StorageAdapter();
    }
    await cachedR2Adapter.delete(key).catch(() => {});
    return;
  }
  if (provider === 'local') {
    const local = new LocalStorageAdapter(uploadsDir);
    await local.delete(key);
  }
}

