import { Controller, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/auth/auth.decorators.js';
import { orderIdParam } from '../orders/orders.schemas.js';
import { PaymentsService } from './payments.service.js';
import { RateLimit } from '../../common/http/rate-limit.decorator.js';

/**
 * Paying an online order with Bakong KHQR:
 *   1. POST /me/orders/:id/pay/bakong  → the QR string; show it as a QR code with a countdown
 *   2. GET  /me/orders/:id/payment     → poll every 3 s until orderStatus is PAID (pickupCode)
 *                                        or EXPIRED
 * In mock mode, POST /me/orders/:id/payment/mock-pay plays "the customer paid".
 */
@ApiTags('me')
@ApiBearerAuth()
@Controller('me/orders/:id')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @RateLimit('payment')
  @Post('pay/bakong')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Get the Bakong KHQR to pay this order (same QR if asked again)' })
  start(@CurrentUser('id') userId: string, @Param('id', { schema: orderIdParam }) orderId: string) {
    return this.payments.startBakong(userId, orderId);
  }

  @RateLimit('paymentStatus')
  @Get('payment')
  @ApiOperation({ summary: 'Payment status; poll every 3 s while the QR is shown' })
  status(
    @CurrentUser('id') userId: string,
    @Param('id', { schema: orderIdParam }) orderId: string,
  ) {
    return this.payments.status(userId, orderId);
  }

  @RateLimit('payment')
  @Post('payment/mock-pay')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'MOCK MODE ONLY: pretend the customer paid the QR (404 in live mode)' })
  mockPay(
    @CurrentUser('id') userId: string,
    @Param('id', { schema: orderIdParam }) orderId: string,
  ) {
    return this.payments.simulatePaid(userId, orderId);
  }
}
