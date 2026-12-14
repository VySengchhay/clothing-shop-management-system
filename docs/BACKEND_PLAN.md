# Backend Plan

## 1. Scope

- One shop only, USD only, English only.
- **Online store:** customers must log in (Google or Telegram) before checkout, pay with Bakong KHQR, and **pick up at the shop** (no delivery).
- **POS:** staff sell at the counter, paid by cash (or KHQR).
- Sale prices: percent off per product (optional start and end). No discount codes. No customer notifications for now (status is shown on the website).
- **A paid order cannot be cancelled.**

## 2. Stack

| Layer | Choice |
|---|---|
| Runtime | Node.js 22 LTS, TypeScript, npm |
| Framework | NestJS 12, ESM (modular monolith) |
| ORM | Prisma 7 (`prisma.config.ts`, `@prisma/adapter-pg`) |
| Database | PostgreSQL 16 |
| Redis | BullMQ jobs, cache, shared rate limit, checkout stock hold |
| Storage | AWS S3 (`@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`), RustFS (S3-compatible) in dev |
| Uploads | Multer (memory storage) + `sharp` (resize to WebP) |
| Validation | Zod (`StandardSchemaValidationPipe`, `@Body({ schema })`) |
| Config | `@nestjs/config` with env validation (app will not start with missing values) |
| Docs | `@nestjs/swagger` at `/docs` |
| Health | `@nestjs/terminus`: `/health` (liveness), `/ready` (PostgreSQL + Redis) |
| Security | `helmet`, `@nestjs/throttler` (Redis store), CORS whitelist |
| Logging | Nest `ConsoleLogger` (JSON lines in production, `LOG_JSON=true`) |
| Tests | Vitest + Supertest |

## 3. Authentication

- **Google:** Authorization Code flow + PKCE + state + nonce with `openid-client` (code exchanged on the server; `id_token` issuer, audience, expiry and nonce validated; `email_verified` required). Google redirects to the **API** (`/api/v1/auth/google/callback`), which sets the refresh cookie and redirects to the frontend. Users are identified by Google `sub`; an existing user with the same verified email is linked.
- **Telegram:** Telegram Login Widget (redirect or JavaScript mode). Verify `hash` with HMAC-SHA256 (key = SHA256(bot token)) over every field, timing-safe; reject `auth_date` older than 1 h; each signed payload usable once (Redis). Telegram shares no email, so Telegram users are matched by Telegram id, and staff invites by Telegram username. Staff can link Telegram to their Google account.
- **Our tokens:** access JWT signed with `jose` (HS256, 15 min, `Authorization` header) + opaque refresh token (30 days, httpOnly cookie, stored as SHA-256, rotated on every use; reuse of a rotated token after 20 s revokes the whole family). The role is read from the database on every request, so role changes and disabled accounts apply immediately.
- One user can link several identities (`AuthAccount`).
- **Roles:** `ADMIN`, `STAFF`, `CUSTOMER`. First admin comes from `SUPER_ADMIN_EMAIL`. Staff join through `StaffInvite` (email or Telegram username + role). Everyone else becomes `CUSTOMER`.

## 4. Database

| Table | Main fields |
|---|---|
| `User` | id (uuid), email, name, avatarUrl, role, status (ACTIVE/DISABLED), lastLoginAt |
| `AuthAccount` | provider (GOOGLE/TELEGRAM), providerUserId, userId — unique(provider, providerUserId) |
| `RefreshToken` | tokenHash, userId, familyId, expiresAt, revokedAt, userAgent, ip |
| `StaffInvite` | email / telegramUsername, role, invitedById, acceptedAt, expiresAt |
| `Category` | name, slug, parentId, isActive, sortOrder |
| `Product` | name, slug, description, categoryId, basePrice, isActive, deletedAt |
| `ProductVariant` | sku (unique), size, color, price (optional override), stockQuantity, lowStockThreshold (default 5), barcode |
| `ProductImage` | productId, s3KeyThumb, s3KeyLarge, sortOrder, isPrimary (max 8 per product) |
| `Customer` | name, phone, email, userId (optional), note |
| `Cart` / `CartItem` | userId, variantId, quantity |
| `Order` | orderNo (ORD-YYYYMMDD-0001), channel (POS/ONLINE), status, customerId, createdById, subtotal, total, currency (USD), pickupCode, paidAt, readyAt, pickedUpAt |
| `OrderItem` | variantId, productName, sku, size, color (snapshots), quantity, unitPrice, lineTotal |
| `Payment` | orderId, provider (BAKONG/CASH), status, amount, currency, externalRef (KHQR md5), qrString, expiresAt, rawResponse (JSON) |
| `StockMovement` | variantId, type (IN/SALE/ADJUST), quantity (+/−), reason, orderId, userId |
| `AuditLog` | userId, action, entity, entityId, before, after (JSON) |

Money: `Decimal(12,2)`. Sizes: preset list (XS–XXL) plus custom.

### Order status

```
ONLINE:  PENDING_PAYMENT → PAID → READY_FOR_PICKUP → PICKED_UP
                       ↘ EXPIRED (not paid in 15 min)
POS:     PENDING_PAYMENT → PICKED_UP (paid and handed over at the counter)
```

- A paid order cannot be cancelled.
- If a paid order is not picked up within **7 days**, it is shown as **Overdue** on the admin page (it is not cancelled).

### Business rules (from the system analysis)

1. Product price > 0
2. Sale quantity > 0
3. Quantity ≤ available stock (atomic `UPDATE ... WHERE stock >= qty` inside a transaction)
4. Total = Σ(quantity × unitPrice), always calculated on the server
5. Stock is reduced only when the order becomes PAID
6. Protected routes require the right role

## 5. Bakong KHQR payment

```
Checkout → Order (PENDING_PAYMENT, holds its items 15 min)
        → generate KHQR string + md5 → Payment saved
        → frontend shows QR + countdown, polls payment status
        → BullMQ job checks Bakong "check transaction by md5" every few seconds
        → PAID: one DB transaction (order PAID, stock reduced, StockMovement, pickupCode)
        → not paid in 15 min: EXPIRED, hold released
```

- Built in step 12: `modules/payments/` — `khqr/` (KHQR string, byte-for-byte the same as the official NBC `bakong-khqr` SDK, tested), `bakong/` (live + mock gateways), `payments.jobs.ts` (BullMQ: check open payments every 5 s, expire orders every 30 s).
- `BAKONG_MODE=mock` works with no Bakong credentials (a "simulate paid" button endpoint). `live` needs `BAKONG_ACCOUNT_ID` and `BAKONG_API_TOKEN` and/or `BAKONG_API_EMAIL` (an expired token is renewed automatically with the email). Mock is refused in production.
- Processing is idempotent: the same "paid" result twice changes nothing. One open Bakong payment per order (partial unique index).
- Every payment is checked: account, currency and amount must match, else `issue = PAYMENT_MISMATCH` and the order is not paid.
- Late payment (after the 15 min hold, within `PAYMENT_LATE_GRACE_MINUTES`): PAID if the items are still in stock, otherwise the order stays EXPIRED with `issue = PAID_BUT_OUT_OF_STOCK` for staff to refund — stock never goes below zero.

## 6. Redis usage

| Use | Why |
|---|---|
| BullMQ | Payment check + order expiry; each job runs once even with several VMs |
| Throttler storage | Rate limits shared across all VMs |
| Cache | Product list, categories, product detail (cleared on admin edit) |
| ~~Stock hold~~ | Holds are the unpaid orders themselves (database), see below |

Carts, orders, payments and users are stored in PostgreSQL only.

**Holds (changed during step 11):** a hold is an order in `PENDING_PAYMENT` whose `expiresAt` has not passed. Available = stock − held. Checkout and POS lock the variant rows and check availability in one transaction. This cannot drift from the orders and ends by itself when time is up, unlike a separate Redis counter.

## 7. Folder structure

```
backend/
├── prisma/
│   ├── schema.prisma
│   ├── migrations/
│   └── seed/ (index.ts, admin.seed.ts, catalog.seed.ts)
├── prisma.config.ts
├── src/
│   ├── main.ts
│   ├── app.module.ts
│   ├── config/        env.validation, app, auth, bakong, redis, s3 configs
│   ├── common/        decorators, guards, filters, interceptors, pipes, dto, enums, utils
│   ├── infra/         prisma, redis, queue, storage
│   ├── modules/
│   │   ├── auth/      providers/ (google-oidc, telegram-login), strategies/, token.service
│   │   ├── users/     staff management + invites
│   │   ├── categories/
│   │   ├── products/  admin + store controllers, variants, images
│   │   ├── inventory/
│   │   ├── customers/
│   │   ├── cart/
│   │   ├── orders/    pos.controller, checkout.controller, stock-hold.service
│   │   ├── payments/  providers/ (bakong-khqr, bakong-mock, cash), jobs/
│   │   ├── receipts/
│   │   ├── reports/
│   │   ├── audit/
│   │   └── health/
│   └── types/
├── test/ (e2e/, factories/)
├── Dockerfile
└── .env.example
```

Rule: controller (HTTP only) → service (business rules) → Prisma.

## 8. Build steps

| Step | Work | Done when |
|---|---|---|
| 0 | Repo, `.gitignore`, docs | First commit |
| 1 | NestJS scaffold, config validation, logger, helmet, CORS, `/health` | API runs |
| 2 | Docker Compose: api, postgres, redis, storage (RustFS) | `docker compose up` starts everything |
| 3 | Prisma 7 schema, migration, seed | Tables exist, admin seeded |
| 4 | Google OIDC + JWT/refresh rotation + roles | Google login works |
| 5 | Telegram login, account linking, staff invites | Telegram login works |
| 6 | Categories, products, variants + Redis cache | TC03, TC04, TC07, TC09 |
| 7 | S3 image upload + resize | Images work |
| 8 | Inventory: stock in/adjust, history, low stock | TC10 |
| 9 | Customers | |
| 10 | POS sale (cash) | TC05, TC06 |
| 11 | Cart + online checkout + stock hold | |
| 12 | Bakong KHQR (mock + live) + BullMQ jobs | Mock payment completes an order |
| 13 | Pickup flow, receipts, reports | TC08 |
| 14 | Audit log, rate limits, Swagger polish | |
| 15 | Tests + GitHub Actions CI | CI green |
| 16 | Production Dockerfile + deploy notes | Ready for GCP |
