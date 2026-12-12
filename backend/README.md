# Clothing Shop API (backend)

NestJS 12 + Prisma 7 + PostgreSQL 16 + Redis. Plan: [`../docs/BACKEND_PLAN.md`](../docs/BACKEND_PLAN.md).

## Run with Docker (recommended)

From the **repository root**:

```bash
cp backend/.env.example backend/.env      # first time only
docker compose up -d                      # api + postgres + redis + storage (S3)
docker compose exec api npx prisma migrate dev   # create/apply migrations
docker compose exec api npm run db:seed          # admin + sample products
```

- API: http://localhost:4000/api/v1
- Swagger: http://localhost:4000/docs
- Health: http://localhost:4000/health · Readiness: http://localhost:4000/ready
- S3 storage console (RustFS): http://localhost:9001 (access key `shop_dev_access`, secret `shop_dev_secret_key`), bucket `clothing-shop-dev`

## Run on your machine (API outside Docker)

```bash
docker compose up -d postgres redis storage storage-init  # from the repository root
cd backend
cp .env.example .env
npm install
npx prisma migrate dev
npm run db:seed
npm run start:dev
```

## Scripts

| Script | What it does |
|---|---|
| `npm run start:dev` | Start with hot reload |
| `npm run build` / `npm run start:prod` | Build once, run `dist/main.js` |
| `npm run typecheck` | TypeScript check |
| `npm run lint` / `npm run format` | oxlint / Prettier |
| `npm test` | Unit tests (no database) |
| `npm run test:e2e` | End-to-end tests (needs PostgreSQL + Redis) |
| `npm run prisma:generate` | Regenerate the Prisma client after editing the schema |
| `npm run prisma:migrate` | Create + apply a migration in development |
| `npm run prisma:deploy` | Apply migrations in production (once per release) |
| `npm run prisma:studio` | Browse the database |
| `npm run db:seed` | Seed the first admin and sample catalog |

## Environment

All variables are validated at startup (`src/config/env.schema.ts`); the app refuses to start if one is missing. See `.env.example` for the list and `../docs/DEPLOYMENT_GCP.md` for production values.
