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

## Auth

- `Authorization: Bearer <accessToken>`
- Refresh token in httpOnly cookie; `POST /auth/refresh` returns a new access token.

## Route groups

| Prefix | Who |
|---|---|
| `/auth/*` | Public |
| `/store/*` | Public catalog |
| `/me/*` | Logged-in user (cart, orders) |
| `/admin/*` | ADMIN / STAFF (some ADMIN only) |
