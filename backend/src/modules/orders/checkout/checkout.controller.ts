import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/auth/auth.decorators.js';
import { parseIdempotencyKey } from '../../../infra/idempotency/idempotency.service.js';
import { orderIdParam } from '../orders.schemas.js';
import {
  checkoutSchema,
  myOrdersQuerySchema,
  type Checkout,
  type MyOrdersQuery,
} from './checkout.schemas.js';
import { CheckoutService } from './checkout.service.js';
import { ReceiptService } from '../receipt.service.js';
import { MyOrdersService } from './my-orders.service.js';
import { RateLimit } from '../../../common/http/rate-limit.decorator.js';

@ApiTags('me')
@ApiBearerAuth()
@Controller('me')
export class CheckoutController {
  constructor(
    private readonly checkoutService: CheckoutService,
    private readonly myOrders: MyOrdersService,
    private readonly receipts: ReceiptService,
  ) {}

  @RateLimit('checkout')
  @Post('checkout')
  @ApiOperation({
    summary: 'Buy the whole cart: creates an order waiting for payment, items held 15 minutes',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description: 'A new random id per checkout. Sending it again returns the same order.',
  })
  checkout(
    @CurrentUser('id') userId: string,
    @Body({ schema: checkoutSchema }) body: Checkout,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.checkoutService.checkout(userId, body, parseIdempotencyKey(idempotencyKey));
  }

  @Get('orders')
  @ApiOperation({ summary: 'My orders, newest first' })
  list(
    @CurrentUser('id') userId: string,
    @Query({ schema: myOrdersQuerySchema }) query: MyOrdersQuery,
  ) {
    return this.myOrders.list(userId, query);
  }

  @Get('orders/:id')
  @ApiOperation({ summary: 'One of my orders (status, items, payment, pickup code once paid)' })
  get(@CurrentUser('id') userId: string, @Param('id', { schema: orderIdParam }) id: string) {
    return this.myOrders.get(userId, id);
  }

  @Get('orders/:id/receipt')
  @ApiOperation({ summary: 'Receipt of one of my paid orders (to print or save)' })
  receipt(@CurrentUser('id') userId: string, @Param('id', { schema: orderIdParam }) id: string) {
    return this.receipts.forCustomer(userId, id);
  }

  @Post('orders/:id/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Cancel an order that is not paid yet (paid orders cannot be cancelled)',
  })
  cancel(@CurrentUser('id') userId: string, @Param('id', { schema: orderIdParam }) id: string) {
    return this.myOrders.cancel(userId, id);
  }
}
