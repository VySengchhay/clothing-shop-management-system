import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module.js';
import { AdminOrdersController } from './admin-orders.controller.js';
import { AdminOrdersService } from './admin-orders.service.js';
import { OrderNumberService } from './order-number.service.js';
import { PosController } from './pos/pos.controller.js';
import { PosService } from './pos/pos.service.js';

@Module({
  imports: [InventoryModule],
  controllers: [PosController, AdminOrdersController],
  providers: [OrderNumberService, PosService, AdminOrdersService],
  exports: [OrderNumberService],
})
export class OrdersModule {}
