import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DeleteObjectsCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
  type S3ClientConfig,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { AppError } from '../../common/errors/app-error.js';
import type { Env } from '../../config/env.schema.js';

/** Signed links last 2 h; the API's redirect to them is cached by browsers for 1 h. */
export const SIGNED_URL_SECONDS = 2 * 60 * 60;

/**
 * Object storage (AWS S3 in production, RustFS locally).
 * Two clients: one for the API's own calls (may use the Docker-internal host "storage"),
 * one only for signing links the browser opens (must use a host the browser can reach).
 */
@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly bucket: string | undefined;
  private readonly client: S3Client | null;
  private readonly signer: S3Client | null;
  readonly publicBaseUrl: string | undefined;

  constructor(config: ConfigService<Env, true>) {
    this.bucket = config.get('S3_BUCKET', { infer: true });
    this.publicBaseUrl =
      config.get('S3_PUBLIC_BASE_URL', { infer: true })?.replace(/\/+$/, '') || undefined;

    if (!this.bucket) {
      this.client = null;
      this.signer = null;
      this.logger.warn('File storage is not configured (S3_BUCKET) — image upload is disabled');
      return;
    }

    const accessKeyId = config.get('S3_ACCESS_KEY_ID', { infer: true });
    const secretAccessKey = config.get('S3_SECRET_ACCESS_KEY', { infer: true });
    const endpoint = config.get('S3_ENDPOINT', { infer: true });
    const base: S3ClientConfig = {
      region: config.get('S3_REGION', { infer: true }),
      forcePathStyle: config.get('S3_FORCE_PATH_STYLE', { infer: true }),
      ...(accessKeyId && secretAccessKey && { credentials: { accessKeyId, secretAccessKey } }),
    };
    this.client = new S3Client({ ...base, endpoint });
    this.signer = new S3Client({
      ...base,
      endpoint: config.get('S3_PRESIGN_ENDPOINT', { infer: true }) ?? endpoint,
    });
  }

  get enabled(): boolean {
    return this.client !== null;
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    await this.requireClient().send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
        // Keys never change content (new upload = new key), so browsers and CDNs may keep them forever.
        CacheControl: 'public, max-age=31536000, immutable',
      }),
    );
  }

  /** Best effort: a leftover object costs a few KB, a failed delete must not break the request. */
  async deleteMany(keys: string[]): Promise<void> {
    if (!this.client || keys.length === 0) return;
    try {
      await this.client.send(
        new DeleteObjectsCommand({
          Bucket: this.bucket,
          Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true },
        }),
      );
    } catch (error) {
      this.logger.warn({ keys }, `Could not delete objects: ${(error as Error).message}`);
    }
  }

  /** A link the browser can open for a private object. */
  async signedUrl(key: string): Promise<string> {
    if (!this.signer) throw this.notConfigured();
    return getSignedUrl(this.signer, new GetObjectCommand({ Bucket: this.bucket, Key: key }), {
      expiresIn: SIGNED_URL_SECONDS,
    });
  }

  private requireClient(): S3Client {
    if (!this.client) throw this.notConfigured();
    return this.client;
  }

  private notConfigured(): AppError {
    return new AppError(
      'STORAGE_NOT_CONFIGURED',
      'File storage is not available.',
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }
}
