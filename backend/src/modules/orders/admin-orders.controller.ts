import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../../common/auth/auth.decorators.js';
import { Role } from '../../generated/prisma/enums.js';
import { AuditService } from '../audit/audit.service.js';
import { AdminOrdersService } from './admin-orders.service.js';
import {
  adminOrdersQuerySchema,
  orderIdParam,
  pickupCodeSchema,
  pickupSchema,
  resolveIssueSchema,
  type AdminOrdersQuery,
  type Pickup,
  type ResolveIssue,
} from './orders.schemas.js';
import { ReceiptService } from './receipt.service.js';
import { RateLimit } from '../../common/http/rate-limit.decorator.js';

@ApiTags('admin: orders')
@ApiBearerAuth()
@Roles(Role.ADMIN, Role.STAFF)
@Controller('admin/orders')
export class AdminOrdersController {
  constructor(
    private readonly orders: AdminOrdersService,
    private readonly receipts: ReceiptService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @ApiOperation({
    summary:
      'All orders (POS + online): filter by channel, status, customer, dates, issue, overdue; search number/code/name/phone',
  })
  list(@Query({ schema: adminOrdersQuerySchema }) query: AdminOrdersQuery) {
    return this.orders.list(query);
  }

  @Get('counts')
  @ApiOperation({
    summary:
      'Badges for the staff home: to prepare, ready, overdue pickups, issues, awaiting payment',
  })
  counts() {
    return this.orders.counts();
  }

  @RateLimit('pickup')
  @Get('pickup/:code')
  @ApiOperation({
    summary: 'Find an order by the pickup code the customer shows (before handing over)',
  })
  findByPickupCode(@Param('code', { schema: pickupCodeSchema }) code: string) {
    return this.orders.findByPickupCode(code);
  }

  @RateLimit('pickup')
  @Post('pickup')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Hand over a paid online order: checks the pickup code → PICKED_UP' })
  pickup(@CurrentUser('id') staffId: string, @Body({ schema: pickupSchema }) body: Pickup) {
    return this.orders.pickup(staffId, body.code);
  }

  @Get(':id')
  @ApiOperation({ summary: 'One order with items, payments, change given, issue, pickup deadline' })
  get(@Param('id', { schema: orderIdParam }) id: string) {
    return this.orders.get(id);
  }

  @Get(':id/history')
  @ApiOperation({
    summary: 'Timeline of an order: checkout, payment, ready, pickup, issues and their notes',
  })
  async history(@Param('id', { schema: orderIdParam }) id: string) {
    await this.orders.get(id); // 404 for an unknown order
    return this.audit.history('order', id);
  }

  @Get(':id/receipt')
  @ApiOperation({ summary: 'Receipt data to print (paid orders only)' })
  receipt(@Param('id', { schema: orderIdParam }) id: string) {
    return this.receipts.forStaff(id);
  }

  @Post(':id/ready')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'A paid online order is packed and waiting at the counter' })
  markReady(@CurrentUser('id') staffId: string, @Param('id', { schema: orderIdParam }) id: string) {
    return this.orders.markReady(staffId, id);
  }

  @Post(':id/resolve-issue')
  @HttpCode(HttpStatus.OK)
  @Roles(Role.ADMIN)
  @ApiOperation({
    summary: 'ADMIN: record what was done about an issue (e.g. the refund) and clear it',
  })
  resolveIssue(
    @CurrentUser('id') adminId: string,
    @Param('id', { schema: orderIdParam }) id: string,
    @Body({ schema: resolveIssueSchema }) body: ResolveIssue,
  ) {
    return this.orders.resolveIssue(adminId, id, body.note);
  }
}
