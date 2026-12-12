import { Module } from '@nestjs/common';
import { InventoryController } from './inventory.controller.js';
import { InventoryService } from './inventory.service.js';

@Module({
  controllers: [InventoryController],
  providers: [InventoryService],
  /** Orders use applyMovement() to take stock when a sale is paid. */
  exports: [InventoryService],
})
export class InventoryModule {}
