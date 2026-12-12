import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { API_PREFIX } from '../../app.setup.js';
import type { Env } from '../../config/env.schema.js';
import { StorageService } from '../../infra/storage/storage.service.js';

/**
 * Turns a stored S3 object key into a URL the browser can load:
 * - with a CDN (S3_PUBLIC_BASE_URL): https://cdn.vysengchhay.shop/products/…/x-thumb.webp
 * - otherwise: https://api.vysengchhay.shop/api/v1/media/products/…/x-thumb.webp (redirects to S3)
 */
@Injectable()
export class ProductImageUrls {
  private readonly base: string;

  constructor(storage: StorageService, config: ConfigService<Env, true>) {
    this.base =
      storage.publicBaseUrl ??
      `${config.get('APP_URL', { infer: true }).replace(/\/+$/, '')}/${API_PREFIX}/media`;
  }

  readonly url = (key: string): string => `${this.base}/${key}`;
}
