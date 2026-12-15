# Deployment: one Google Cloud VM behind the HTTPS load balancer

The project owner runs these steps. Every domain, password and key lives in two files **on the VM** (`deploy/.env`, `deploy/api.env`) — never in Git.

```
customer ── https://vysengchhay.shop      ──▶ Google HTTPS load balancer (certificates, HTTP→HTTPS,
         ── https://api.vysengchhay.shop  ──▶   www → vysengchhay.shop)
                                                    │ :3000 website  :4000 API (only Google's ranges)
                                     ┌──────────────▼──────────────── VM shop-api-1 (Singapore) ┐
                                     │  web  (Nuxt store + staff area, image from ghcr.io)      │
                                     │  api  (image from ghcr.io, built by CI after the tests)  │
                                     │  postgres 16  ── data on the VM disk                     │
                                     │  redis 7      ── payment jobs, cache, rate limits        │
                                     │  backup       ── daily pg_dump → deploy/backups + S3     │
                                     └───────────────────────────────────────────────────────────┘
          photos: AWS S3 (private)      payments: Bakong API      disk: daily snapshot (7 days)
```

| Purpose | Domain |
|---|---|
| Store + staff area | `vysengchhay.shop` (`www` redirects here) |
| API | `api.vysengchhay.shop` |

**What it costs (rough — check the [Google Cloud pricing calculator](https://cloud.google.com/products/calculator)):** an `e2-small` VM with a 30 GB disk, plus the load balancer's forwarding rule, plus a few cents of S3 storage. The load balancer is the biggest fixed cost; there is no database bill because PostgreSQL runs on the VM.

---

## 1. How a new version goes live

1. Code is merged into `main`.
2. GitHub Actions runs every test, deploys the stack in a throw-away machine (migrations, backup, restore), and — only if all of that passes — publishes two images:
   `ghcr.io/vysengchhay/clothing-shop-api:sha-<commit>` (+ `:latest`), `…/clothing-shop-api-migrate:…` and the website `…/clothing-shop-web:…`, all with the same tag.
   The run summary shows the exact command for the VM.
3. On the VM: `cd ~/clothing-shop-management-system/deploy && ./deploy.sh sha-<commit>`
   (or `./deploy.sh` for the newest). It downloads the images, runs the migrations, restarts the API and checks `/ready`.
4. **Roll back:** `./deploy.sh <older tag>` — every deploy is listed in `deploy/.deploy-history`. Only roll back to a version whose database migrations are compatible (normally the one just before).

The API restarts for about 10–30 seconds during a deploy (one VM): deploy when the shop is quiet.

---

## 2. One-time setup

Run the `gcloud` commands in **Cloud Shell** (the `>_` button in the Google Cloud console). Set these first:

```bash
PROJECT=your-project-id          # gcloud projects list
REGION=asia-southeast1           # Singapore: closest to Cambodia
ZONE=asia-southeast1-b
gcloud config set project $PROJECT
gcloud services enable compute.googleapis.com
```

### 2.1 The VM

```bash
gcloud compute instances create shop-api-1 \
  --zone=$ZONE --machine-type=e2-small \
  --image-family=ubuntu-2404-lts-amd64 --image-project=ubuntu-os-cloud \
  --boot-disk-size=30GB --boot-disk-type=pd-balanced \
  --tags=shop-api

# Daily disk snapshot at 02:00 Phnom Penh (19:00 UTC), kept 7 days — a second safety net.
gcloud compute resource-policies create snapshot-schedule shop-daily-snapshot \
  --region=$REGION --daily-schedule --start-time=19:00 --max-retention-days=7
gcloud compute disks add-resource-policies shop-api-1 --zone=$ZONE \
  --resource-policies=shop-daily-snapshot
```

`e2-small` (2 GB memory) is enough for one shop: PostgreSQL, Redis and the API together use about 1–1.3 GB. If the shop grows, stop the VM and change it to `e2-medium` — nothing else changes.

### 2.2 Firewall

```bash
# The load balancer and its health checks may reach the website and API ports — nobody else.
gcloud compute firewall-rules create shop-allow-lb \
  --direction=INGRESS --action=ALLOW --rules=tcp:3000,tcp:4000 \
  --source-ranges=130.211.0.0/22,35.191.0.0/16 --target-tags=shop-api

# SSH only through Google's IAP (the "SSH" button in the console uses it).
gcloud compute firewall-rules create shop-allow-iap-ssh \
  --direction=INGRESS --action=ALLOW --rules=tcp:22 \
  --source-ranges=35.235.240.0/20 --target-tags=shop-api
```

Then, in **VPC network → Firewall**, delete or disable `default-allow-ssh` (SSH from the whole internet) if it exists. PostgreSQL and Redis have no port on the VM at all.

### 2.3 Prepare the VM

Open an SSH session (console → Compute Engine → VM instances → **SSH**, or `gcloud compute ssh shop-api-1 --zone=$ZONE --tunnel-through-iap`), then:

```bash
# Docker (official repository)
sudo apt-get update && sudo apt-get install -y ca-certificates curl git
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo $VERSION_CODENAME) stable" \
  | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
sudo apt-get update && sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
sudo usermod -aG docker $USER   # then log out and SSH in again

# 2 GB swap: protects against out-of-memory on a 2 GB VM
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab

# Security updates install themselves (Ubuntu default; check it is on)
sudo apt-get install -y unattended-upgrades

# The deploy files
git clone https://github.com/VySengchhay/clothing-shop-management-system.git
cd clothing-shop-management-system/deploy
cp .env.example .env && cp api.env.example api.env && chmod 600 .env api.env
```

Fill in the two files (`nano .env`, `nano api.env`) — section 3 explains every value. Passwords: `openssl rand -hex 24`.

### 2.4 Let the VM download the images

The first time CI publishes (after the first merge to `main` with this setup), GitHub creates three packages under your account. Make them **public** — they contain only code, which is already public in this repository; no secrets:

GitHub → your profile → **Packages** → `clothing-shop-api` → **Package settings** → **Change visibility** → Public. Same for `clothing-shop-api-migrate` and `clothing-shop-web`.

*(Prefer private? Create a personal access token with only `read:packages`, then on the VM: `echo <token> | docker login ghcr.io -u VySengchhay --password-stdin`.)*

### 2.5 First deploy

```bash
cd ~/clothing-shop-management-system/deploy
./deploy.sh
# The first admin (SUPER_ADMIN_EMAIL in api.env). Sample products are NOT created in production.
docker compose --profile release run --rm migrate npx prisma db seed
curl -s localhost:4000/ready      # {"status":"ok",...}
```

### 2.6 The load balancer

```bash
# The VM joins an instance group; port 4000 gets the name "api".
gcloud compute instance-groups unmanaged create shop-api-group --zone=$ZONE
gcloud compute instance-groups unmanaged add-instances shop-api-group --zone=$ZONE --instances=shop-api-1
gcloud compute instance-groups set-named-ports shop-api-group --zone=$ZONE --named-ports=api:4000

# Health check on /ready (checks PostgreSQL + Redis; 503 while the API shuts down)
gcloud compute health-checks create http shop-api-ready \
  --port=4000 --request-path=/ready --check-interval=10s --timeout=5s \
  --healthy-threshold=2 --unhealthy-threshold=3

gcloud compute backend-services create shop-api-backend --global \
  --load-balancing-scheme=EXTERNAL_MANAGED --protocol=HTTP --port-name=api \
  --health-checks=shop-api-ready --timeout=60s --enable-logging
gcloud compute backend-services add-backend shop-api-backend --global \
  --instance-group=shop-api-group --instance-group-zone=$ZONE

# HTTPS: a fixed IP, a Google-managed certificate, and the routing
gcloud compute addresses create shop-lb-ip --global
gcloud compute addresses describe shop-lb-ip --global --format='value(address)'   # ← note this IP
gcloud compute ssl-certificates create shop-api-cert --global --domains=api.vysengchhay.shop
gcloud compute url-maps create shop-lb --default-service=shop-api-backend
gcloud compute target-https-proxies create shop-https-proxy --url-map=shop-lb --ssl-certificates=shop-api-cert
gcloud compute forwarding-rules create shop-https --global --load-balancing-scheme=EXTERNAL_MANAGED \
  --address=shop-lb-ip --target-https-proxy=shop-https-proxy --ports=443

# http:// → https://
gcloud compute url-maps import shop-http-redirect --global --source=/dev/stdin <<'EOF'
name: shop-http-redirect
defaultUrlRedirect:
  httpsRedirect: true
  redirectResponseCode: MOVED_PERMANENTLY_DEFAULT
EOF
gcloud compute target-http-proxies create shop-http-proxy --url-map=shop-http-redirect
gcloud compute forwarding-rules create shop-http --global --load-balancing-scheme=EXTERNAL_MANAGED \
  --address=shop-lb-ip --target-http-proxy=shop-http-proxy --ports=80
```

#### The website on the same load balancer

```bash
# Port 3000 gets the name "web" (keep "api" in the list)
gcloud compute instance-groups set-named-ports shop-api-group --zone=$ZONE --named-ports=api:4000,web:3000

gcloud compute health-checks create http shop-web-health \
  --port=3000 --request-path=/login --check-interval=10s --timeout=5s \
  --healthy-threshold=2 --unhealthy-threshold=3
gcloud compute backend-services create shop-web-backend --global \
  --load-balancing-scheme=EXTERNAL_MANAGED --protocol=HTTP --port-name=web \
  --health-checks=shop-web-health --timeout=30s --enable-logging
gcloud compute backend-services add-backend shop-web-backend --global \
  --instance-group=shop-api-group --instance-group-zone=$ZONE

# A certificate for the shop's own address (and www), next to the API's
gcloud compute ssl-certificates create shop-web-cert --global \
  --domains=vysengchhay.shop,www.vysengchhay.shop
gcloud compute target-https-proxies update shop-https-proxy \
  --ssl-certificates=shop-api-cert,shop-web-cert

# Routing by address: api → API, vysengchhay.shop → website, www → vysengchhay.shop
B=https://www.googleapis.com/compute/v1/projects/$PROJECT/global/backendServices
gcloud compute url-maps import shop-lb --global --quiet --source=/dev/stdin <<EOF
name: shop-lb
defaultService: $B/shop-web-backend
hostRules:
  - hosts: [api.vysengchhay.shop]
    pathMatcher: api
  - hosts: [vysengchhay.shop]
    pathMatcher: web
  - hosts: [www.vysengchhay.shop]
    pathMatcher: www
pathMatchers:
  - name: api
    defaultService: $B/shop-api-backend
  - name: web
    defaultService: $B/shop-web-backend
  - name: www
    defaultUrlRedirect:
      hostRedirect: vysengchhay.shop
      redirectResponseCode: MOVED_PERMANENTLY_DEFAULT
      stripQuery: false
EOF
```

### 2.7 Namecheap DNS

Namecheap → Domain List → `vysengchhay.shop` → **Manage** → **Advanced DNS** → Add record:
**A Record**, Host `api`, Value = the load balancer IP from 2.6, TTL Automatic.
**A Record**, Host `@` (the shop itself), the same IP.
**A Record**, Host `www`, the same IP.
Remove Namecheap's default parking records for `@` and `www` (CNAME / URL Redirect) if they are there.

The certificate becomes active only after the DNS points to the load balancer (usually 15–60 minutes):

```bash
gcloud compute ssl-certificates describe shop-api-cert --global --format='value(managed.status)'   # ACTIVE
gcloud compute ssl-certificates describe shop-web-cert --global --format='value(managed.status)'   # ACTIVE
curl -s https://api.vysengchhay.shop/ready
curl -sI https://vysengchhay.shop | head -1               # HTTP/2 200
curl -sI https://www.vysengchhay.shop | grep -i location  # https://vysengchhay.shop/
```

### 2.8 Services outside Google Cloud

1. **Google sign-in** — Google Cloud Console → Google Auth Platform → your client: add the redirect URI `https://api.vysengchhay.shop/api/v1/auth/google/callback` (and, with the frontend, the origin `https://vysengchhay.shop`). Before real customers sign in: **Audience → Publish app** (in Testing mode only listed test users can log in).
2. **Telegram sign-in** — @BotFather → `/setdomain` → `vysengchhay.shop` (works once the frontend is live).
3. **AWS S3 — product photos** (region `ap-southeast-1`):
   - A bucket, e.g. `vysengchhay-shop-media`, with **Block all public access ON** (the API hands out signed links).
   - An IAM user `shop-api` allowed only `s3:PutObject`, `s3:GetObject`, `s3:DeleteObject` on `arn:aws:s3:::vysengchhay-shop-media/products/*` → its keys go into `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` in `api.env`.
   - Optional, faster images: CloudFront in front of the bucket (Origin Access Control), `cdn.vysengchhay.shop`, then `S3_PUBLIC_BASE_URL=https://cdn.vysengchhay.shop`.
4. **AWS S3 — database backups** (a separate bucket, so the API's keys can never read customer data dumps):
   - Bucket `vysengchhay-shop-backups`, Block all public access ON, **Lifecycle rule**: delete objects under `postgres/` after 30 days.
   - IAM user `shop-backup` allowed only `s3:PutObject` on `arn:aws:s3:::vysengchhay-shop-backups/postgres/*` (it cannot delete or read old backups — safe even if the VM is broken into). Its keys go into `BACKUP_AWS_ACCESS_KEY_ID` / `BACKUP_AWS_SECRET_ACCESS_KEY` in `deploy/.env`.
   - To restore from S3 later you download with your own AWS account (console or CLI).
5. **Bakong** — register at https://api-bakong.nbc.gov.kh with your Bakong account; put `BAKONG_ACCOUNT_ID`, `BAKONG_API_TOKEN` and `BAKONG_API_EMAIL` in `api.env` (`BAKONG_MODE=live`). Expired tokens are renewed by the API using the email. Check from the VM that the API answers: `curl -sI https://api-bakong.nbc.gov.kh | head -1` (it may refuse some foreign IPs; Singapore usually works — otherwise ask NBC).

### 2.9 Monitoring (recommended)

- **Uptime check:** Cloud Console → Monitoring → Uptime checks → Create: HTTPS, host `api.vysengchhay.shop`, path `/ready`, every 5 minutes, alert by email.
- **Logs:** `docker compose logs -f api` on the VM. Lines are JSON with `severity`, `context` and `requestId` (the same id as the `X-Request-Id` header, the error response and the audit log).
  To see them in **Cloud Logging** too: in `deploy/docker-compose.yml` change the `logging` driver of the shared `&logging` block to `gcplogs` (the VM's default service account may write logs), then `docker compose up -d`. Create a log alert on `backup: FAILED`.

---

## 3. The settings

### deploy/.env (read by docker compose)

| Variable | Value |
|---|---|
| `API_TAG` | Kept up to date by `deploy.sh` (the same version for the API and the website) |
| `PUBLIC_SITE_URL` | `https://vysengchhay.shop`: the website's address |
| `PUBLIC_API_URL` | `https://api.vysengchhay.shop`: where the browser reaches the API |
| `SHOP_NAME` | `Chochic & Co`: shown in the header and page titles |
| `POSTGRES_PASSWORD`, `REDIS_PASSWORD` | `openssl rand -hex 24` each (letters/digits only) |
| `BACKUP_TIME` | `03:00` (shop time) |
| `KEEP_LOCAL_DAYS` | `7` — dumps kept on the VM |
| `BACKUP_S3_BUCKET` + `BACKUP_AWS_*` | The backup bucket and the `shop-backup` keys (2.8 point 4) |

`DATABASE_URL` and `REDIS_URL` are built from these passwords by `docker-compose.yml`.

### deploy/api.env (the API)

| Variable | Local development | Production |
|---|---|---|
| `NODE_ENV` | `development` | `production` (set by docker-compose) |
| `TRUST_PROXY_HOPS` | `0` | `1` — the real client IP, needed by rate limits and the audit log |
| `LOG_JSON` | `false` | `true` |
| `SWAGGER_ENABLED` | `true` | off in production unless set to `true` |
| `APP_URL` | `http://localhost:4000` | `https://api.vysengchhay.shop` |
| `FRONTEND_URL` | `http://localhost:3000` | `https://vysengchhay.shop` |
| `CORS_ORIGINS` | `http://localhost:3000` | `https://vysengchhay.shop` |
| `COOKIE_DOMAIN` | *(empty)* | `.vysengchhay.shop` |
| `COOKIE_SECURE` | `false` | `true` |
| `JWT_ACCESS_SECRET` | any 32+ chars | new `openssl rand -base64 48`, never the development one |
| `GOOGLE_CLIENT_ID` / `_SECRET` | your OAuth client | same client (with the production redirect URI added) |
| `GOOGLE_REDIRECT_URI` | `http://localhost:4000/api/v1/auth/google/callback` | `https://api.vysengchhay.shop/api/v1/auth/google/callback` |
| `TELEGRAM_BOT_TOKEN` / `_USERNAME` | from @BotFather | same |
| `S3_*` | RustFS in Docker | `S3_BUCKET`, `S3_REGION=ap-southeast-1`, the `shop-api` keys; no `S3_ENDPOINT` |
| `BAKONG_MODE` | `mock` | `live` (mock is refused in production) |
| `BAKONG_ACCOUNT_ID`, `BAKONG_API_TOKEN`, `BAKONG_API_EMAIL` | empty | from api-bakong.nbc.gov.kh |
| `BAKONG_MERCHANT_NAME` | `Clothing Shop` | name shown in the bank app (max 25) |
| `SHOP_NAME` / `SHOP_ADDRESS` / `SHOP_PHONE` | defaults | your real shop details (receipts) |
| `SUPER_ADMIN_EMAIL` / `_NAME` | your Google email | the owner's Google email (first admin) |
| `RATE_LIMIT_PER_MINUTE` | `300` | `300` |

The API refuses to start in production with unsafe settings (http URLs, `COOKIE_SECURE=false`, localhost in `CORS_ORIGINS`, mock payments) and says which one is wrong: `docker compose logs api`.

### frontend (later)

| Variable | Local | Production |
|---|---|---|
| `NUXT_PUBLIC_API_URL` | `http://localhost:4000/api/v1` | `https://api.vysengchhay.shop/api/v1` |
| `NUXT_PUBLIC_SITE_URL` | `http://localhost:3000` | `https://vysengchhay.shop` |

---

## 4. Backups and restore

| What | When | Where | Kept |
|---|---|---|---|
| Database dump (`pg_dump`) | daily, `BACKUP_TIME` | `deploy/backups/` on the VM | 7 days |
| Same dump | right after | S3 backup bucket | 30 days (lifecycle rule) |
| Whole VM disk snapshot | daily 02:00 | Google Cloud | 7 days |

```bash
cd ~/clothing-shop-management-system/deploy
docker compose run --rm backup now                 # a backup right now (e.g. before a risky change)
ls -lh backups/                                     # what is on the VM
docker compose logs backup | tail                   # did last night's backup work?
./restore.sh backups/clothing_shop_2026-12-13_030000.dump   # asks you to type RESTORE; makes a safety copy first
```

A backup in S3 only: download it with your AWS account into `deploy/backups/` (e.g. `scp` / upload in the SSH window), then `./restore.sh`.

**Test a restore once a month** — a backup you have never restored is only a hope. CI already restores a fresh backup on every run, so the scripts themselves are tested.

If the VM is lost: create a new VM from the latest disk snapshot (Compute Engine → Snapshots → Create instance), add it to `shop-api-group`, done. Or: a new VM (2.1–2.5) + `./restore.sh` with the newest dump from S3.

---

## 5. Security checklist

- [ ] `deploy/.env` and `deploy/api.env` exist only on the VM, `chmod 600`, never committed (`.gitignore` covers them).
- [ ] New secrets for production: `JWT_ACCESS_SECRET`, database and Redis passwords — never the development values.
- [ ] Firewall: port 4000 only from `130.211.0.0/22` and `35.191.0.0/16`; SSH only through IAP; `default-allow-ssh` removed.
- [ ] Both S3 buckets private (Block all public access); IAM users limited as in 2.8.
- [ ] Google OAuth app published; only the production redirect URI and origin added.
- [ ] `BAKONG_MODE=live`, `COOKIE_SECURE=true`, `TRUST_PROXY_HOPS=1`.
- [ ] GitHub: the `Protect main` ruleset requires both CI checks.
- [ ] Uptime check with email alerts; one restore tested.

---

## 6. Local Telegram testing

Telegram login does not work on `localhost`. Use a tunnel (Cloudflare Tunnel or ngrok), e.g. `dev.vysengchhay.shop` → `localhost:3000`, and set the bot domain to it while testing.
