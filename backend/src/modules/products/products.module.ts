import { Module } from '@nestjs/common';
import { ProductImagesController } from './images/product-images.controller.js';
import { ProductImagesService } from './images/product-images.service.js';
import { ProductImageUrls } from './product-image-urls.js';
import { AdminProductsController, StoreProductsController } from './products.controller.js';
import { ProductsService } from './products.service.js';
import { VariantsService } from './variants.service.js';

@Module({
  controllers: [StoreProductsController, AdminProductsController, ProductImagesController],
  providers: [ProductsService, VariantsService, ProductImageUrls, ProductImagesService],
  exports: [ProductsService, ProductImageUrls],
})
export class ProductsModule {}
