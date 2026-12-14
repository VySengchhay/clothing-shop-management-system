# API Conventions

## Base URL

- Dev: `http://localhost:4000/api/v1`
- Prod: `https://api.vysengchhay.shop/api/v1`
- Swagger: `/docs` (disabled or protected in production), JSON at `/docs/json`
- Health (no prefix): `GET /health` (liveness), `GET /ready` (PostgreSQL + Redis, 503 when down)

## Success response

```json
{ "data": { ... } }
```

List response:

```json
{
  "data": [ ... ],
  "meta": { "page": 1, "limit": 20, "total": 134, "totalPages": 7 }
}
```

## Error response

```json
{
  "error": {
    "code": "INSUFFICIENT_STOCK",
    "message": "Only 3 left in stock for SKU TS-BLK-M",
    "details": { "sku": "TS-BLK-M", "available": 3, "requested": 5 }
  },
  "requestId": "c0a8..."
}
```

| HTTP | When |
|---|---|
| 400 | Validation failed (`VALIDATION_ERROR`, `details` lists fields) |
| 401 | Not logged in / token expired (`UNAUTHORIZED`) |
| 403 | Wrong role (`FORBIDDEN`) |
| 404 | Not found (`NOT_FOUND`) |
| 409 | Business rule conflict (`INSUFFICIENT_STOCK`, `ORDER_ALREADY_PAID`, ...) |
| 429 | Rate limited |
| 500 | Unexpected error (no internal details leaked) |

## Rate limits

Counted in Redis (shared by all API servers), per signed-in user — or per IP when signed out.

| Routes | Limit |
|---|---|
| Everything else (default) | `RATE_LIMIT_PER_MINUTE` (300) per minute |
| Sign-in, `/auth/refresh`, `/auth/logout` | 20 per minute **per IP** |
| `POST /me/checkout` | 10 per minute |
| `POST …/pay/bakong`, `…/payment/mock-pay` | 20 per minute |
| `GET …/payment` (polling every 3 s) | 60 per minute |
| Pickup code look-up / hand-over | 60 per minute |
| Product photo upload | 30 per minute |
| `/health`, `/ready`, `/media/*` | not limited |

Every limited response has `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset` (seconds). Over the limit: **429** `RATE_LIMITED`, header `Retry-After` and `details.retryAfter` — the frontend shows "Please wait N seconds". If Redis is down, limits are skipped (the shop keeps selling).

## Audit log

Every change by staff, every payment confirmed by the system, every sign-in and every stolen refresh token is recorded with who, when, the client IP and the request id (the `X-Request-Id` of that request, also in the logs).

| Endpoint | Purpose |
|---|---|
| `GET /admin/audit-logs?entity=&entityId=&userId=&action=&from=&to=` | **ADMIN.** `action` is exact (`order.pickup`) or a prefix (`order.*`). Items: `{ action, entity, entityId, user: { id, name, role } \| null (system), before, after, ip, requestId, createdAt }` |
| `GET /admin/orders/:id/history` | ADMIN + STAFF. One order's timeline, oldest first: checkout, paid, ready, pickup, issue resolved (with its note) |

## Pagination, search, sort

`GET /products?page=1&limit=20&search=shirt&categoryId=...&sort=-createdAt`

- `limit` max 100.
- `sort`: field name, `-` prefix for descending.

## Naming

- URLs: plural, kebab-case (`/stock-movements`).
- JSON: camelCase.
- IDs: UUID strings.
- Money: string with 2 decimals (`"12.50"`) plus `currency: "USD"`, so no floating-point errors.
- Dates: ISO 8601 UTC (`2026-12-12T15:30:00.000Z`).

## Sizes

Written the way shops in Cambodia do: **XS, S, M, L, XL, 2XL, 3XL**. "XXL" (any case) is stored as "2XL", "XXXL" as "3XL", so one product never has both. Lists sort sizes XS → 3XL, then numbers (24 → 36), then kids' ages (4Y → 12Y). SKUs keep whatever they were created with.

## Auth

Every route needs `Authorization: Bearer <accessToken>` unless it is public.

**Sign in with Google (full-page redirects, not fetch):**

1. Link the button to `GET /api/v1/auth/google?returnTo=/checkout`
2. After Google, the API sets the refresh cookie and redirects to `FRONTEND_URL/auth/callback?returnTo=/checkout`
3. That page calls `POST /api/v1/auth/refresh` (with `credentials: 'include'`) → `{ data: { accessToken, expiresIn, user } }`, then goes to `returnTo`
4. On failure the API redirects to `FRONTEND_URL/login?error=cancelled|expired|email_unverified|account_disabled|google_failed`

**Sign in with Telegram** (Telegram Login Widget; works only on the domain set with @BotFather `/setdomain`, not on localhost):

- Get the bot name: `GET /auth/telegram/config` → `{ enabled, botUsername }`
- Redirect mode (recommended, same as Google): widget `data-auth-url` = `https://api.vysengchhay.shop/api/v1/auth/telegram/callback?returnTo=/checkout` → the API redirects to `/auth/callback?returnTo=…` or `/login?error=expired|telegram_failed|account_disabled`
- JavaScript mode: widget `data-onauth` → `POST /auth/telegram` with the widget's object as JSON (`credentials: 'include'`) → `{ data: { accessToken, expiresIn, user } }`
- Link Telegram to the signed-in account (e.g. staff who use Google): `POST /auth/telegram/link` (bearer) with the widget's object → 204; 409 `IDENTITY_IN_USE` / `PROVIDER_ALREADY_LINKED`

**Tokens:**

- Access token: JWT, 15 minutes, kept in memory only (never localStorage).
- Refresh token: httpOnly cookie `csm_rt` (path `/api/v1/auth`), 30 days, rotated on every refresh. The frontend cannot read it.
- On page load, call `POST /auth/refresh` to restore the session (401 = not signed in).
- An API call that answers **401 `TOKEN_EXPIRED`** → call `POST /auth/refresh` once (one at a time, shared by all requests) and retry.
- A refresh that answers 401 → the user must sign in again.

| Endpoint | Auth | Purpose |
|---|---|---|
| `GET /auth/google` | public | Start Google sign-in |
| `GET /auth/google/callback` | public | Google returns here |
| `POST /auth/refresh` | cookie | New access token |
| `POST /auth/logout` | cookie | Sign out this device (204) |
| `POST /auth/logout-all` | bearer | Sign out all devices (204) |
| `GET /auth/me` | bearer | Current user `{ id, email, name, avatarUrl, role }` |
| `GET /auth/telegram/config` | public | `{ enabled, botUsername }` for the widget |
| `GET /auth/telegram/callback` | public | Telegram widget redirect target |
| `POST /auth/telegram` | public | Sign in with widget data → session |
| `POST /auth/telegram/link` | bearer | Add Telegram to the current account (204) |

### Admin: users & staff (ADMIN only)

| Endpoint | Purpose |
|---|---|
| `GET /admin/users?role=&status=&search=&page=&limit=` | List users (`search`: name, email or Telegram username) |
| `GET /admin/users/:id` | One user |
| `PATCH /admin/users/:id` | `{ role?, status?, name? }` — 409 `CANNOT_DEMOTE_SELF`, `LAST_ADMIN`; disabling signs the user out everywhere |
| `GET /admin/staff-invites` | Invites with status `PENDING` / `ACCEPTED` / `EXPIRED` |
| `POST /admin/staff-invites` | `{ email }` or `{ telegramUsername }` + `role` (`STAFF` default, or `ADMIN`). Applied at once if the person already has an account; otherwise on their first login (valid 7 days). 409 `ALREADY_HAS_ROLE` |
| `DELETE /admin/staff-invites/:id` | Cancel a pending invite (204) |

User object: `{ id, email, name, avatarUrl, role, status, lastLoginAt, createdAt, loginMethods: ["GOOGLE","TELEGRAM"], telegramUsername }`. Every change is written to the audit log.

**Errors:** 401 `UNAUTHORIZED` (no token), 401 `TOKEN_EXPIRED` (bad/expired token), 401 `INVALID_REFRESH_TOKEN`, 403 `FORBIDDEN` (wrong role), 403 `ACCOUNT_DISABLED`.

## Route groups

| Prefix | Who |
|---|---|
| `/auth/*` | Public |
| `/store/*` | Public catalog |
| `/me/*` | Logged-in user (cart, orders) |
| `/admin/*` | ADMIN / STAFF (some ADMIN only) |

## Catalog

### Store (public, cached in Redis for 5 min; any admin change refreshes it at once)

| Endpoint | Purpose |
|---|---|
| `GET /store/categories` | Active categories as a tree `[{ id, name, slug, children: [...] }]` |
| `GET /store/products` | Product cards. Query: `search`, `category` (slug; a parent includes its sub-categories), `size`, `color`, `minPrice`, `maxPrice`, `inStock=true`, `onSale=true`, `sort=newest\|price_asc\|price_desc\|name\|discount`, `page`, `limit` (max 48) |
| `GET /store/products/filters` | For filter menus: `{ sizes, colors, price: { min, max } }` that exist in a `category` / `search` (sizes in size order) |
| `GET /store/products/best-sellers` | Most pieces sold (paid orders) in the last 30 days, best first. `limit` (max 48, default 24) |
| `GET /store/products/:slug` | Product page: `sizes`, `colors`, `sale`, `variants[{ id, sku, size, color, price, listPrice, inStock, available }]`, `images` |
| `GET /store/home` | The home page in one call: `{ featured, newArrivals, onSale, sale: { products, upToPercent, endsAt } \| null, bestSellers, categories[{ id, name, slug, productCount, image }], shop: { name, address, phone, hours } }` |

Card: `{ id, name, slug, category, priceFrom, priceTo, sale, sizes, colors, inStock, image }`. `available` is exact up to 10 ("Only 3 left"), then 10.

### Sale prices

A product can be on sale: a percent off (1–90) every size and colour, sizes with their own price included, optionally between `startsAt` and `endsAt` (it starts and ends by itself). Prices are rounded half up to the cent and never go below $0.01.

- Every price the store, the bag, checkout and the counter return is the sale price. `sale: { percent, listFrom, listTo, endsAt }` (cards, product page) and `listPrice` (variants, cart lines, scan, order lines) give the price before the sale; both are `null` when not on sale.
- Order lines keep `unitPrice` (paid) and `listPrice` (before the sale); orders and receipts have `savings`.
- `minPrice`/`maxPrice` and the price sorts use the normal price, not the sale price.
- No discount codes.

### Admin (ADMIN + STAFF; delete = ADMIN only)

| Endpoint | Purpose |
|---|---|
| `GET /admin/categories` | All categories with `productCount` |
| `POST /admin/categories` | `{ name, slug?, parentId?, description?, isActive?, sortOrder? }` (ADMIN). Two levels max |
| `PATCH /admin/categories/:id` | Rename, move, hide, re-order (ADMIN) |
| `DELETE /admin/categories/:id` | Only when empty, else 409 `CATEGORY_NOT_EMPTY` (ADMIN) |
| `GET /admin/products` | Query: `search` (name/SKU/barcode), `categoryId`, `isActive`, `lowStock=true`, `page`, `limit` |
| `GET /admin/products/:id` | Product with every variant (`stockQuantity`, `lowStockThreshold`, `isLowStock`, `priceOverride`) |
| `POST /admin/products` | `{ name, categoryId, basePrice, slug?, description?, isActive?, variants?: [{ size, color, sku?, price?, lowStockThreshold?, barcode?, initialStock? }] }` |
| `PATCH /admin/products/:id` | `{ name?, slug?, description?, categoryId?, basePrice?, isActive?, isFeatured? }` (`isFeatured`: large on the home page) |
| `PUT /admin/products/:id/sale` | `{ percent: 1–90, startsAt?, endsAt? }` (ISO times). Audit `product.sale_set` |
| `DELETE /admin/products/:id/sale` | End the sale now. Audit `product.sale_end` |
| `DELETE /admin/products/:id` | Soft delete (ADMIN) |
| `POST /admin/products/:id/variants` | Add a size/color |
| `PATCH /admin/variants/:id` | `{ size?, color?, sku?, price? (null = use base price), lowStockThreshold?, barcode?, isActive? }` |
| `DELETE /admin/variants/:id` | Only if never sold, else 409 `VARIANT_HAS_SALES` (ADMIN) |

Rules: prices are > 0 with at most 2 decimals (send `12.5`, `"12.50"`); sizes are upper-cased (`m` → `M`), colors title-cased (`navy blue` → `Navy Blue`); one variant per size + color. **Stock is never edited on a variant**: it changes only through inventory and sales. SKUs are generated when missing (`SFDJ-IND-32`).

### Product photos (ADMIN + STAFF)

| Endpoint | Purpose |
|---|---|
| `GET /admin/products/:id/images` | Photos in display order |
| `POST /admin/products/:id/images` | `multipart/form-data`, field **`files`** (1–8 files, max 5 MB each; JPEG, PNG, WebP, AVIF, HEIC; at least 200×200) |
| `PATCH /admin/products/:id/images/:imageId` | `{ alt?, isPrimary: true? }` |
| `PUT /admin/products/:id/images/order` | `{ imageIds: [...] }` (every id once) |
| `DELETE /admin/products/:id/images/:imageId` | Delete; the next photo becomes main |

Each photo is turned upright, stripped of metadata (GPS!) and stored as two WebP sizes: `thumbUrl` (fits 400×500, for lists) and `url` (fits 1200×1500, for the product page). The first photo of a product is the main one (`isPrimary`). Max 8 per product (409 `TOO_MANY_IMAGES`); bad files 400 `INVALID_IMAGE`; too large 413.

Image URLs are stable: `…/api/v1/media/products/<id>/<image>-thumb.webp` redirects to a signed storage link (or, with a CDN configured, they point to the CDN directly). Use them as-is in `<img src>`.

### Inventory (ADMIN + STAFF)

| Endpoint | Purpose |
|---|---|
| `GET /admin/inventory/summary` | `{ variants, units, outOfStock, lowStock, retailValue }` |
| `GET /admin/inventory/low-stock?outOfStock=&search=&page=&limit=` | Variants at or below their own `lowStockThreshold`, emptiest first; `search`: product name or SKU |
| `GET /admin/inventory/movements?variantId=&productId=&type=IN\|SALE\|ADJUST&from=&to=` | Stock history, newest first: `{ type, quantity, stockBefore, stockAfter, reason, user, order, product, variant }` |
| `POST /admin/inventory/stock-in` | Goods received: `{ items: [{ variantId, quantity }], note? }` — all lines or none |
| `POST /admin/inventory/adjust` | `{ mode: "set", variantId, quantity, reason, note? }` (stocktake count) or `{ mode: "delta", variantId, quantity: -2, reason, note? }`. `reason`: `COUNT`, `DAMAGED`, `LOST`, `RETURNED_TO_SUPPLIER`, `FOUND`, `OTHER` (needs `note`) |

Stock changes only here and in sales, always one atomic update plus one movement row, so stock always equals the sum of its history. Stock never goes below 0: 409 `INSUFFICIENT_STOCK` with `details: { available, requested }`. Simultaneous sales of the last item: exactly one wins.

### Customers

Phone numbers are accepted in any format (`012 345 678`, `012-345-678`, `+855 12 345 678`) and stored as `+85512345678`; responses also give `phoneDisplay: "012 345 678"`. One phone number belongs to one customer (409 `PHONE_IN_USE`).

**Staff (ADMIN + STAFF; delete = ADMIN)**

| Endpoint | Purpose |
|---|---|
| `GET /admin/customers?search=&type=ONLINE\|WALK_IN&sort=newest\|name\|top_spenders` | List with `orderCount`, `totalSpent`, `lastOrderAt` (paid orders only). `search`: name, email, or part of a phone |
| `GET /admin/customers/lookup?phone=` | At the counter: find by phone, 404 if new |
| `GET /admin/customers/:id` | Details + 10 latest orders |
| `POST /admin/customers` | Walk-in: `{ name, phone?, email?, note? }` |
| `PATCH /admin/customers/:id` | `{ name?, phone? (null removes), email?, note? }` |
| `DELETE /admin/customers/:id` | Only without orders or online account (409 `CUSTOMER_HAS_ORDERS` / `CUSTOMER_HAS_ACCOUNT`) |

**Shopper (signed in)**

| Endpoint | Purpose |
|---|---|
| `GET /me/customer` | My name, email, pickup phone, order count, total spent (created on first use) |
| `PATCH /me/customer` | `{ name?, phone? }` — the pickup phone the shop calls |

### POS — counter sale (ADMIN + STAFF)

| Endpoint | Purpose |
|---|---|
| `GET /admin/pos/scan?code=` | Barcode or SKU → `{ variantId, productName, size, color, price, stockQuantity, forSale }` |
| `POST /admin/pos/sales` | `{ items: [{ variantId, quantity }], customerId? \| newCustomer?: { name, phone? }, payment: { method: "CASH", cashReceived }, note? }` → the order with `payments[0].change` |

- **Prices are never sent**: the server reads them and computes `total = Σ quantity × price` (exact decimals).
- **All or nothing**: if any line is short, nothing is sold (409 `INSUFFICIENT_STOCK` with `available`). Stock goes down in the same transaction.
- Send header **`Idempotency-Key: <new random id per sale>`**: a double click or retry returns the same sale instead of selling twice (409 `REQUEST_IN_PROGRESS` while the first is still saving).
- Units held by online customers who are paying are not sold at the counter.
- A counter sale is paid and handed over at once: status `PICKED_UP`.
- `newCustomer` with a phone that already exists uses that customer.
- Errors: 400 `CASH_NOT_ENOUGH`, 409 `ITEM_NOT_AVAILABLE`, 409 `INSUFFICIENT_STOCK`.
- Order numbers: `ORD-YYYYMMDD-0001`, by the shop's local day (`SHOP_TIMEZONE`, default Asia/Phnom_Penh).

### Orders (ADMIN + STAFF)

| Endpoint | Purpose |
|---|---|
| `GET /admin/orders?channel=POS\|ONLINE&status=&customerId=&from=&to=&search=&issue=&overdue=` | `search`: order number, pickup code, customer name or phone. `issue=ANY\|PAID_BUT_OUT_OF_STOCK\|PAYMENT_MISMATCH`. `overdue=true`: not collected in time |
| `GET /admin/orders/counts` | Badges: `{ toPrepare, readyForPickup, overdue, issues, awaitingPayment }` |
| `GET /admin/orders/:id` | Items (prices as sold), payments (with change), customer, cashier, `issue`, `pickupDueAt`, `pickupOverdue` |
| `GET /admin/orders/:id/receipt` | Receipt data to print (paid orders only, else 409 `ORDER_NOT_PAID`) |
| `POST /admin/orders/:id/resolve-issue` | **ADMIN.** `{ note }` — what was done (e.g. the refund). Clears the issue; the note is kept in the audit log. 409 `NO_ISSUE` |

### Pickup at the shop (ADMIN + STAFF)

Online order: `PAID` → staff pack it → `READY_FOR_PICKUP` → customer shows the 6-letter code → `PICKED_UP`.

| Endpoint | Purpose |
|---|---|
| `POST /admin/orders/:id/ready` | Packed and waiting (paid online orders only; twice is fine). Else 409 `INVALID_ORDER_STATUS` |
| `GET /admin/orders/pickup/:code` | Look up the order before handing over (shows the items to give) |
| `POST /admin/orders/pickup` | `{ code }` → `PICKED_UP` with who handed it over. Also works straight from `PAID`. 404 `PICKUP_CODE_NOT_FOUND`, 409 `ALREADY_PICKED_UP` |

Codes may be typed in any case, with spaces or a dash (`abc-234` = `ABC234`). An order not collected within `PICKUP_OVERDUE_DAYS` (7) of payment shows `pickupOverdue: true` — staff call the customer; a paid order is never cancelled. Shoppers see `pickupDueAt` ("collect by …").

**Receipt shape:** `{ shop: { name, address, phone }, orderNo, channel, paidAt, paidAtLocal ("13 Dec 2026, 14:05"), cashier, customer, items: [{ name, variant ("M / Red"), sku, quantity, unitPrice, lineTotal }], itemCount, subtotal, total, currency, payment: { method, label, amount, cashReceived, change }, pickupCode, pickedUpAt, footer }`. Shop details come from `SHOP_NAME`, `SHOP_ADDRESS`, `SHOP_PHONE`, `RECEIPT_FOOTER`.

### Reports

Days are the shop's local days (`YYYY-MM-DD`, both ends included; default the last 30 days; at most 366). A sale counts on the day it was paid; orders given back as `PAID_BUT_OUT_OF_STOCK` are not sales.

| Endpoint | Purpose |
|---|---|
| `GET /admin/reports/sales?from=&to=` | **ADMIN.** `{ totals: { orders, items, revenue, averageOrder }, byChannel: { POS, ONLINE }, byPaymentMethod: { CASH, BAKONG }, days: [{ day, orders, items, revenue, byChannel: { POS, ONLINE } }] }` (every day, zeros included — ready for a chart) |
| `GET /admin/reports/top-products?from=&to=&limit=10&sortBy=quantity\|revenue` | **ADMIN.** `{ products: [{ rank, productId, name, category, quantity, revenue, orders }] }` |
| `GET /admin/reports/inventory` | ADMIN + STAFF. Inventory summary + `categories: [{ name, products, variants, units, outOfStock, lowStock, retailValue }]` |

400 `INVALID_RANGE` when `from` is after `to` or the range is longer than a year.

### Cart & checkout (signed-in shopper)

Before login the frontend keeps a guest cart in the browser; after login it sends it to `POST /me/cart/merge`.

| Endpoint | Purpose |
|---|---|
| `GET /me/cart` | `{ items: [{ variantId, productName, slug, size, color, image, quantity, unitPrice, lineTotal, available, status }], itemCount, subtotal, canCheckout }` |
| `PUT /me/cart/items/:variantId` | `{ quantity }` (1–20; 0 removes) |
| `DELETE /me/cart/items/:variantId` · `DELETE /me/cart` | Remove a line · empty the cart |
| `POST /me/cart/merge` | `{ items: [{ variantId, quantity }] }` — adds to the account cart (max 20 per line, unknown items skipped) |
| `POST /me/checkout` | `{ phone?, note? }` + header `Idempotency-Key` → order `PENDING_PAYMENT` with `expiresAt` (15 min) |
| `GET /me/orders` · `GET /me/orders/:id` | My orders (others' orders are 404); paid ones show `pickupCode` and `pickupDueAt` |
| `GET /me/orders/:id/receipt` | Receipt of my paid order (same shape as staff, without `cashier`) |
| `POST /me/orders/:id/cancel` | Cancel an unpaid order (paid → 409 `ORDER_CANNOT_BE_CANCELLED`) |

Line `status`: `OK`, `NOT_ENOUGH_STOCK` (see `available`), `UNAVAILABLE` (not sold any more / sold out). Checkout is allowed only when `canCheckout` is true.

**Holds:** checkout buys the whole cart and holds its items for `CHECKOUT_HOLD_MINUTES` (15). Held units are not available to anyone else — other shoppers, the store page (`available`), or the counter (POS). Real stock goes down only when the payment arrives. After 15 minutes without payment the order shows `EXPIRED` and the units are free again. Cancelling frees them at once.

Checkout errors: 400 `CART_EMPTY`, 400 `PHONE_REQUIRED` (first order: send `phone`), 409 `PHONE_IN_USE`, 409 `INSUFFICIENT_STOCK`, 409 `ITEM_NOT_AVAILABLE`, 409 `TOO_MANY_PENDING_ORDERS` (max 2 unpaid orders).

### Bakong KHQR payment (signed-in shopper)

| Endpoint | Purpose |
|---|---|
| `POST /me/orders/:id/pay/bakong` | Show the QR: `{ paymentId, orderId, orderNo, status, qr, md5, amount, currency, expiresAt, mode }`. Calling again returns the same QR. Draw `qr` as a QR code with the KHQR logo and a countdown to `expiresAt`. |
| `GET /me/orders/:id/payment` | Poll every 3 s: `{ orderStatus, paymentStatus, pickupCode, paidAt, expiresAt }`. Also asks Bakong (at most once per 3 s). |
| `POST /me/orders/:id/payment/mock-pay` | **Mock mode only** (404 in live mode): pretend the customer paid. |

Flow: checkout → `pay/bakong` → customer scans with any Cambodian bank app → background job (every 5 s) or the poll sees the payment → order `PAID` + 6-letter `pickupCode` (show it big; staff check it at pickup) and stock goes down.

Errors: 409 `ORDER_EXPIRED` (time ran out — check out again), 409 `ORDER_NOT_PAYABLE` (already paid or cancelled), 404 `ORDER_NOT_FOUND`.

Order `issue` (staff only): `PAYMENT_MISMATCH` (wrong amount/account — not paid), `PAID_BUT_OUT_OF_STOCK` (paid late after the item sold — refund the customer).

### Database errors

| HTTP | code | When |
|---|---|---|
| 409 | `DUPLICATE` (`details.field`) | A unique value is taken (slug, SKU, barcode, size+color) |
| 409 | `REFERENCE_ERROR` | A related record is missing or still in use |
| 400 | `RULE_VIOLATION` | A database rule (price > 0, stock ≥ 0) |
