import { Body, Controller, Get, Headers, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../../../common/auth/auth.decorators.js';
import { parseIdempotencyKey } from '../../../infra/idempotency/idempotency.service.js';
import { Role } from '../../../generated/prisma/enums.js';
import { createSaleSchema, scanQuerySchema, type CreateSale } from './pos.schemas.js';
import { PosService } from './pos.service.js';

@ApiTags('admin: POS')
@ApiBearerAuth()
@Roles(Role.ADMIN, Role.STAFF)
@Controller('admin/pos')
export class PosController {
  constructor(private readonly pos: PosService) {}

  @Get('scan')
  @ApiOperation({ summary: 'Barcode scanner / SKU entry → item with price and stock' })
  scan(@Query({ schema: scanQuerySchema }) query: { code: string }) {
    return this.pos.scan(query.code);
  }

  @Post('sales')
  @ApiOperation({
    summary: 'Counter sale paid in cash: totals from the server, stock checked and reduced',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description:
      'A new random id per sale (e.g. crypto.randomUUID()). Sending it again returns the same sale.',
  })
  create(
    @CurrentUser('id') cashierId: string,
    @Body({ schema: createSaleSchema }) body: CreateSale,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.pos.createSale(cashierId, body, parseIdempotencyKey(idempotencyKey));
  }
}
