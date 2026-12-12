# Deployment Notes (Google Cloud VM + Load Balancer)

These steps are done by the project owner. The code keeps every domain and secret in `.env` files.

## Domains

| Purpose | Domain |
|---|---|
| Store + admin | `vysengchhay.shop` (`www` redirects here) |
| API | `api.vysengchhay.shop` |

## 1. Values to change for production

### backend/.env

| Variable | Local | Production |
|---|---|---|
| `NODE_ENV` | `development` | `production` |
| `TRUST_PROXY_HOPS` | `0` | `1` |
| `LOG_JSON` | `false` | `true` |
| `SWAGGER_ENABLED` | `true` | `false` |
| `APP_URL` | `http://localhost:4000` | `https://api.vysengchhay.shop` |
| `FRONTEND_URL` | `http://localhost:3000` | `https://vysengchhay.shop` |
| `CORS_ORIGINS` | `http://localhost:3000` | `https://vysengchhay.shop` |
| `COOKIE_DOMAIN` | *(empty)* | `.vysengchhay.shop` |
| `COOKIE_SECURE` | `false` | `true` |
| `GOOGLE_REDIRECT_URI` | `http://localhost:4000/api/v1/auth/google/callback` | `https://api.vysengchhay.shop/api/v1/auth/google/callback` |
| `JWT_ACCESS_SECRET` | any 32+ chars | new `openssl rand -base64 48`, never reuse the dev one |
| `BAKONG_MODE` | `mock` | `live` |
| `DATABASE_URL` | Docker postgres | Cloud SQL connection |
| `REDIS_URL` | Docker redis | Memorystore address |
| `S3_ENDPOINT` | RustFS `http://storage:9000` | *(empty for AWS S3)* |
| `JWT_*_SECRET` | dev values | long random secrets |

### frontend/.env

| Variable | Local | Production |
|---|---|---|
| `NUXT_PUBLIC_API_URL` | `http://localhost:4000/api/v1` | `https://api.vysengchhay.shop/api/v1` |
| `NUXT_PUBLIC_SITE_URL` | `http://localhost:3000` | `https://vysengchhay.shop` |

## 2. Outside the code

1. **Namecheap DNS:** `A` records for `@`, `www`, `api` → GCP load balancer IP.
2. **Google Cloud Console → Google Auth Platform:** client authorized origin `https://vysengchhay.shop`, redirect URI `https://api.vysengchhay.shop/api/v1/auth/google/callback`. Before real customers log in, go to **Audience → Publish app** (in Testing mode only listed test users can sign in).
3. **@BotFather:** `/setdomain` → `vysengchhay.shop`. Set `TELEGRAM_BOT_TOKEN` and `TELEGRAM_BOT_USERNAME` on the VMs. The frontend widget's `data-auth-url` is `https://api.vysengchhay.shop/api/v1/auth/telegram/callback`.
4. **Load balancer:** Google-managed SSL certificate for `vysengchhay.shop`, `www.vysengchhay.shop`, `api.vysengchhay.shop`. Route `api.*` to the API backend service and the rest to the web backend service.
5. **S3 bucket CORS:** allow `https://vysengchhay.shop`.
6. **Bakong:** set `BAKONG_ACCOUNT_ID` and `BAKONG_API_TOKEN`, then `BAKONG_MODE=live`. Renew the token before it expires.

## 3. Infrastructure checklist

- **Database:** Cloud SQL for PostgreSQL 16 (automatic backups), not Postgres inside Docker.
- **Redis:** Memorystore for Redis.
- **API stays stateless** (JWT + Redis), so 2+ VMs can run behind the load balancer. BullMQ makes each job run once.
- **Health check:** `GET /ready` on the API (checks PostgreSQL + Redis; answers 503 for 3 s after SIGTERM so the LB drains first), `GET /` on the web.
- Set `TRUST_PROXY_HOPS=1` and `LOG_JSON=true` on the VMs.
- The API trusts the proxy (`trust proxy`) so client IPs and HTTPS are correct.
- **Migrations:** run `npx prisma migrate deploy` once per release, not on every VM start.
- **Secrets:** Google Secret Manager or a protected `.env` on the VM. Never commit `.env`.
- **Firewall:** VMs accept traffic only from Google load balancer ranges (`130.211.0.0/22`, `35.191.0.0/16`) plus SSH for admins.
- Use `docker-compose.prod.yml` on each VM (api + web only).

## 4. Local Telegram testing

Telegram login does not work on `localhost`. Use a tunnel (Cloudflare Tunnel or ngrok), e.g. `dev.vysengchhay.shop` → `localhost:3000`, and set the bot domain to it while testing.
