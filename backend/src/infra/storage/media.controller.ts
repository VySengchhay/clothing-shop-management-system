import { Controller, Get, HttpStatus, Param, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Response } from 'express';
import { Public } from '../../common/auth/auth.decorators.js';
import { AppError } from '../../common/errors/app-error.js';
import { RawResponse } from '../../common/interceptors/response-envelope.interceptor.js';
import { isServableMediaKey } from './media-keys.js';
import { StorageService } from './storage.service.js';
import { SkipRateLimit } from '../../common/http/rate-limit.decorator.js';

/**
 * Stable image URLs when there is no public CDN (S3_PUBLIC_BASE_URL empty):
 *   GET /api/v1/media/products/<id>/<image>-thumb.webp  →  302 to a short-lived signed S3 link.
 * The URL in API responses never changes, so cached store pages keep working; browsers cache the
 * redirect for 1 hour (the signed link lives 2 hours).
 */
@ApiExcludeController()
@Public()
@RawResponse()
@SkipRateLimit()
@Controller('media')
export class MediaController {
  constructor(private readonly storage: StorageService) {}

  @Get('{*key}')
  async redirect(@Param('key') parts: string[], @Res() res: Response): Promise<void> {
    const key = parts.join('/');
    if (!isServableMediaKey(key)) {
      throw new AppError('NOT_FOUND', 'Not found.', HttpStatus.NOT_FOUND);
    }
    const url = await this.storage.signedUrl(key);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    // helmet() sets Cross-Origin-Resource-Policy: same-origin on everything, which stops the
    // store (localhost:3000, vysengchhay.shop) from showing these images from the API's origin
    // (ERR_BLOCKED_BY_RESPONSE.NotSameOrigin). Product photos are public: any page may show them.
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.redirect(302, url);
  }
}
