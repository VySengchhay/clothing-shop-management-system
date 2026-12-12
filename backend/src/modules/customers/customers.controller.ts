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
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../../common/auth/auth.decorators.js';
import { Role } from '../../generated/prisma/enums.js';
import {
  createCustomerSchema,
  customerIdParam,
  listCustomersQuerySchema,
  lookupQuerySchema,
  updateCustomerSchema,
  updateMyCustomerSchema,
  type CreateCustomer,
  type ListCustomersQuery,
  type UpdateCustomer,
  type UpdateMyCustomer,
} from './customers.schemas.js';
import { CustomersService } from './customers.service.js';

@ApiTags('admin: customers')
@ApiBearerAuth()
@Roles(Role.ADMIN, Role.STAFF)
@Controller('admin/customers')
export class AdminCustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  @ApiOperation({
    summary: 'Customers with order count and total spent (search name/phone/email, type, sort)',
  })
  list(@Query({ schema: listCustomersQuerySchema }) query: ListCustomersQuery) {
    return this.customers.list(query);
  }

  @Get('lookup')
  @ApiOperation({ summary: 'Find a customer by phone at the counter (any format) — 404 if new' })
  lookup(@Query({ schema: lookupQuerySchema }) query: { phone: string }) {
    return this.customers.lookupByPhone(query.phone);
  }

  @Get(':id')
  @ApiOperation({ summary: 'One customer with the 10 latest orders' })
  get(@Param('id', { schema: customerIdParam }) id: string) {
    return this.customers.get(id);
  }

  @Post()
  @ApiOperation({ summary: 'Add a walk-in customer (phone and email optional)' })
  create(
    @CurrentUser('id') actorId: string,
    @Body({ schema: createCustomerSchema }) body: CreateCustomer,
  ) {
    return this.customers.create(actorId, body);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Edit name, phone, email or staff note' })
  update(
    @CurrentUser('id') actorId: string,
    @Param('id', { schema: customerIdParam }) id: string,
    @Body({ schema: updateCustomerSchema }) body: UpdateCustomer,
  ) {
    return this.customers.update(actorId, id, body);
  }

  @Delete(':id')
  @Roles(Role.ADMIN)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete a customer without orders or online account' })
  remove(@CurrentUser('id') actorId: string, @Param('id', { schema: customerIdParam }) id: string) {
    return this.customers.remove(actorId, id);
  }
}

/** The signed-in shopper's own details (any role). */
@ApiTags('me')
@ApiBearerAuth()
@Controller('me/customer')
export class MyCustomerController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  @ApiOperation({ summary: 'My name, pickup phone and purchase summary' })
  get(@CurrentUser('id') userId: string) {
    return this.customers.getMine(userId);
  }

  @Patch()
  @ApiOperation({ summary: 'Change my name or pickup phone' })
  update(
    @CurrentUser('id') userId: string,
    @Body({ schema: updateMyCustomerSchema }) body: UpdateMyCustomer,
  ) {
    return this.customers.updateMine(userId, body);
  }
}
