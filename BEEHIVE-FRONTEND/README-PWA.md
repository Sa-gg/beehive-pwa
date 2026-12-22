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
  redirect, no-cache headers for `index.html`/`sw.js`/`manifest.webmanifest`, and long-lived
  cache headers for hashed assets (`/assets/*`) and images. These long cache headers matter:
  without them Netlify re-fetches every file from origin, which made the first offline precache
  take 70+ seconds from this region.
- Manual redeploy from this folder: `netlify deploy --prod` (runs the build, uploads `dist`).
- To deploy automatically on every push, connect the GitHub repo in the Netlify dashboard:
  project → **Project configuration → Build & deploy → Link repository** (or run `netlify init`
  in a terminal and authorize GitHub). The site lives in the `BEEHIVE-FRONTEND` subfolder of the
  repository, so set **Base directory** to `BEEHIVE-FRONTEND`.
- First visit on a new device (or after an update): keep the app online for ~5–10 seconds until
  the green **"Offline Ready"** toast appears. Only then is it safe to go offline.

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

- Seed menu photos are optimized WebP files in `src/assets/menu-webp/` (52 files, ~0.9 MB total)
  and are **inlined into the app bundle as data URLs** (`local/menuImages.ts`, Vite `?inline`).
  Records still store `/menu-images/<item-id>.webp`; `resolveImageUrl()` maps them to the
  inlined data URL. This removes 52 separate network requests from the precache.
- Re-run the optimization with `npm run prepare:assets` (uses `sharp`) if source photos change.
- PWA icons (192, 512, maskable 512, Apple touch icon) are generated into `public/icons/` from the
  BEEHIVE logo.
- Unused large marketing photos were removed from `public/assets/` (public files dropped from
  ~46 MB to ~0.6 MB; the only large artifact left is the lazy-loaded background-removal WASM).
- New image uploads (products, receipts, etc.) are stored in IndexedDB as data URLs and served
  through `resolveImageUrl`. The existing image compression UI still runs before upload.

### PWA

- `vite-plugin-pwa` with `generateSW` (Workbox, runtime inlined into `sw.js`): precaches **13
  files (~3.6 MB)**: `index.html`, one JS bundle, one CSS file, icons, logo, manifest and the small
  Workbox client. SPA navigation fallback is included, so the app reloads and navigates **fully
  offline**.
- Pages are imported statically (no lazy route chunks) and menu photos are inlined, so the whole
  app is essentially one JS bundle. First-time precache on the live Netlify site now completes in
  ~6 seconds (measured) instead of ~70–90 seconds.
- Registration uses `useRegisterSW` from `virtual:pwa-register/react` in `App.tsx`
  (`injectRegister: null` in `vite.config.ts`). On first install it shows a green **"Offline
  Ready"** toast once caching has finished.
- `registerType: 'autoUpdate'` — a new deployment installs in the background and the app reloads
  automatically on the next online visit.
- The optional background-removal ONNX runtime (`/assets/ort*`, ~23 MB WASM) is excluded from
  the precache (`globIgnores`) and stays lazy-loaded on demand.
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
  - **Export Backup** — downloads the business data (orders, menu items, inventory,
    stock transactions, expenses, loyalty, settings, uploads). **Staff accounts (`users`,
    including password hashes) and the manager PIN are never included** in the file
    (`"includesAccounts": false`). If a backup passphrase is configured (see Cloud Backup), the
    export is encrypted (`beehive-backup-YYYY-MM-DD.json.enc`); otherwise plaintext `.json`.
  - **Restore Backup** — imports a backup file (plaintext or encrypted — prompts for the
    passphrase when needed; replaces local business data, then reloads). It **never overwrites
    the device's staff accounts or manager PIN** — those always stay from the current device.
    Older backup files that still contain `users`/`managerPin` are accepted but those sections
    are ignored.
  - **Reset to Default Data** — double-confirm; wipes data and re-seeds defaults.
- Zustand UI preferences and the auth session remain in `localStorage` (`auth-storage`,
  `sidebarCollapsed`, etc.), just like before.

---

## Cloud Backup — Google Drive (free, encrypted, no server)

**Settings → Cloud Backup — Google Drive** (Admin/Manager) connects the PWA to the owner's own
Google Drive and automatically uploads **passphrase-encrypted** backups — no server/VPS and no
third-party database.

### One-time Google setup (~5 minutes, free)

1. Go to `console.cloud.google.com` and create/select a project.
2. **APIs & Services → Library** → search **Google Drive API** → **Enable**.
3. **OAuth consent screen**: External · app name (e.g. BEEHIVE POS) · support email · add your
   Google account as a **Test user** (or publish the app).
4. **Credentials → Create credentials → OAuth client ID → Web application**.
5. Under **Authorized JavaScript origins** add the app origin shown in the Settings card
   (`https://beehive-pwa.netlify.app`, plus `http://localhost:5173` if testing locally).
6. Copy the **Client ID** (not a secret) into the Settings card and choose a **backup passphrase**
   (min 8 characters) → **Connect Google Drive**.

### How it works

- **Scope:** `drive.file` + `openid email` — the app can only see files it created itself, never
  the rest of the Drive. Access tokens live in memory only and expire hourly; automatic backups
  request a fresh token silently while the Google session is active.
- **Storage:** snapshots are uploaded to the app-created folder **“BEEHIVE POS Backups”** named
  `beehive-backup-<timestamp>.json.enc`; the newest **12** are kept, older ones are pruned.
- **Encryption:** the full backup JSON (same content as manual export — no staff accounts, no
  manager PIN) is encrypted in the browser with **AES-256-GCM**, key derived from the passphrase
  via **PBKDF2-SHA256 (310,000 iterations, random salt)** before upload. The passphrase is stored
  locally on the device so automatic backups can run — you need the same passphrase to restore on
  another device.
- **Automatic backup:** a snapshot uploads ~6 seconds after any order/stock/product/etc. change
  (debounced), when the app comes back online, and on startup if the last backup is over 15
  minutes old. **Backup Now** forces one.
- **Restore Later / New Device:** connect Google Drive with the same Client ID + passphrase (or
  use the same device) → **Restore Latest from Drive** (two-step confirm; requests the passphrase
  if needed) → downloads the newest snapshot, decrypts it and restores business data. Local
  staff accounts + manager PIN are preserved. Manual file restore also accepts the encrypted
  `.json.enc` backup (asks for the passphrase).
- **Offline behaviour:** backups queue while offline and upload when online; everything keeps
  working offline. The Google authorization popup may be blocked inside the iOS home-screen app
  — open the site in Safari to connect, then use Settings → Backup Now if automatic token
  refresh is blocked.
- **Note:** `staff accounts/PIN` are not in Drive; if the device is lost, install the PWA on a
  new phone, sign in with the default seeded account (or set up staff again), connect Drive with
  the same passphrase and restore — all business data comes back.

---

## Live Sync — Firebase Firestore (free Spark plan, optional)

**Settings → Live Sync — Firebase Firestore** adds **real-time multi-device sync** on top of the
offline-first app. IndexedDB stays the primary, fully-offline store; Firestore is a cloud mirror
that pushes local changes and delivers remote changes live. (Google Drive backup above remains
the encrypted snapshot/restore safety net — both can be used together.)

### One-time Firebase setup (~5 min, free — Spark plan, no credit card)

1. `console.firebase.google.com` → **Add project** (Analytics optional). Stay on the free Spark plan.
2. **Build → Authentication → Get started → Sign-in method → Email/Password**: Enable → Save.
   Then **Users → Add user**: create a dedicated sync account (e.g. `sync@yourcafe.com`, strong
   password) and copy its **UID**.
3. **Build → Firestore Database → Create database** → Production mode → nearby region (e.g.
   `asia-southeast1`) → Create.
4. **Firestore → Rules**: paste the rules below (template also in `firebase/firestore.rules`) and
   **Publish**. Restricting to the sync account UID is required — `allow if request.auth != null`
   alone would let anyone who signs up with the public API key in.
   ```
   rules_version = '2';
   service cloud.firestore {
     match /databases/{database}/documents {
       match /{document=**} {
         allow read, write: if request.auth != null &&
           request.auth.uid == 'PASTE_YOUR_SYNC_UID_HERE';
       }
     }
   }
   ```
5. **Project settings (gear) → General → Your apps → Web (`</>`)** → register app → copy the
   `firebaseConfig` object.
6. **Settings → Live Sync**: paste the config, sync email and password → **Connect Live Sync**.
   After connecting, **Show Security Rules** displays the exact rules with your UID filled in
   (with a Copy button) — handy if you connected before publishing rules.

### How sync works

- **Synced collections:** `categories`, `menu_items`, `menu_item_variants`, `menu_item_addons`,
  `menu_item_ingredients`, `orders`, `order_items`, `order_item_addons`, `inventory_items`,
  `stock_transactions`, `stock_transaction_metadata_audit`, `expenses`, `loyalty_customers`,
  `loyalty_transactions`.
- **Never synced (stay on-device):** staff accounts (`users`), manager PIN, device settings
  (open/close time, POS toggles, permissions), uploaded images/receipts, login session.
- **Data model:** Firestore documents `bh_<collection>/<recordId>` with one field `payload`
  (JSON-encoded record). The sync engine (`local/firebaseSyncCore.ts`) runs on top of the local
  database: it diffs each collection against a persisted **shadow** (last synced hashes) and
  batches writes (400/doc batch); remote `onSnapshot` changes are applied with
  `applyRemoteChanges` (IndexedDB persisted, no echo).
- **Auth:** Firebase Auth Email/Password with the dedicated sync account; the Firebase session
  persists in the browser so sync resumes automatically on next launch. The password is never
  stored by the app. Tokens are managed by the Firebase SDK.
- **Offline:** everything keeps working against IndexedDB. While offline, local edits queue and
  push when back online; listener changes apply in real time when connected. On the next launch,
  a 3-way merge using the persisted shadow re-syncs edits made offline before the app closed.
- **Conflict policy:** a pending local write always wins (remote snapshots for that record are
  ignored until the push settles); otherwise remote wins, except when the local record changed
  since its last synced hash (local wins and is pushed). On the **first-ever sync** of a device
  (no shadow), remote wins for records that exist in both places and local-only records are
  pushed. Best practice: one primary till writes; manager phones read live.
- **Controls:** live status badge (Initial sync / Syncing (n) / Up to date / Offline), Last sync
  time, **Sync Now** (force push), **Retry / Reconnect** (re-attach listeners after fixing rules),
  **Disconnect** (signs out of Firebase and stops sync; the saved config stays for convenience).
- **Security & privacy:** rules limit all reads/writes to the sync account UID; data is not
  end-to-end encrypted (Google can read Firestore data, like most managed databases) — don't
  link sync on untrusted devices and keep the sync account password private.
- **Free tier (Spark):** 1 GiB stored, 20K document writes/day, 50K reads/day, 20K deletes/day,
  10 GiB/month egress. A café's daily orders are well within write limits. Note each launch with
  sync connected reads the synced documents once for the initial snapshot, so reads grow with
  history — if the project ever exceeds the daily free quota, requests fail until reset; upgrade
  to **Blaze** (pay-as-you-go with budget alerts, same free usage included) if that happens.
  Firestore backups/TTL and Cloud Storage for images are not free — images intentionally stay
  local.

---

## Android App (Capacitor APK) - thermal printer support

The same web build is wrapped as a native **Android app** with **Capacitor 8**
(`android/` project, app ID `com.beehive.pos`). It bundles `dist` inside the APK, so it
works fully offline with no browser, and adds native **ESC/POS thermal receipt printing**.

### What the Android app adds

- **Receipt printing to thermal printers** via `@delicity/capacitor-thermal-printer`
  (ESC/POS; Bluetooth / BLE / Wi-Fi-LAN TCP 9100 / USB; Epson/Star/Brother/Zebra brand SDKs
  when available). Settings -> **Receipt Printer - Thermal (Android app)**: pick paper width
  (58 mm default / 80 mm), **Find Printers**, **Connect & Use** (saved as default),
  **Test Print**, remove saved printers.
- **Receipt text** (customer receipt, kitchen copy, merged receipt, combined bill) is
  rendered as ESC/POS text: 32 columns on 58 mm paper, 48 columns on 80 mm; `₱` becomes
  `PHP ` (the peso sign is not in the printer code page); voided items are skipped.
  In the browser/PWA the same buttons still open the normal print dialog.
- **No service worker** in the app (assets are already local; avoids stale caches after
  APK updates). The PWA on Netlify is unchanged and still auto-updates.
- App icon + splash generated from `public/icons/icon-512.png` (`assets/icon.png`,
  `npx @capacitor/assets generate --android ...`).

### Build the APK

Requirements: JDK 21, Android SDK (`ANDROID_HOME`) with `platforms/android-36`,
`build-tools/36.0.0`, `platform-tools`; `minSdkVersion = 26` (set in
`android/variables.gradle` - required by the printer plugin).

```bash
cd BEEHIVE-FRONTEND
npm install
npm run android:apk      # = npm run build && cap sync android && cd android && gradlew.bat assembleDebug
```

Output: `android/app/build/outputs/apk/debug/app-debug.apk` (debug-signed - installable
directly on a phone/tablet; enable "Install unknown apps" on the device). Rebuild and
reinstall after web changes - unlike the PWA, the APK does not update itself.

Release build (Play Store / wider sharing): create a keystore, add a `release`
signingConfig, run `gradlew.bat assembleRelease` (or `bundleRelease` for AAB).

### Notes / limitations in the Android app

- **Fresh storage:** the APK has its own IndexedDB - connect it to **Live Sync**
  (Settings -> Live Sync) to pull orders/products/settings from Firestore, or restore a
  backup. Staff accounts, manager PIN, device settings and uploaded images stay
  device-local (never synced), so re-create/export-import them on the tablet.
- **A4 report/summary printing** (Sales, Reports, Expenses, Inventory, Stock Transactions)
  uses the browser print dialog and is not available in the WebView - a toast explains
  this. Use the PWA/browser for A4 printouts or export CSV from the app.
- **Google Drive backup** uses an OAuth popup that Google blocks in embedded WebViews; it
  would need a system-browser OAuth flow (`@capacitor/browser` + deep link). Firebase
  email/password Live Sync works unchanged in the app.
- **Bluetooth printers:** grant the Nearby devices permission when asked, and pair the
  printer in Android Bluetooth settings first if needed. Wi-Fi printers must be on the
  same network as the device.
- The printer plugin is a community plugin (`@delicity/capacitor-thermal-printer@8.5.5`)
  and has not been validated on every printer model - test with your actual hardware via
  **Test Print**; the app also supports raw ESC/POS adapters and brand SDKs.

---

## Accountability & Theft Prevention (Staff Attribution)

Every order is attributed to the **actual logged-in staff account (by name)**, not a generic role:

- **`createdBy` — Taken By (Staff):** set when the order is created in POS (the cashier/manager
  who took it). Previously POS wrote only `"Cashier"` / `"Manager"`.
- **`processedBy` — Completed / Paid By:** set to the staff member who **took the payment**
  (`paymentStatus → PAID`, e.g. POS "Pay & Print" / Orders "Mark as Paid") or, if the order was
  completed without prior payment, the staff member who **completed** it. A later kitchen/status
  click (e.g. a cook marking the ticket complete) does **not** overwrite the cashier who took the
  payment.
- **`authorizedBy`** keeps the manager who authorized voids/refunds/complimentary/write-offs, and
  **`notes`** keeps the reason.

Where the manager sees it:

- **Orders → View (order details):** *Taken By (Staff)*, *Completed / Paid By*, *Authorized By
  (Manager)*, and *Notes / Reason* are shown for each order.
- **Reports → Sales tab → Cashier Accountability** (new table, respects the date filter — pick
  **Today** for one day): per staff account shows **Orders Taken**, **Completed / Handled**,
  **Paid**, **Paid Revenue**, and **Flags** — red badges for `voided`, `refunded`,
  `complimentary`, `written off`, and `unpaid/open` orders (or a green **Clean** badge). Counts
  include every order in the period, not just paid ones, so voids/write-offs cannot hide from the
  report. The existing **Staff Performance** table complements it (paid revenue per staff).
- **Sales** page lists Created By / Processed By per transaction with a Processed-By filter.

> Orders created before this update keep their old `"Cashier"`/`"Manager"` labels; all new orders
> record real names. Staff should use their own accounts (do not share the admin login) for the
> attribution to be meaningful.

---

## Scripts

Run from `BEEHIVE-FRONTEND/`:

| Command | Description |
|---------|-------------|
| `npm run dev` | Vite dev server (hot reload) |
| `npm run build` | Type-check (`tsc -b`) + production build + service worker generation |
| `npm run preview` | Serve the production build locally (test PWA/offline) |
| `npm run prepare:assets` | Regenerate optimized menu WebP images and PWA icons |
| `npm run test:local` | Node test-suite for the local data layer/services (46 tests, uses `fake-indexeddb`) |
| `npm run lint` | ESLint |

### Verification performed

- `npm run test:local` — **46/46 passing**: seeding, auth & PIN, categories/menu CRUD, inventory &
  stock transactions, recipes & auto out-of-stock, variants/add-ons & price calculation, orders
  (numbering, stock deduction on completion, replenishment on void, merges, tab items), staff
  accountability attribution (`createdBy` / `processedBy`, payment attribution not overwritten by
  kitchen completion), loyalty stamps/rewards/cards, expenses, sales reports, dashboard, settings,
  uploads, backup export/import (no accounts/PIN exported, local accounts/PIN preserved, legacy
  backups ignored for accounts).
- Headless Chromium E2E against the production build — **24/24 passing** with zero console errors,
  page errors or failed requests: manifest & service-worker precache (13 entries), login, IndexedDB
  seeding, POS image loading (51/51 inlined images), creating an order via the UI
  (`ORD-YYYYMMDD-00001`), order details showing *Taken By (Staff) = Admin User*, Reports showing
  the Cashier Accountability table with the `unpaid/open` flag, all staff pages rendering
  (Products 52 images), backup export → reset → restore (backup JSON verified to contain no
  `users`, no `managerPin`, no password data), **offline reload** (dashboard + orders + 51/51 POS
  images from cache), session persistence and invalid-login error handling.
- Cloud backup flow tested end-to-end in headless Chromium with Google's APIs mocked: connect
  (OAuth mock) → encrypted envelope uploaded (verified by decrypting; contains no plaintext and
  no accounts) → auto-backup ~6s after a POS order (snapshot includes the order) → manual export
  encrypted `.json.enc` → Backup Now → Reset → Restore Latest from Drive restores the order;
  connection config persists across reset; zero console errors.
- Firebase live-sync engine tested in Node with a mock backend (**7 tests**, part of the 46):
  config parsing (`firebaseConfig` JS/JSON), rules generation, initial sync (remote wins on
  first sync, local-only records pushed, users/settings/uploads never synced), local edit/delete
  push, remote update/delete apply, pending local write wins over concurrent remote change,
  restart with persisted shadow (offline edit synced via 3-way merge, unchanged records not
  re-pushed), failed push error handling + retry. UI card verified in headless Chromium (visible,
  invalid config rejected with a friendly error, no console errors; main E2E remains 24/24).
  The real Firebase sign-in/Firestore connection could not be exercised here because it requires
  the owner's own Firebase project (same as the Google OAuth client for Drive backup).
- Live Netlify site verified: precache **13 entries in ~6 s**, "Offline Ready" toast, persistent
  profile cold-start offline; new order records `createdBy: "Admin User"`, order details show
  Taken By, Reports shows Cashier Accountability, and the downloaded backup has no `users`,
  `managerPin`, or password data.

### Offline troubleshooting

- **"You're offline" after installing:** open the installed app once while connected and wait for
  the green **"Offline Ready"** toast (about 5–10 seconds). Do not switch to airplane mode until
  you see it. On Android Chrome the installed app shares the browser's cache; on iOS the Home
  Screen app may need its own first online load before it works offline.
- **After a new deployment:** open the app online once — the new version installs itself and
  reloads automatically, then shows "Offline Ready" again.
- Already-installed copies from before the caching fix will pick up the new service worker on the
  next online open (may require one reload); reinstalling is not necessary.

### Known limitations

- Data is per browser profile/device and is not synchronized between devices (by design —
  no server). Always keep an exported backup.
- Clearing site data / uninstalling the PWA erases local data (restore from backup).
- "Remove background" uses a large ONNX WASM asset (~23 MB, lazy-loaded on demand and **not**
  precached, so it requires network the first time it is used).
- Only the staff/admin flows are included; the old unreferenced customer/self-registration pages
  and layouts still exist in the source tree but are not routed.
