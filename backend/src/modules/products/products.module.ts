import { Module } from '@nestjs/common';
import { ProductImageUrls } from './product-image-urls.js';
import { AdminProductsController, StoreProductsController } from './products.controller.js';
import { ProductsService } from './products.service.js';
import { VariantsService } from './variants.service.js';

@Module({
  controllers: [StoreProductsController, AdminProductsController],
  providers: [ProductsService, VariantsService, ProductImageUrls],
  exports: [ProductsService, ProductImageUrls],
})
export class ProductsModule {}
