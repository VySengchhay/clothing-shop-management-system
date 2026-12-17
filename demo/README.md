# Demo server on Google Cloud (one VM, plain HTTP)

Everything runs in Docker on one VM: the website, the API, PostgreSQL, Redis, photo storage
(RustFS) and Caddy in front of them. Nothing is built on the server; the images come from GitHub.

```
browser ── http://<VM IP> ──▶ caddy :80 ─┬─ /api/*          → api
                                          ├─ /shop-photos/*  → storage (product photos)
                                          └─ everything else → web
```

**Without a domain and HTTPS, nobody can sign in.** Google and Telegram both refuse plain
`http://<IP>`. Visitors can browse products and fill a bag. Sign-in, checkout, Bakong payment
and the staff area work after the HTTPS step at the end.

This setup is for a demo, not for a real shop. It has no backups, and the API runs in
development mode so that it accepts `http://`.

## 1. The VM (Cloud Shell, once)

```bash
ZONE=asia-southeast1-b   # Singapore: the closest region to Cambodia
gcloud compute instances create shop-demo \
  --zone=$ZONE --machine-type=e2-small \
  --image-family=ubuntu-2404-lts-amd64 --image-project=ubuntu-os-cloud \
  --boot-disk-size=30GB --tags=shop-demo

# The website is open to everyone on port 80 (and 443 later, for HTTPS).
gcloud compute firewall-rules create shop-demo-web \
  --direction=INGRESS --action=ALLOW --rules=tcp:80,tcp:443 \
  --source-ranges=0.0.0.0/0 --target-tags=shop-demo

# The VM's address, for SITE_URL below
gcloud compute instances describe shop-demo --zone=$ZONE \
  --format='value(networkInterfaces[0].accessConfigs[0].natIP)'
```

The address changes if the VM is stopped and started again. To keep it, make it static:
VPC network → IP addresses → Reserve (Promote) on that address.

## 2. Docker on the VM (SSH, once)

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER   # then log out and SSH in again
```

The images on GitHub must be **public**: your profile → Packages → `clothing-shop-api`,
`clothing-shop-api-migrate`, `clothing-shop-web` → Package settings → Change visibility → Public.
(They hold only code, no passwords.)

## 3. The project and the settings

```bash
git clone https://github.com/VySengchhay/clothing-shop-management-system.git
cd clothing-shop-management-system/demo
cp .env.example .env
cp api.env.example api.env
nano .env       # SITE_URL=http://<VM IP>, and three values from: openssl rand -hex 24
nano api.env    # JWT secret (openssl rand -base64 48), Bakong, shop details
docker compose pull
docker compose up -d
```

Open `http://<VM IP>`. The first start takes about a minute (migrations, the photo bucket).

## 4. Copy your data from the Mac

On the **Mac**, in the project folder, with the development stack running:

```bash
./demo/export-from-mac.sh
gcloud compute scp demo-data.tar.gz shop-demo:~ --zone=asia-southeast1-b
```

(Or upload the file with the **Upload file** button in the browser SSH window.)

On the **server**:

```bash
cd ~/clothing-shop-management-system/demo
./import-data.sh ~/demo-data.tar.gz     # type REPLACE when asked
```

This replaces the server's database and photos with your Mac's. You can run it again any time.

## Every day

| Task | Command (in `demo/`) |
|---|---|
| Update to the newest version | `git pull && docker compose pull && docker compose up -d` |
| One exact version | `APP_TAG=sha-xxxxxxx` in `.env`, then `docker compose pull && docker compose up -d` |
| Logs | `docker compose logs -f api web` |
| Status | `docker compose ps` |
| Stop (data is kept) | `docker compose down` |

## Later: domain + HTTPS (sign-in works)

1. In Namecheap → Advanced DNS, add **A records** `@` and `www`, both pointing to the VM's static IP.
2. In `.env`, change:
   ```
   SITE_URL=https://vysengchhay.shop
   SITE_ADDRESS=vysengchhay.shop, www.vysengchhay.shop
   API_MODE=production
   COOKIE_SECURE=true
   ```
3. Google Cloud Console → Google Auth Platform → your client: add the origin
   `https://vysengchhay.shop` and the redirect URI
   `https://vysengchhay.shop/api/v1/auth/google/callback`.
4. Telegram @BotFather → `/setdomain` → `vysengchhay.shop`.
5. `docker compose up -d`. Caddy gets the certificates by itself within a minute.

## Bakong from the VM

Google Cloud has no region in Cambodia, so the VM is in Singapore. Bakong's API may refuse calls
from outside Cambodia. When checkout works (after HTTPS), pay one small test order. If the
order never turns paid, look for Bakong errors in `docker compose logs api`.
