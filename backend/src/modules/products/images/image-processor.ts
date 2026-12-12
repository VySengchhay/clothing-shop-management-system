import { HttpStatus } from '@nestjs/common';
import sharp, { type Metadata } from 'sharp';
import { AppError } from '../../../common/errors/app-error.js';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_IMAGES_PER_PRODUCT = 8;

const ACCEPTED_FORMATS = new Set(['jpeg', 'png', 'webp', 'avif', 'heif', 'gif', 'tiff']);

/** 4:5 is the usual portrait ratio for clothing photos; images are never enlarged or cropped. */
const THUMB = { width: 400, height: 500, quality: 80 };
const LARGE = { width: 1200, height: 1500, quality: 82 };

export interface ProcessedImage {
  thumb: Buffer;
  large: Buffer;
  width: number;
  height: number;
}

/**
 * Checks that the bytes really are an image (the file name and Content-Type are not trusted),
 * turns it upright from the phone's EXIF rotation, strips metadata (GPS location!) and makes two
 * WebP sizes. sharp runs on libuv's thread pool, so other requests are not blocked.
 */
export async function processProductImage(
  input: Buffer,
  fileName: string,
): Promise<ProcessedImage> {
  const invalid = (reason: string) =>
    new AppError('INVALID_IMAGE', `${fileName}: ${reason}`, HttpStatus.BAD_REQUEST, { fileName });

  let metadata: Metadata;
  try {
    // limitInputPixels guards against "decompression bombs" (tiny file, gigantic picture).
    metadata = await sharp(input, { limitInputPixels: 50_000_000 }).metadata();
  } catch {
    throw invalid('not a readable image');
  }
  if (!metadata.format || !ACCEPTED_FORMATS.has(metadata.format)) {
    throw invalid('use a JPEG, PNG, WebP, AVIF or HEIC photo');
  }
  if ((metadata.width ?? 0) < 200 || (metadata.height ?? 0) < 200) {
    throw invalid('the image is too small (at least 200 × 200 pixels)');
  }

  const base = () => sharp(input, { limitInputPixels: 50_000_000, animated: false }).rotate();
  const [thumb, large] = await Promise.all([
    base()
      .resize({ width: THUMB.width, height: THUMB.height, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: THUMB.quality })
      .toBuffer(),
    base()
      .resize({ width: LARGE.width, height: LARGE.height, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: LARGE.quality })
      .toBuffer({ resolveWithObject: true }),
  ]);
  return { thumb, large: large.data, width: large.info.width, height: large.info.height };
}
