// ============================================================================
// Browser-side database: in-memory collections backed by IndexedDB.
// Each collection is persisted as one array under its own key ("collection"),
// uploads (images) live in their own object store so business-data writes stay
// small. A BroadcastChannel keeps multiple open tabs in sync.
// ============================================================================

import {
  COLLECTION_STORE,
  UPLOAD_STORE,
  idbClear,
  idbGet,
  idbGetAll,
  idbPut,
} from './idb';
import { buildSeedData } from './seed';
import {
  CURRENT_SCHEMA_VERSION,
  type AddonLinkRecord,
  type CategoryRecord,
  type DbMeta,
  type ExpenseRecord,
  type IngredientRecord,
  type InventoryItemRecord,
  type LoyaltyCustomerRecord,
  type LoyaltyTransactionRecord,
  type MenuItemRecord,
  type OrderItemAddonRecord,
  type OrderItemRecord,
  type OrderRecord,
  type SettingsRecord,
  type StockAuditRecord,
  type StockTransactionRecord,
  type UploadRecord,
  type UserRecord,
  type VariantRecord,
} from './types';

export const COLLECTION_NAMES = [
  'users',
  'categories',
  'menu_items',
  'menu_item_variants',
  'menu_item_addons',
  'menu_item_ingredients',
  'orders',
  'order_items',
  'order_item_addons',
  'inventory_items',
  'stock_transactions',
  'stock_transaction_metadata_audit',
  'expenses',
  'loyalty_customers',
  'loyalty_transactions',
] as const;

export type CollectionName = (typeof COLLECTION_NAMES)[number];

interface CollectionShapes {
  users: UserRecord[];
  categories: CategoryRecord[];
  menu_items: MenuItemRecord[];
  menu_item_variants: VariantRecord[];
  menu_item_addons: AddonLinkRecord[];
  menu_item_ingredients: IngredientRecord[];
  orders: OrderRecord[];
  order_items: OrderItemRecord[];
  order_item_addons: OrderItemAddonRecord[];
  inventory_items: InventoryItemRecord[];
  stock_transactions: StockTransactionRecord[];
  stock_transaction_metadata_audit: StockAuditRecord[];
  expenses: ExpenseRecord[];
  loyalty_customers: LoyaltyCustomerRecord[];
  loyalty_transactions: LoyaltyTransactionRecord[];
}

export interface DbState extends CollectionShapes {
  settings: SettingsRecord;
  uploads: Map<string, UploadRecord>;
  meta: DbMeta;
}

function emptyState(): DbState {
  const seed = buildSeedData();
  return {
    users: [],
    categories: [],
    menu_items: [],
    menu_item_variants: [],
    menu_item_addons: [],
    menu_item_ingredients: [],
    orders: [],
    order_items: [],
    order_item_addons: [],
    inventory_items: [],
    stock_transactions: [],
    stock_transaction_metadata_audit: [],
    expenses: [],
    loyalty_customers: [],
    loyalty_transactions: [],
    settings: seed.settings,
    uploads: new Map(),
    meta: seed.meta,
  };
}

let state: DbState = emptyState();
let initPromise: Promise<void> | null = null;
let syncChannel: BroadcastChannel | null = null;
let syncListenerAttached = false;

export function getDb(): DbState {
  return state;
}

export function isBrowser(): boolean {
  return typeof window !== 'undefined';
}

function setupSyncChannel(): void {
  if (syncListenerAttached || !isBrowser() || typeof BroadcastChannel === 'undefined') return;
  syncListenerAttached = true;
  try {
    syncChannel = new BroadcastChannel('beehive-db-sync');
    syncChannel.onmessage = async (event: MessageEvent) => {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;
      try {
        if (msg.type === 'collections' && Array.isArray(msg.names)) {
          for (const name of msg.names as string[]) {
            if (name === 'uploads') {
              await reloadUploadsFromIdb();
            } else if ((COLLECTION_NAMES as readonly string[]).includes(name)) {
              const rows = await idbGet<unknown[]>(COLLECTION_STORE, name);
              (state as any)[name] = rows ?? [];
            }
          }
          window.dispatchEvent(new CustomEvent('beehive:collections-updated', { detail: { names: msg.names } }));
        } else if (msg.type === 'reset') {
          await reloadAllFromIdb();
          window.dispatchEvent(
            new CustomEvent('beehive:collections-updated', { detail: { names: [...COLLECTION_NAMES, 'settings', 'uploads'] } })
          );
        }
      } catch (err) {
        console.error('[local-db] Sync message failed:', err);
      }
    };
  } catch (err) {
    console.warn('[local-db] BroadcastChannel unavailable:', err);
  }
}

function postSync(msg: unknown): void {
  if (!syncChannel) return;
  try {
    syncChannel.postMessage(msg);
  } catch {
    // ignore postMessage failures
  }
}

/** Notify same-tab listeners (e.g. cloud auto-backup) that data changed. */
function notifyLocalChange(names: string[]): void {
  if (!isBrowser()) return;
  try {
    window.dispatchEvent(new CustomEvent('beehive:local-change', { detail: { names } }));
  } catch {
    // ignore dispatch failures
  }
}

async function reloadUploadsFromIdb(): Promise<void> {
  const uploads = await idbGetAll<UploadRecord>(UPLOAD_STORE);
  state.uploads = new Map(uploads.map((u) => [u.filename, u]));
}

async function reloadAllFromIdb(): Promise<void> {
  const meta = await idbGet<DbMeta>(COLLECTION_STORE, '__meta__');
  if (meta) state.meta = meta;
  for (const name of COLLECTION_NAMES) {
    const rows = await idbGet<unknown[]>(COLLECTION_STORE, name);
    (state as any)[name] = rows ?? [];
  }
  const settings = await idbGet<SettingsRecord>(COLLECTION_STORE, 'settings');
  if (settings) state.settings = settings;
  await reloadUploadsFromIdb();
}

async function persistAll(): Promise<void> {
  for (const name of COLLECTION_NAMES) {
    await idbPut(COLLECTION_STORE, (state as any)[name], name);
  }
  await idbPut(COLLECTION_STORE, state.settings, 'settings');
  await idbPut(COLLECTION_STORE, state.meta, '__meta__');
  for (const upload of state.uploads.values()) {
    await idbPut(UPLOAD_STORE, upload);
  }
}

async function seedState(): Promise<void> {
  const seed = buildSeedData();
  const fresh = emptyState();
  Object.assign(fresh, {
    users: seed.users,
    categories: seed.categories,
    menu_items: seed.menu_items,
    settings: seed.settings,
    meta: seed.meta,
  });
  state = fresh;
}

async function loadOrSeed(): Promise<void> {
  const meta = await idbGet<DbMeta>(COLLECTION_STORE, '__meta__');

  if (!meta || meta.schemaVersion !== CURRENT_SCHEMA_VERSION) {
    await seedState();
    await persistAll();
    setupSyncChannel();
    return;
  }

  state.meta = meta;
  for (const name of COLLECTION_NAMES) {
    const rows = await idbGet<unknown[]>(COLLECTION_STORE, name);
    (state as any)[name] = rows ?? [];
  }
  const settings = await idbGet<SettingsRecord>(COLLECTION_STORE, 'settings');
  state.settings = settings ? { ...buildSeedData().settings, ...settings } : buildSeedData().settings;
  await reloadUploadsFromIdb();
  setupSyncChannel();
}

/** Load IndexedDB into memory (and seed defaults on first launch). */
export function initDb(): Promise<void> {
  if (!initPromise) {
    initPromise = loadOrSeed().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

/** Persist one or more business collections and notify other tabs. */
export async function save(...names: CollectionName[]): Promise<void> {
  for (const name of names) {
    await idbPut(COLLECTION_STORE, (state as any)[name], name);
  }
  postSync({ type: 'collections', names });
  notifyLocalChange(names);
}

export async function saveSettings(): Promise<void> {
  await idbPut(COLLECTION_STORE, state.settings, 'settings');
  postSync({ type: 'collections', names: ['settings'] });
  notifyLocalChange(['settings']);
}

export async function saveMeta(): Promise<void> {
  await idbPut(COLLECTION_STORE, state.meta, '__meta__');
}

export async function saveUpload(upload: UploadRecord): Promise<void> {
  state.uploads.set(upload.filename, upload);
  await idbPut(UPLOAD_STORE, upload);
  postSync({ type: 'collections', names: ['uploads'] });
  notifyLocalChange(['uploads']);
}

export async function deleteUpload(filename: string): Promise<void> {
  state.uploads.delete(filename);
  const db = await import('./idb').then((m) => m.openIdb());
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(UPLOAD_STORE, 'readwrite');
    tx.objectStore(UPLOAD_STORE).delete(filename);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  postSync({ type: 'collections', names: ['uploads'] });
}

/** Wipe everything and restore the original seed data. */
export async function resetDatabase(): Promise<void> {
  await idbClear(COLLECTION_STORE);
  await idbClear(UPLOAD_STORE);
  state = emptyState();
  await seedState();
  await persistAll();
  postSync({ type: 'reset' });
}

/**
 * Replace local business data from an exported backup.
 * Staff accounts (`users`) and the manager PIN are NEVER part of a backup and
 * are always preserved from the current device. (Older backup files that still
 * contain `users` are accepted, but those accounts are ignored.)
 * Returns the number of business records restored.
 */
export async function importDatabase(json: string): Promise<number> {
  const parsed = JSON.parse(json);
  if (!parsed || typeof parsed !== 'object' || !parsed.data || typeof parsed.data !== 'object') {
    throw new Error('Invalid backup file: missing data section');
  }
  const data = parsed.data as Record<string, unknown>;
  if (!Array.isArray(data.menu_items)) {
    throw new Error('Invalid backup file: missing menu items');
  }

  // Preserve local staff accounts and manager PIN — backups never carry these.
  const currentUsers = state.users;
  const currentManagerPin = state.settings.managerPin;

  const fresh = emptyState();
  for (const name of COLLECTION_NAMES) {
    if (name === 'users') {
      fresh.users = currentUsers;
      continue;
    }
    const rows = (data[name] as unknown[]) ?? [];
    (fresh as any)[name] = Array.isArray(rows) ? rows : [];
  }
  fresh.settings = {
    ...fresh.settings,
    ...((data.settings as Partial<SettingsRecord>) ?? {}),
    managerPin: currentManagerPin,
  };
  fresh.meta = { ...fresh.meta, ...((parsed.meta as DbMeta) ?? {}), schemaVersion: CURRENT_SCHEMA_VERSION };
  const uploads = new Map<string, UploadRecord>();
  if (Array.isArray(data.uploads)) {
    for (const up of data.uploads as UploadRecord[]) {
      if (up && typeof up.filename === 'string') uploads.set(up.filename, up);
    }
  }
  fresh.uploads = uploads;

  state = fresh;
  await idbClear(COLLECTION_STORE);
  await idbClear(UPLOAD_STORE);
  await persistAll();
  postSync({ type: 'reset' });

  let count = 0;
  for (const name of COLLECTION_NAMES) {
    if (name === 'users') continue;
    count += ((state as any)[name] as unknown[]).length;
  }
  return count;
}

/**
 * Apply records received from a sync source (e.g. Firestore) into a local
 * collection and persist to IndexedDB. Unlike `save()`, this does NOT fire the
 * `beehive:local-change` event, so the sync engine won't echo remote changes
 * back to the server. Other open tabs are told to reload from IndexedDB.
 */
export async function applyRemoteChanges(
  name: CollectionName,
  upserts: unknown[],
  removedIds: string[]
): Promise<void> {
  if (!(COLLECTION_NAMES as readonly string[]).includes(name)) return;
  const current = ((state as any)[name] as any[]).slice();
  const byId = new Map<string, any>(current.map((r) => [r.id, r]));
  let changed = false;
  for (const rec of upserts) {
    const id = rec && typeof (rec as any).id === 'string' ? (rec as any).id : null;
    if (!id) continue;
    const prev = byId.get(id);
    const recStr = JSON.stringify(rec);
    if (!prev || JSON.stringify(prev) !== recStr) {
      byId.set(id, rec);
      changed = true;
    }
  }
  for (const id of removedIds) {
    if (byId.delete(id)) changed = true;
  }
  if (!changed) return;
  (state as any)[name] = Array.from(byId.values());
  await idbPut(COLLECTION_STORE, (state as any)[name], name);
  postSync({ type: 'collections', names: [name] });
}

/**
 * Serialize local business data (orders, products, inventory, etc.) + uploaded
 * images for backup. Staff accounts (`users`, including password hashes) and
 * the manager PIN are deliberately EXCLUDED so an exported JSON file never
 * exposes login credentials.
 */
export function exportDatabase(): string {
  const data: Record<string, unknown> = {};
  for (const name of COLLECTION_NAMES) {
    if (name === 'users') continue; // never export staff accounts / password hashes
    data[name] = state[name];
  }
  const { managerPin: _managerPin, ...safeSettings } = state.settings;
  data.settings = safeSettings; // never export the manager PIN
  data.uploads = Array.from(state.uploads.values());
  return JSON.stringify(
    {
      format: 'beehive-pos-backup',
      version: CURRENT_SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      includesAccounts: false,
      meta: state.meta,
      data,
    },
    null,
    2
  );
}
