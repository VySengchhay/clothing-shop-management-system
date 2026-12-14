import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Public, Roles } from '../../common/auth/auth.decorators.js';
import { Paginated } from '../../common/http/paginated.js';
import { slugSchema } from '../../common/slug.js';
import { Role } from '../../generated/prisma/enums.js';
import {
  adminProductsQuerySchema,
  bestSellersQuerySchema,
  type BestSellersQuery,
  createProductSchema,
  createVariantSchema,
  idParam,
  saleSchema,
  type Sale,
  storeFiltersQuerySchema,
  storeProductsQuerySchema,
  type StoreFiltersQuery,
  updateProductSchema,
  updateVariantSchema,
  type AdminProductsQuery,
  type CreateProduct,
  type CreateVariant,
  type StoreProductsQuery,
  type UpdateProduct,
  type UpdateVariant,
} from './products.schemas.js';
import { ProductsService } from './products.service.js';
import { VariantsService } from './variants.service.js';

@ApiTags('store')
@Public()
@Controller('store/products')
export class StoreProductsController {
  constructor(private readonly products: ProductsService) {}

  @Get()
  @ApiOperation({
    summary: 'Browse and search products (category, size, color, price range, in stock, sort)',
  })
  async list(@Query({ schema: storeProductsQuerySchema }) query: StoreProductsQuery) {
    const { items, total } = await this.products.storeList(query);
    return new Paginated(items, total, query);
  }

  @Get('filters')
  @ApiOperation({
    summary: 'Sizes, colours and price range available in a category or search (for filter menus)',
  })
  filters(@Query({ schema: storeFiltersQuerySchema }) query: StoreFiltersQuery) {
    return this.products.storeFilters(query);
  }

  @Get('best-sellers')
  @ApiOperation({ summary: 'Most pieces sold in the last 30 days, best first' })
  bestSellers(@Query({ schema: bestSellersQuerySchema }) query: BestSellersQuery) {
    return this.products.storeBestSellers(query);
  }

  @Get(':slug')
  @ApiOperation({ summary: 'Product page: sizes, colors, prices, availability, images' })
  detail(@Param('slug', { schema: slugSchema }) slug: string) {
    return this.products.storeDetail(slug);
  }
}

@ApiTags('store')
@Public()
@Controller('store/home')
export class StoreHomeController {
  constructor(private readonly products: ProductsService) {}

  @Get()
  @ApiOperation({
    summary: 'Home page in one call: featured, new arrivals, sale, best sellers, categories',
  })
  home() {
    return this.products.storeHome();
  }
}

/**
 * Staff may add and edit products and variants ("updates product information when
 * authorized"); only admins delete.
 */
@ApiTags('admin: catalog')
@ApiBearerAuth()
@Roles(Role.ADMIN, Role.STAFF)
@Controller('admin')
export class AdminProductsController {
  constructor(
    private readonly products: ProductsService,
    private readonly variants: VariantsService,
  ) {}

  @Get('products')
  @ApiOperation({
    summary: 'Products with stock totals (search name/SKU/barcode, low stock filter)',
  })
  list(@Query({ schema: adminProductsQuerySchema }) query: AdminProductsQuery) {
    return this.products.adminList(query);
  }

  @Get('products/:id')
  @ApiOperation({ summary: 'One product with every variant' })
  get(@Param('id', { schema: idParam }) id: string) {
    return this.products.adminGet(id);
  }

  @Post('products')
  @ApiOperation({ summary: 'Create a product, optionally with variants and opening stock' })
  create(
    @CurrentUser('id') actorId: string,
    @Body({ schema: createProductSchema }) body: CreateProduct,
  ) {
    return this.products.create(actorId, body);
  }

  @Patch('products/:id')
  @ApiOperation({ summary: 'Edit name, description, category, base price, visibility' })
  update(
    @CurrentUser('id') actorId: string,
    @Param('id', { schema: idParam }) id: string,
    @Body({ schema: updateProductSchema }) body: UpdateProduct,
  ) {
    return this.products.update(actorId, id, body);
  }

  @Put('products/:id/sale')
  @ApiOperation({ summary: 'Put on sale: percent off every size and colour, optional start/end' })
  setSale(
    @CurrentUser('id') actorId: string,
    @Param('id', { schema: idParam }) id: string,
    @Body({ schema: saleSchema }) body: Sale,
  ) {
    return this.products.setSale(actorId, id, body);
  }

  @Delete('products/:id/sale')
  @ApiOperation({ summary: 'End the sale now (normal prices)' })
  endSale(@CurrentUser('id') actorId: string, @Param('id', { schema: idParam }) id: string) {
    return this.products.endSale(actorId, id);
  }

  @Delete('products/:id')
  @Roles(Role.ADMIN)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete a product (kept for old orders, hidden everywhere)' })
  remove(@CurrentUser('id') actorId: string, @Param('id', { schema: idParam }) id: string) {
    return this.products.remove(actorId, id);
  }

  @Post('products/:id/variants')
  @ApiOperation({ summary: 'Add a size/color (SKU generated if missing)' })
  addVariant(
    @CurrentUser('id') actorId: string,
    @Param('id', { schema: idParam }) productId: string,
    @Body({ schema: createVariantSchema }) body: CreateVariant,
  ) {
    return this.variants.create(actorId, productId, body);
  }

  @Patch('variants/:id')
  @ApiOperation({
    summary: 'Edit a variant (price override, SKU, barcode, low-stock level, active)',
  })
  updateVariant(
    @CurrentUser('id') actorId: string,
    @Param('id', { schema: idParam }) id: string,
    @Body({ schema: updateVariantSchema }) body: UpdateVariant,
  ) {
    return this.variants.update(actorId, id, body);
  }

  @Delete('variants/:id')
  @Roles(Role.ADMIN)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete a never-sold variant (409 VARIANT_HAS_SALES otherwise)' })
  removeVariant(@CurrentUser('id') actorId: string, @Param('id', { schema: idParam }) id: string) {
    return this.variants.remove(actorId, id);
  }
}
