# BEEHIVE POS — Offline PWA (No Server Needed)

A fully offline-first **Progressive Web App** version of BEEHIVE POS. Everything runs in the
browser/installed app on the device:

- **No backend, no database server, no internet required** after the first load.
- All business data (orders, products, inventory, recipes, accounts, settings, loyalty,
  expenses, stock transactions) is stored in the device's **IndexedDB** (`beehive-pos`).
- Uploaded images are compressed and stored in IndexedDB; seed menu photos are bundled as
  optimized WebP files.
- Installable on Android/iOS/desktop as a standalone app (web manifest + Workbox service worker).

> **Important:** Data lives **only on this device**. Use **Settings → Local Data & Backup**
> to export a JSON backup regularly and restore it on another device or after clearing browser data.

---

## Quick Start (Local)

```bash
cd BEEHIVE-FRONTEND
npm install
npm run dev        # dev server with hot reload (http://localhost:5173)
# or production build + preview (needed to test the service worker / offline mode)
npm run build
npm run preview
```

The service worker is only active in a production build (`build` + `preview`) or when deployed
over HTTPS. `localhost` / `127.0.0.1` count as secure contexts.

### Default Accounts (same seed as the server version)

| Role    | Email               | Password    |
|---------|---------------------|-------------|
| Admin   | admin@beehive.com   | password123 |
| Manager | manager@beehive.com | password123 |
| Cashier | cashier@beehive.com | password123 |
| Cook    | cook@beehive.com    | password123 |

Manager authorization PIN: `1234` (change it in Settings). Login also accepts the phone number
registered to the account (e.g. `09123456789`).

---

## Live Site

**https://beehive-pwa.netlify.app** — deployed on Netlify (project `beehive-pwa`, team `Sa-gg's team`).

### Netlify

- `netlify.toml` in this folder sets the build (`npm run build`), publish folder (`dist`), the SPA
  redirect and no-cache headers for `sw.js`.
- Manual redeploy from this folder: `netlify deploy --prod` (runs the build, uploads `dist`).
- To deploy automatically on every push, connect the GitHub repo in the Netlify dashboard:
  project → **Project configuration → Build & deploy → Link repository** (or run `netlify init`
  in a terminal and authorize GitHub). The site lives in the `BEEHIVE-FRONTEND` subfolder of the
  repository, so set **Base directory** to `BEEHIVE-FRONTEND`.
- First visit on a new device: the service worker precaches ~142 files (~4 MB) in the background.
  On a slower connection this can take 1–2 minutes — let the first full load finish before going
  offline.

## Deploy to Vercel

The PWA is a static Vite build; `BEEHIVE-FRONTEND/vercel.json` already contains the SPA
rewrites and service-worker headers.

1. Push this repository to GitHub.
2. In Vercel: **Add New → Project** and import the repository.
3. Configure the project:
   - **Root Directory:** `BEEHIVE-FRONTEND`
   - **Framework Preset:** Vite
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
   - **Install Command:** `npm install`
4. Deploy. Vercel serves it over HTTPS, which enables the service worker and installability.

### Install on a Phone

- **Android (Chrome):** open the Vercel URL → menu **⋮ → Install app** (or "Add to Home screen").
- **iPhone (Safari):** open the URL → **Share → Add to Home Screen**.
- After first load, the app opens and works with no network connection.

Each device/browser keeps its **own separate data** (there is no server sync). To move data:
export a backup on the old device and import it on the new one
(**Settings → Local Data & Backup → Export Backup / Restore Backup**).

---

## What Changed vs. the Server Version

### Storage & data layer (`src/local/`)

| File | Purpose |
|------|---------|
| `types.ts` | Record types mirroring the Prisma schema + local extras |
| `idb.ts` | Promise wrapper around IndexedDB (no dependencies) |
| `db.ts` | In-memory collections persisted to IndexedDB, seeding, cross-tab sync, export/import/reset |
| `seed.ts` | Ported seed data: 8 categories, 52 menu items, 4 staff users, default settings |
| `session.ts` | Local session/token helpers (no JWT server) |
| `events.ts` | Local order event bus + BroadcastChannel (replaces SSE) |
| `services/*.service.ts` | Ports of the backend services/repositories: auth, settings, categories, menu items, add-ons/variants, recipes/availability, inventory, stock transactions, orders (numbering, merging, voids/refunds, automatic stock deduction/replenishment), customers, loyalty (stamps, rewards, physical cards), expenses, sales reports, dashboard, uploads |

- `src/infrastructure/api/*.api.ts` keep **the same exported types and method signatures**
  as before, but now call the local services instead of making HTTP requests. No UI component
  needed a data-shape change.
- Password hashing uses `bcryptjs` in the browser (seeded with `password123`).
- `useOrderEvents` subscribes to the local event bus instead of an `EventSource` stream, and
  events are mirrored to other open tabs via `BroadcastChannel` (e.g. POS + Orders open together).
- Image helpers across pages now call `resolveImageUrl()` from `local/services/uploads.service.ts`
  instead of prefixing `VITE_API_URL`.

### Images & assets

- Seed menu photos are optimized into `public/menu-images/<item-id>.webp` (52 files, ~0.9 MB total)
  from the original source assets. Re-run with `npm run prepare:assets` (uses `sharp`).
- PWA icons (192, 512, maskable 512, Apple touch icon) are generated into `public/icons/` from the
  BEEHIVE logo.
- Unused large marketing photos were removed from `public/assets/` (deploy size cut from ~46 MB
  to ~1.4 MB of public files, plus the lazy-loaded background-removal WASM in `dist`).
- New image uploads (products, receipts, etc.) are stored in IndexedDB as data URLs and served
  through `resolveImageUrl`. The existing image compression UI still runs before upload.

### PWA

- `vite-plugin-pwa` with `generateSW` (Workbox): precaches the app shell, all pages/chunks, icons
  and menu images (~4 MB, 142 cache entries) and provides SPA navigation fallback, so the app
  reloads and navigates **fully offline**.
- `registerType: 'autoUpdate'` — a new deployment updates on next load.
- Manifest: name "BEEHIVE POS", short name "BEEHIVE", `display: standalone`, theme `#F9C900`.
- `index.html` includes theme-color, iOS meta tags and icons.

### Removed / not applicable

- **Phone QR ordering / multi-device customer ordering** (`QRConnectPage`, `/qr-connect`,
  `wifi-qr.html`, `qr-connect.html`, `MenuQRCode`) — these require a reachable server and
  were removed. The QR/menu browsing components and packages were dropped.
- `axios` and the `axiosConfig.ts` interceptor were removed (no HTTP API calls remain).
- Every staff/admin page remains: Dashboard, POS, Orders, Inventory/Stock Transactions, Products,
  Recipes, Sales, Expenses, Loyalty, Reports, Accounts, Settings.
- Loyalty (`/api/loyalty/*`) was **not implemented in the original backend**; the local version
  implements it properly (lookup, stamps on payment, reversal on void/refund, rewards, physical
  card issue/link, transaction history) and integrates it with order payment.

---

## Local Data & Backup

- IndexedDB database **`beehive-pos`**:
  - object store `collections` — each collection stored as an array under its own key
    (`users`, `categories`, `menu_items`, `menu_item_variants`, `menu_item_addons`,
    `menu_item_ingredients`, `orders`, `order_items`, `order_item_addons`, `inventory_items`,
    `stock_transactions`, `stock_transaction_metadata_audit`, `expenses`, `loyalty_customers`,
    `loyalty_transactions`, `settings`, `__meta__`)
  - object store `uploads` — image data URLs keyed by filename
- **Settings → Local Data & Backup** (Admin/Manager):
  - **Export Backup (.json)** — downloads a full snapshot of all collections and uploads.
  - **Restore Backup** — imports a backup file (replaces local data, then reloads).
  - **Reset to Default Data** — double-confirm; wipes data and re-seeds defaults.
- Zustand UI preferences and the auth session remain in `localStorage` (`auth-storage`,
  `sidebarCollapsed`, etc.), just like before.

---

## Scripts

Run from `BEEHIVE-FRONTEND/`:

| Command | Description |
|---------|-------------|
| `npm run dev` | Vite dev server (hot reload) |
| `npm run build` | Type-check (`tsc -b`) + production build + service worker generation |
| `npm run preview` | Serve the production build locally (test PWA/offline) |
| `npm run prepare:assets` | Regenerate optimized menu WebP images and PWA icons |
| `npm run test:local` | Node test-suite for the local data layer/services (36 tests, uses `fake-indexeddb`) |
| `npm run lint` | ESLint |

### Verification performed

- `npm run test:local` — **36/36 passing**: seeding, auth & PIN, categories/menu CRUD, inventory &
  stock transactions, recipes & auto out-of-stock, variants/add-ons & price calculation, orders
  (numbering, stock deduction on completion, replenishment on void, merges, tab items), loyalty
  stamps/rewards/cards, expenses, sales reports, dashboard, settings, uploads, export/import.
- Headless Chromium E2E against the production build — **23/23 passing** with zero console errors,
  page errors or failed requests: manifest & service-worker precache (142 entries), login, IndexedDB
  seeding, POS image loading (51/51), creating an order via the UI (`ORD-YYYYMMDD-00001`), all
  staff pages rendering (Products 52 images), backup export → reset → restore, **offline reload**
  (dashboard + orders + 51/51 POS images served from the service-worker cache), session
  persistence and invalid-login error handling.

### Known limitations

- Data is per browser profile/device and is not synchronized between devices (by design —
  no server). Always keep an exported backup.
- Clearing site data / uninstalling the PWA erases local data (restore from backup).
- "Remove background" uses a large ONNX WASM asset (~23 MB, lazy-loaded on demand and **not**
  precached, so it requires network the first time it is used).
- Only the staff/admin flows are included; the old unreferenced customer/self-registration pages
  and layouts still exist in the source tree but are not routed.
