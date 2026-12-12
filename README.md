# Clothing Shop Management System

Full-stack system for a single clothing shop: an **online store** (customers browse, log in, pay with **Bakong KHQR**, pick up at the shop) and an **admin / POS** (staff manage products, inventory, customers, counter sales and reports).

## Tech stack

| Part | Technology |
|---|---|
| Backend | NestJS 11, Prisma 7, PostgreSQL 16, Redis (BullMQ, cache, rate limit), AWS S3 |
| Auth | Google (OAuth2 + OpenID Connect), Telegram Login — no passwords |
| Payment | Bakong KHQR (mock mode for development), Cash (POS) |
| Frontend | Nuxt 4, Tailwind CSS v4, Nuxt UI, Pinia |
| Infra | Docker Compose (dev), Google Cloud VM + Load Balancer (prod) |

## Repository layout

```
backend/    NestJS API
frontend/   Nuxt 4 store + admin + POS
docs/       Plans, API conventions, deployment notes
```

## Documentation

- [Backend plan](docs/BACKEND_PLAN.md)
- [Frontend plan](docs/FRONTEND_PLAN.md)
- [API conventions](docs/API_CONVENTIONS.md)
- [Deployment on Google Cloud](docs/DEPLOYMENT_GCP.md)

## Getting started

Setup instructions are added as each build step is completed (see the step list in the backend plan).

## Domains

| Purpose | Domain |
|---|---|
| Store + admin | `https://vysengchhay.shop` |
| API | `https://api.vysengchhay.shop` |
