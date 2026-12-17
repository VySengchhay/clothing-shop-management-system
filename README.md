# Clothing Shop Management System

[![Backend CI](https://github.com/VySengchhay/clothing-shop-management-system/actions/workflows/backend-ci.yml/badge.svg)](https://github.com/VySengchhay/clothing-shop-management-system/actions/workflows/backend-ci.yml)

Full-stack system for a single clothing shop: an **online store** (customers browse, log in, pay with **Bakong KHQR**, pick up at the shop) and an **admin / POS** (staff manage products, inventory, customers, counter sales and reports).

## Tech stack

| Part | Technology |
|---|---|
| Backend | NestJS 12, Prisma 7, PostgreSQL 16, Redis (BullMQ, cache, rate limit), AWS S3 |
| Auth | Google (OAuth2 + OpenID Connect), Telegram Login — no passwords |
| Payment | Bakong KHQR (mock mode for development), Cash (POS) |
| Frontend | Nuxt 4, Tailwind CSS v4, Nuxt UI, Pinia |
| Infra | Docker Compose (dev); one Google Cloud VM + HTTPS load balancer (prod), images from GitHub Container Registry |

## Repository layout

```
backend/    NestJS API
frontend/   Nuxt 4 store + admin + POS
deploy/     Production on the VM: docker-compose.yml, deploy.sh, restore.sh, daily backups
demo/       Demo on one VM: docker-compose.yml with Caddy, data copy from the Mac (plain HTTP)
docs/       Plans, API conventions, deployment notes
```

## Documentation

- [Backend plan](docs/BACKEND_PLAN.md)
- [Frontend plan](docs/FRONTEND_PLAN.md)
- [API conventions](docs/API_CONVENTIONS.md)
- [Deployment on Google Cloud](docs/DEPLOYMENT_GCP.md)
- [Demo server on Google Cloud](demo/README.md) (one VM, no load balancer)

## Getting started

You need Docker Desktop and Node.js 22.

```bash
cp backend/.env.example backend/.env      # then set SUPER_ADMIN_EMAIL to your Google email
nvm use                                   # Node 22 (.nvmrc)
docker compose up -d                      # api + postgres + redis + storage (S3)
docker compose exec api npx prisma migrate deploy
docker compose exec api npm run db:seed   # first admin + sample products
docker compose exec api npm run db:seed:demo   # optional demo data: 100 products with pictures + a month of sales (never in production)
```

**Cheap prices for testing real Bakong payments:** `docker compose exec api npm run db:test-prices` sets every product to $0.01–$0.10 and first saves the old prices to `backend/price-backups/` (not committed). Put them back with `docker compose exec api npm run db:test-prices -- --restore price-backups/<file>.json`.

**Look inside the database** (DBeaver, TablePlus, psql): host `localhost`, port **5433**, database `clothing_shop`, user `shop`, password `shop_dev_password`. Port 5433 avoids a clash with any other PostgreSQL on your computer; inside Docker the API still uses 5432.

- API: http://localhost:4000/api/v1 · Swagger: http://localhost:4000/docs
- Health: http://localhost:4000/health · Readiness: http://localhost:4000/ready

More in [backend/README.md](backend/README.md).

## Progress

| Step | Status |
|---|---|
| 0. Repo + plans | ✅ |
| 1. NestJS scaffold (config, errors, health, Swagger) | ✅ |
| 2. Docker Compose + Dockerfile | ✅ |
| 3. Prisma schema, first migration, seed | ✅ |
| 4. Google login, JWT + refresh rotation, roles | ✅ |
| 5. Telegram login, staff invites, user management, audit log | ✅ |
| 6. Catalog: categories, products, sizes/colors, search, Redis cache | ✅ |
| 7. Product photos: S3 upload, WebP resize, signed links | ✅ |
| 8. Inventory: stock-in, adjustments, history, low stock | ✅ |
| 9. Customers: walk-in + online, phone lookup, purchase stats | ✅ |
| 10. POS cash sale, order numbers, admin order list | ✅ |
| 11. Online cart, checkout, 15-minute holds, my orders | ✅ |
| 12. Bakong KHQR payment (mock mode now, live later), background jobs | ✅ |
| 13. Pickup flow, order issues, receipts, sales/top-product/inventory reports | ✅ |
| 14. Rate limits (Redis), audit log viewer + order history, Swagger polish | ✅ |
| 15. GitHub Actions CI (types, lint, unit + e2e on Postgres/Redis, migration drift, Docker image boot), Dependabot | ✅ |
| 16. Production: one-VM stack (API + PostgreSQL + Redis + daily S3 backups), images published by CI, deploy/rollback/restore scripts, GCP runbook | ✅ |
| F1. Frontend foundation: design A, store + staff layouts, API client with automatic token refresh, Google/Telegram sign-in, home page, CI | ✅ |
| F2. Store: category pages with filters (size, colour, price, in stock, sort), search, product page, guest bag merged after sign-in | ✅ |
| F3. Bag, checkout (pickup phone, note), Bakong KHQR payment page (countdown, live status, save QR, test mode), your orders with pickup code and receipt | ✅ |
| F4. Staff orders (to prepare, ready, not collected, needs attention), hand over by pickup code, counter sale with cash and change, printed receipts | ✅ |
| F5. Products (new, edit, photos, sizes and colours, prices, barcodes), stock (running low, receive goods, corrections, history), customers | ✅ |
| F6. Reports (sales per day counter vs online, best sellers, stock by category, CSV), staff access and invites, activity log — admins only | ✅ |
| Home and sale. New home page (featured product, new in, sale with countdown, best sellers, categories, how pickup works, recently viewed); “See all” pages; sale prices (percent off per product, optional dates) everywhere, counter included | ✅ |
| F7 | Deployment (web image, vysengchhay.shop) |

## Domains

| Purpose | Domain |
|---|---|
| Store + admin | `https://vysengchhay.shop` |
| API | `https://api.vysengchhay.shop` |
