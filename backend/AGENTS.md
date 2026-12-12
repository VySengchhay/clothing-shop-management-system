# AGENTS.md — Clothing Shop API

Guidance for AI coding agents and new developers working in `backend/`.

## Read first

- `../docs/BACKEND_PLAN.md` — scope, business rules, database, payment flow, build steps
- `../docs/API_CONVENTIONS.md` — response/error format, pagination, naming, money and dates

## Stack

NestJS 12 (ESM), Prisma 7 with `@prisma/adapter-pg`, PostgreSQL 16, Redis (ioredis), Zod validation, Vitest.

- **ESM only:** relative imports end in `.js`; use `import.meta.dirname`, not `__dirname`.
- **Prisma client** is generated into `src/generated/prisma` (git-ignored). Import from `../generated/prisma/client.js`. Run `npm run prisma:generate` after changing `prisma/schema.prisma`.
- **Validation:** Zod schemas with `@Body({ schema })`, `@Query({ schema })`, `@Param('id', { schema })` (global `StandardSchemaValidationPipe`). Not class-validator.
- **Tests:** Vitest (`vi.fn()`, not `jest.fn()`). Unit tests sit beside the code as `*.spec.ts`; e2e tests are in `test/` and need PostgreSQL + Redis.

Nest docs index: https://docs.nestjs.com/llms.txt. Official Nest agent skills are in `.claude/skills/` and `.agents/skills/`.

## Structure

```
src/
  config/        env schema (Zod) — every env var is declared here and in .env.example
  common/        cross-cutting HTTP pieces: errors, filters, interceptors, pagination, decorators, guards
  infra/         PostgreSQL (Prisma), Redis, queues, S3 — talks to outside systems
  modules/       one folder per feature: module, controller(s), service, schemas, tests
  generated/     Prisma client (generated, do not edit)
```

## Rules

- **Controller → service → Prisma.** Controllers handle HTTP only. Business rules live in services.
- **Never return Prisma rows directly**; map to a response shape (hide internal fields, format money).
- **Success:** return the value (wrapped as `{ data }`) or a `Paginated` (wrapped as `{ data, meta }`).
- **Errors:** throw `AppError(code, message, status, details)` for business rules, Nest exceptions otherwise. The global filter produces `{ error: { code, message, details }, requestId }`.
- **Money:** `Decimal(12,2)`; compute totals on the server; send as strings with 2 decimals.
- **Stock:** change it only with conditional updates (`WHERE stock_quantity >= qty`) inside a transaction, and write a `StockMovement` every time. Stock goes down only when an order is PAID.
- **A paid order can never be cancelled.**
- **Transactions are short:** never await HTTP calls (Bakong, S3) inside `$transaction`.
- **Secrets** come from env only. Add new variables to `src/config/env.schema.ts` **and** `.env.example`.
- `/health` and `/ready` stay outside the `/api/v1` prefix (load balancer probes).

## Before finishing a change

`npm run typecheck && npm run lint && npm test && npm run test:e2e`
