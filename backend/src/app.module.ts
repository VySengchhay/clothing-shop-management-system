import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { HttpExceptionFilter } from './common/filters/http-exception.filter.js';
import { ResponseEnvelopeInterceptor } from './common/interceptors/response-envelope.interceptor.js';
import { validateEnv } from './config/env.schema.js';
import { CacheModule } from './infra/cache/cache.module.js';
import { IdempotencyModule } from './infra/idempotency/idempotency.module.js';
import { PrismaModule } from './infra/prisma/prisma.module.js';
import { RedisModule } from './infra/redis/redis.module.js';
import { StorageModule } from './infra/storage/storage.module.js';
import { AuditModule } from './modules/audit/audit.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { CartModule } from './modules/cart/cart.module.js';
import { CategoriesModule } from './modules/categories/categories.module.js';
import { CustomersModule } from './modules/customers/customers.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { InventoryModule } from './modules/inventory/inventory.module.js';
import { OrdersModule } from './modules/orders/orders.module.js';
import { RateLimitModule } from './infra/rate-limit/rate-limit.module.js';
import { ReportsModule } from './modules/reports/reports.module.js';
import { PaymentsModule } from './modules/payments/payments.module.js';
import { ProductsModule } from './modules/products/products.module.js';
import { UsersModule } from './modules/users/users.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, cache: true, validate: validateEnv }),

    // Infrastructure
    PrismaModule,
    RedisModule,
    RateLimitModule,
    CacheModule,
    StorageModule,
    IdempotencyModule,

    // Features (AuthModule first: its global guards protect every route)
    AuthModule,
    AuditModule,
    HealthModule,
    UsersModule,
    CategoriesModule,
    ProductsModule,
    InventoryModule,
    CustomersModule,
    OrdersModule,
    CartModule,
    // Jobs read process.env here: ConfigModule has loaded .env by the time modules are imported.
    ReportsModule,
    PaymentsModule.register({ jobs: process.env.JOBS_ENABLED !== 'false' }),
  ],
  providers: [
    { provide: APP_FILTER, useClass: HttpExceptionFilter },
    { provide: APP_INTERCEPTOR, useClass: ResponseEnvelopeInterceptor },
  ],
})
export class AppModule {}
