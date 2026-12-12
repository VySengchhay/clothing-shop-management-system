import { Body, Controller, Get, HttpCode, HttpStatus, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../../common/auth/auth.decorators.js';
import { Role } from '../../generated/prisma/enums.js';
import {
  adjustSchema,
  lowStockQuerySchema,
  movementsQuerySchema,
  stockInSchema,
  type Adjust,
  type LowStockQuery,
  type MovementsQuery,
  type StockIn,
} from './inventory.schemas.js';
import { InventoryService } from './inventory.service.js';

@ApiTags('admin: inventory')
@ApiBearerAuth()
@Roles(Role.ADMIN, Role.STAFF)
@Controller('admin/inventory')
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}

  @Get('summary')
  @ApiOperation({ summary: 'Units in stock, out-of-stock and low-stock counts, retail value' })
  summary() {
    return this.inventory.summary();
  }

  @Get('low-stock')
  @ApiOperation({
    summary: 'Sizes/colors at or below their low-stock level (outOfStock=true: only 0)',
  })
  lowStock(@Query({ schema: lowStockQuerySchema }) query: LowStockQuery) {
    return this.inventory.lowStock(query);
  }

  @Get('movements')
  @ApiOperation({ summary: 'Stock history (filter by variant, product, type, date range)' })
  movements(@Query({ schema: movementsQuerySchema }) query: MovementsQuery) {
    return this.inventory.movements(query);
  }

  @Post('stock-in')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Goods received: add stock to one or more sizes/colors' })
  stockIn(@CurrentUser('id') actorId: string, @Body({ schema: stockInSchema }) body: StockIn) {
    return this.inventory.stockIn(actorId, body);
  }

  @Post('adjust')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Correct stock: mode "set" (stocktake count) or "delta" (+/−), with a reason',
  })
  adjust(@CurrentUser('id') actorId: string, @Body({ schema: adjustSchema }) body: Adjust) {
    return this.inventory.adjust(actorId, body);
  }
}
