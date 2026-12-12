import { Injectable } from '@nestjs/common';

/**
 * Turns a stored S3 object key into a URL the browser can load.
 * Images are added in step 7 (S3 upload); until then there are no keys to resolve.
 */
@Injectable()
export class ProductImageUrls {
  readonly url = (_key: string): string | null => null;
}
