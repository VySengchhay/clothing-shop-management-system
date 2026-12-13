import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { memoryStorage } from 'multer';
import { z } from 'zod';
import { CurrentUser, Roles } from '../../../common/auth/auth.decorators.js';
import { Role } from '../../../generated/prisma/enums.js';
import { idParam } from '../products.schemas.js';
import { MAX_IMAGE_BYTES, MAX_IMAGES_PER_PRODUCT } from './image-processor.js';
import { ProductImagesService } from './product-images.service.js';
import { RateLimit } from '../../../common/http/rate-limit.decorator.js';

const updateImageSchema = z
  .strictObject({
    alt: z.string().trim().max(150).optional(),
    isPrimary: z.literal(true).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Send alt and/or isPrimary: true');

const reorderSchema = z.strictObject({
  imageIds: z.array(z.uuid()).min(1).max(MAX_IMAGES_PER_PRODUCT),
});

@ApiTags('admin: catalog')
@ApiBearerAuth()
@Roles(Role.ADMIN, Role.STAFF)
@Controller('admin/products/:productId/images')
export class ProductImagesController {
  constructor(private readonly images: ProductImagesService) {}

  @Get()
  @ApiOperation({ summary: "A product's photos in display order" })
  list(@Param('productId', { schema: idParam }) productId: string) {
    return this.images.list(productId);
  }

  @RateLimit('upload')
  @Post()
  @ApiOperation({
    summary: `Upload 1–${MAX_IMAGES_PER_PRODUCT} photos (multipart field "files", max 5 MB each)`,
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { files: { type: 'array', items: { type: 'string', format: 'binary' } } },
    },
  })
  @UseInterceptors(
    FilesInterceptor('files', MAX_IMAGES_PER_PRODUCT, {
      storage: memoryStorage(),
      limits: { fileSize: MAX_IMAGE_BYTES, files: MAX_IMAGES_PER_PRODUCT, fields: 5 },
    }),
  )
  upload(
    @CurrentUser('id') actorId: string,
    @Param('productId', { schema: idParam }) productId: string,
    @UploadedFiles() files: Express.Multer.File[] | undefined,
  ) {
    return this.images.upload(actorId, productId, files ?? []);
  }

  @Put('order')
  @ApiOperation({ summary: 'Set the display order (every image id once)' })
  reorder(
    @CurrentUser('id') actorId: string,
    @Param('productId', { schema: idParam }) productId: string,
    @Body({ schema: reorderSchema }) body: z.infer<typeof reorderSchema>,
  ) {
    return this.images.reorder(actorId, productId, body.imageIds);
  }

  @Patch(':imageId')
  @ApiOperation({ summary: 'Edit alt text, or make this the main photo (isPrimary: true)' })
  update(
    @CurrentUser('id') actorId: string,
    @Param('productId', { schema: idParam }) productId: string,
    @Param('imageId', { schema: idParam }) imageId: string,
    @Body({ schema: updateImageSchema }) body: z.infer<typeof updateImageSchema>,
  ) {
    return this.images.update(actorId, productId, imageId, body);
  }

  @Delete(':imageId')
  @ApiOperation({ summary: 'Delete a photo (the next one becomes main if needed)' })
  remove(
    @CurrentUser('id') actorId: string,
    @Param('productId', { schema: idParam }) productId: string,
    @Param('imageId', { schema: idParam }) imageId: string,
  ) {
    return this.images.remove(actorId, productId, imageId);
  }
}
