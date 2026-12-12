import { ConfigService } from '@nestjs/config';
import { isServableMediaKey, productImageKeys } from './media-keys.js';
import { StorageService } from './storage.service.js';

function service(env: Record<string, unknown>) {
  return new StorageService(new ConfigService(env) as never);
}

describe('StorageService', () => {
  it('is disabled without a bucket', () => {
    expect(service({}).enabled).toBe(false);
  });

  it('signs links for the browser-reachable endpoint, path style, valid 2 hours', async () => {
    const storage = service({
      S3_BUCKET: 'clothing-shop-dev',
      S3_REGION: 'us-east-1',
      S3_ENDPOINT: 'http://storage:9000',
      S3_PRESIGN_ENDPOINT: 'http://localhost:9000',
      S3_FORCE_PATH_STYLE: true,
      S3_ACCESS_KEY_ID: 'shop_dev_access',
      S3_SECRET_ACCESS_KEY: 'shop_dev_secret_key',
    });
    const url = new URL(await storage.signedUrl('products/a/b-thumb.webp'));
    expect(url.origin).toBe('http://localhost:9000');
    expect(url.pathname).toBe('/clothing-shop-dev/products/a/b-thumb.webp');
    expect(url.searchParams.get('X-Amz-Expires')).toBe('7200');
    expect(url.searchParams.get('X-Amz-Signature')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('uses virtual-hosted AWS URLs in production', async () => {
    const storage = service({
      S3_BUCKET: 'vysengchhay-shop',
      S3_REGION: 'ap-southeast-1',
      S3_FORCE_PATH_STYLE: false,
      S3_ACCESS_KEY_ID: 'AKIAEXAMPLE',
      S3_SECRET_ACCESS_KEY: 'secret',
    });
    const url = new URL(await storage.signedUrl('products/a/b-large.webp'));
    expect(url.host).toBe('vysengchhay-shop.s3.ap-southeast-1.amazonaws.com');
  });
});

describe('media keys', () => {
  const productId = '01a26b15-87f1-71a6-b3ed-61120df3e8af';
  const imageId = '6f1e2d3c-4b5a-4789-9abc-def012345678';

  it('serves exactly the keys we generate', () => {
    const keys = productImageKeys(productId, imageId);
    expect(isServableMediaKey(keys.thumb)).toBe(true);
    expect(isServableMediaKey(keys.large)).toBe(true);
  });

  it.each([
    'backups/db.sql',
    `products/${productId}/../../etc/passwd`,
    `products/${productId}/${imageId}-thumb.png`,
    `products/${productId}/${imageId}-original.webp`,
    `products/${productId}/${imageId}-thumb.webp?x=1`,
  ])('refuses %s', (key) => expect(isServableMediaKey(key)).toBe(false));
});
