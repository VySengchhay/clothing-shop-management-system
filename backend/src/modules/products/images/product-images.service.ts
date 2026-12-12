import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { AppError } from '../../../common/errors/app-error.js';
import { CatalogCacheService } from '../../../infra/cache/catalog-cache.service.js';
import { productImageKeys } from '../../../infra/storage/media-keys.js';
import { StorageService } from '../../../infra/storage/storage.service.js';
import { PrismaService } from '../../../infra/prisma/prisma.service.js';
import { AuditService } from '../../audit/audit.service.js';
import { ProductImageUrls } from '../product-image-urls.js';
import { productNotFound } from '../products.service.js';
import {
  MAX_IMAGES_PER_PRODUCT,
  processProductImage,
  type ProcessedImage,
} from './image-processor.js';

export interface UploadedFileLike {
  originalname: string;
  buffer: Buffer;
}

export interface ProductImageResponse {
  id: string;
  thumbUrl: string;
  url: string;
  alt: string | null;
  isPrimary: boolean;
  sortOrder: number;
}

const imageNotFound = () =>
  new AppError('IMAGE_NOT_FOUND', 'Image not found.', HttpStatus.NOT_FOUND);

@Injectable()
export class ProductImagesService {
  private readonly logger = new Logger(ProductImagesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly urls: ProductImageUrls,
    private readonly cache: CatalogCacheService,
    private readonly audit: AuditService,
  ) {}

  async list(productId: string): Promise<ProductImageResponse[]> {
    const rows = await this.prisma.productImage.findMany({
      where: { productId },
      orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
    return rows.map((row) => ({
      id: row.id,
      thumbUrl: this.urls.url(row.keyThumb),
      url: this.urls.url(row.keyLarge),
      alt: row.alt,
      isPrimary: row.isPrimary,
      sortOrder: row.sortOrder,
    }));
  }

  /**
   * Upload 1–8 photos. All are checked and resized before anything is stored; S3 uploads happen
   * outside the database transaction, and are deleted again if saving the rows fails.
   */
  async upload(actorId: string, productId: string, files: UploadedFileLike[]) {
    if (!this.storage.enabled) {
      throw new AppError(
        'STORAGE_NOT_CONFIGURED',
        'File storage is not available.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    if (files.length === 0) {
      throw new AppError(
        'NO_FILES',
        'Choose at least one photo (form field "files").',
        HttpStatus.BAD_REQUEST,
      );
    }
    const product = await this.prisma.product.findFirst({
      where: { id: productId, deletedAt: null },
      select: { id: true, name: true, _count: { select: { images: true } } },
    });
    if (!product) throw productNotFound();
    this.assertRoom(product._count.images, files.length);

    const processed: (ProcessedImage & { id: string })[] = [];
    for (const file of files) {
      processed.push({
        id: randomUUID(),
        ...(await processProductImage(file.buffer, file.originalname)),
      });
    }

    const uploadedKeys: string[] = [];
    try {
      await Promise.all(
        processed.map(async (image) => {
          const keys = productImageKeys(productId, image.id);
          await this.storage.put(keys.thumb, image.thumb, 'image/webp');
          uploadedKeys.push(keys.thumb);
          await this.storage.put(keys.large, image.large, 'image/webp');
          uploadedKeys.push(keys.large);
        }),
      );

      await this.prisma.$transaction(async (tx) => {
        const existing = await tx.productImage.findMany({
          where: { productId },
          select: { isPrimary: true, sortOrder: true },
        });
        this.assertRoom(existing.length, processed.length); // again, inside the transaction
        const hasPrimary = existing.some((image) => image.isPrimary);
        const nextOrder = existing.reduce((max, image) => Math.max(max, image.sortOrder + 1), 0);

        await tx.productImage.createMany({
          data: processed.map((image, index) => {
            const keys = productImageKeys(productId, image.id);
            return {
              id: image.id,
              productId,
              keyThumb: keys.thumb,
              keyLarge: keys.large,
              alt: product.name,
              sortOrder: nextOrder + index,
              isPrimary: !hasPrimary && index === 0,
            };
          }),
        });
        await this.audit.record(
          {
            userId: actorId,
            action: 'product_image.upload',
            entity: 'product',
            entityId: productId,
            after: { imageIds: processed.map((image) => image.id) },
          },
          tx,
        );
      });
    } catch (error) {
      await this.storage.deleteMany(uploadedKeys);
      throw error;
    }

    await this.cache.invalidate();
    return this.list(productId);
  }

  /** Change the alt text, or make an image the main one shown in the store. */
  async update(
    actorId: string,
    productId: string,
    imageId: string,
    input: { alt?: string; isPrimary?: true },
  ) {
    await this.prisma.$transaction(async (tx) => {
      const image = await tx.productImage.findFirst({ where: { id: imageId, productId } });
      if (!image) throw imageNotFound();
      if (input.isPrimary) {
        await tx.productImage.updateMany({ where: { productId }, data: { isPrimary: false } });
      }
      await tx.productImage.update({ where: { id: imageId }, data: input });
      await this.audit.record(
        {
          userId: actorId,
          action: 'product_image.update',
          entity: 'product',
          entityId: productId,
          after: { imageId, ...input },
        },
        tx,
      );
    });
    await this.cache.invalidate();
    return this.list(productId);
  }

  /** Set the display order: every image of the product, listed once. */
  async reorder(actorId: string, productId: string, imageIds: string[]) {
    await this.prisma.$transaction(async (tx) => {
      const current = await tx.productImage.findMany({
        where: { productId },
        select: { id: true },
      });
      const same =
        current.length === imageIds.length && current.every((image) => imageIds.includes(image.id));
      if (!same) {
        throw new AppError(
          'INVALID_ORDER',
          'Send every image id of this product exactly once.',
          HttpStatus.BAD_REQUEST,
        );
      }
      for (const [index, id] of imageIds.entries()) {
        await tx.productImage.update({ where: { id }, data: { sortOrder: index } });
      }
      await this.audit.record(
        {
          userId: actorId,
          action: 'product_image.reorder',
          entity: 'product',
          entityId: productId,
          after: { imageIds },
        },
        tx,
      );
    });
    await this.cache.invalidate();
    return this.list(productId);
  }

  async remove(actorId: string, productId: string, imageId: string) {
    const removed = await this.prisma.$transaction(async (tx) => {
      const image = await tx.productImage.findFirst({ where: { id: imageId, productId } });
      if (!image) throw imageNotFound();
      await tx.productImage.delete({ where: { id: imageId } });
      if (image.isPrimary) {
        const next = await tx.productImage.findFirst({
          where: { productId },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        });
        if (next)
          await tx.productImage.update({ where: { id: next.id }, data: { isPrimary: true } });
      }
      await this.audit.record(
        {
          userId: actorId,
          action: 'product_image.delete',
          entity: 'product',
          entityId: productId,
          before: { imageId },
        },
        tx,
      );
      return image;
    });
    // After the row is gone: a failure here only leaves an unused file behind.
    await this.storage.deleteMany([removed.keyThumb, removed.keyLarge]);
    await this.cache.invalidate();
    return this.list(productId);
  }

  private assertRoom(existing: number, adding: number): void {
    if (existing + adding > MAX_IMAGES_PER_PRODUCT) {
      throw new AppError(
        'TOO_MANY_IMAGES',
        `A product can have at most ${MAX_IMAGES_PER_PRODUCT} photos (it has ${existing}).`,
        HttpStatus.CONFLICT,
        { existing, adding, max: MAX_IMAGES_PER_PRODUCT },
      );
    }
  }
}
