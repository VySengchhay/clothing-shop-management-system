import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../common/auth/auth.decorators.js';
import { Role } from '../../generated/prisma/enums.js';
import { AdminOrdersService } from './admin-orders.service.js';
import { adminOrdersQuerySchema, orderIdParam, type AdminOrdersQuery } from './orders.schemas.js';

@ApiTags('admin: orders')
@ApiBearerAuth()
@Roles(Role.ADMIN, Role.STAFF)
@Controller('admin/orders')
export class AdminOrdersController {
  constructor(private readonly orders: AdminOrdersService) {}

  @Get()
  @ApiOperation({
    summary:
      'All orders (POS + online): filter by channel, status, customer, dates; search number/code/name/phone',
  })
  list(@Query({ schema: adminOrdersQuerySchema }) query: AdminOrdersQuery) {
    return this.orders.list(query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'One order with items, payments and change given' })
  get(@Param('id', { schema: orderIdParam }) id: string) {
    return this.orders.get(id);
  }
}
