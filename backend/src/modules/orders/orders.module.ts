import { Module } from '@nestjs/common';
import { CustomersModule } from '../customers/customers.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { AdminOrdersController } from './admin-orders.controller.js';
import { AdminOrdersService } from './admin-orders.service.js';
import { CheckoutController } from './checkout/checkout.controller.js';
import { CheckoutService } from './checkout/checkout.service.js';
import { MyOrdersService } from './checkout/my-orders.service.js';
import { OrderNumberService } from './order-number.service.js';
import { PosController } from './pos/pos.controller.js';
import { PosService } from './pos/pos.service.js';
import { ReceiptService } from './receipt.service.js';

@Module({
  imports: [InventoryModule, CustomersModule],
  controllers: [PosController, AdminOrdersController, CheckoutController],
  providers: [
    OrderNumberService,
    PosService,
    AdminOrdersService,
    CheckoutService,
    MyOrdersService,
    ReceiptService,
  ],
  exports: [OrderNumberService],
})
export class OrdersModule {}
