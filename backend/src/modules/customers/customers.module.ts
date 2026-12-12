import { Module } from '@nestjs/common';
import { AdminCustomersController, MyCustomerController } from './customers.controller.js';
import { CustomersService } from './customers.service.js';

@Module({
  controllers: [AdminCustomersController, MyCustomerController],
  providers: [CustomersService],
  /** Orders use ensureForUser() at checkout. */
  exports: [CustomersService],
})
export class CustomersModule {}
