/**
 * Keys this API serves through /media: product images only, with the exact shape we generate:
 *   products/<product uuid>/<image uuid>-thumb.webp | -large.webp
 * Anything else (other folders, "..", odd characters) is refused, so /media can never be used
 * to read arbitrary objects from the bucket.
 */
const PRODUCT_IMAGE_KEY =
  /^products\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-(thumb|large)\.webp$/;

export function isServableMediaKey(key: string): boolean {
  return PRODUCT_IMAGE_KEY.test(key);
}

export function productImageKeys(productId: string, imageId: string) {
  return {
    thumb: `products/${productId}/${imageId}-thumb.webp`,
    large: `products/${productId}/${imageId}-large.webp`,
  };
}
