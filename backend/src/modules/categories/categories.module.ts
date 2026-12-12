import { Module } from '@nestjs/common';
import { AdminCategoriesController, StoreCategoriesController } from './categories.controller.js';
import { CategoriesService } from './categories.service.js';

@Module({
  controllers: [StoreCategoriesController, AdminCategoriesController],
  providers: [CategoriesService],
})
export class CategoriesModule {}
