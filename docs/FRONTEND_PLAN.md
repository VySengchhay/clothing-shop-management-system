# Frontend Plan

## Stack

| Part | Choice |
|---|---|
| Framework | Nuxt 4 (TypeScript), npm |
| Styling | Tailwind CSS v4 |
| Components | Nuxt UI (built on Tailwind) |
| State | Pinia (auth, cart, pos) |
| Data | `$fetch` wrapper with auto token refresh; API types generated from backend Swagger |
| Forms | VeeValidate + Zod |
| Charts | ECharts or Chart.js (`vue-chartjs`) |
| KHQR | `qrcode` package renders the QR string from the API |
| Icons | `@nuxt/icon` |

Rendering: SSR for store pages (SEO and link previews), SSR off for `/admin/**` via `routeRules`.

## Chosen design: A · Gallery

Black and white, photos first, very quiet (design canvas, direction A). Archivo with its width
axis: narrow and heavy (`.display`) for category names, prices and page titles; square corners;
pure black actions; the photo grey `#ececea`. Tokens live in `app/assets/css/main.css`.

## Build steps

| Step | What |
|---|---|
| F1 | Foundation: design tokens, store + staff layouts, API client (token refresh), sign-in, home, CI |
| F2 | Store: category pages, search and filters, product page |
| F3 | Bag, checkout, Bakong KHQR payment page, my orders + pickup code |
| F4 | Staff: orders and pickup, counter sale (POS) |
| F5 | Staff: products and photos, stock, customers |
| F6 | Reports dashboard, staff accounts, audit log |
| F7 | Production: web image, load balancer host rule for vysengchhay.shop |

## Design direction

- **Store:** clean fashion look, large product photos, strong typography, white space, smooth transitions, mobile-first. A clear, trustworthy KHQR checkout.
- **Admin / POS:** fast and readable, tablet-friendly POS, keyboard shortcuts, visible low-stock warnings, clean report charts, dark mode.
- **Quality:** loading skeletons, empty states, clear errors, accessible colors and focus states.
- **Design previews** (home, product, checkout, POS, dashboard) are approved before the frontend is coded.

## Folder structure

```
frontend/
├── app/
│   ├── app.vue, error.vue
│   ├── assets/css/main.css
│   ├── layouts/        default.vue, auth.vue, admin.vue
│   ├── pages/
│   │   ├── index.vue, login.vue, auth/callback.vue
│   │   ├── category/[slug].vue, products/[slug].vue
│   │   ├── cart.vue
│   │   ├── checkout/index.vue, checkout/[orderId].vue   (KHQR + countdown)
│   │   ├── account/index.vue, account/orders/...        (status + pickup code)
│   │   └── admin/      index (dashboard), pos, products/, categories, inventory,
│   │                   customers/, orders/, reports, staff
│   ├── components/     ui/, store/, checkout/, admin/, pos/, auth/
│   ├── composables/    useApi, useAuth, useCart, usePaymentStatus
│   ├── stores/         auth.ts, cart.ts, pos.ts
│   ├── services/       auth, products, orders, reports
│   ├── middleware/     auth.ts, guest.ts, admin.ts
│   ├── plugins/        api client
│   ├── utils/          formatUSD, formatDate
│   └── types/
├── server/
├── public/
├── nuxt.config.ts
├── Dockerfile
└── .env.example
```

## Notes

- Guest cart stays in the browser and merges into the account after login.
- Login is required before checkout.
