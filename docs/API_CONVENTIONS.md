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
