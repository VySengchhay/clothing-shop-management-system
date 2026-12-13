import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../common/auth/auth.decorators.js';
import { Role } from '../../generated/prisma/enums.js';
import {
  reportRangeSchema,
  topProductsQuerySchema,
  type ReportRange,
  type TopProductsQuery,
} from './reports.schemas.js';
import { ReportsService } from './reports.service.js';

@ApiTags('admin: reports')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('admin/reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('sales')
  @ApiOperation({
    summary: 'ADMIN: sales per local day (default last 30 days), by channel and payment method',
  })
  sales(@Query({ schema: reportRangeSchema }) query: ReportRange) {
    return this.reports.sales(query);
  }

  @Get('top-products')
  @ApiOperation({ summary: 'ADMIN: best-selling products by units or revenue' })
  topProducts(@Query({ schema: topProductsQuerySchema }) query: TopProductsQuery) {
    return this.reports.topProducts(query);
  }

  @Get('inventory')
  @Roles(Role.ADMIN, Role.STAFF)
  @ApiOperation({
    summary: 'Stock now: units, out of stock, low stock, value — overall and per category',
  })
  inventory() {
    return this.reports.inventory();
  }
}
