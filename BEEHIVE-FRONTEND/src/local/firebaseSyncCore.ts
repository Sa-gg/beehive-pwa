// ============================================================================
// Firebase sync engine (pure local <-> backend replication logic).
//
// The backend is injected (see `SyncBackend`) so the tricky parts — 3-way
// merge, initial sync, local-wins for pending offline edits, conflict policy,
// deletion propagation, push batching, shadow persistence — can be unit tested
// without a live Firebase project. `firebaseSync.ts` wires the real Firestore
// backend + Firebase Auth around this engine.
//
// Sync model:
//  - Firestore collections are `bh_<localCollection>`; each doc id is the
//    record id and its only field is `payload` (the JSON-encoded record).
//  - `shadow` = last known synced hash per record (persisted in IndexedDB).
//  - Local change:
//      * if local hash == shadow           -> unchanged
//      * if local hash != shadow           -> push set (local wins for offline edits)
//      * shadow has id but local missing   -> push delete
//  - Remote change (snapshot):
//      * ignore echoes of our own pending writes
//      * ignore while a local write for that record is pending (local wins)
//      * local == remote                   -> just record shadow
//      * local changed since last sync     -> local wins, schedule push
//      * otherwise (incl. first-ever sync) -> remote wins, apply locally
//  - Initial snapshot with no shadow: remote wins for existing ids; local-only
//    records are pushed after all initial snapshots arrive.
// ============================================================================

import { COLLECTION_STORE, idbGet, idbPut } from './idb';
import { applyRemoteChanges, getDb, initDb } from './db';

export const SYNC_COLLECTIONS = [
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

export type SyncCollection = (typeof SYNC_COLLECTIONS)[number];

export interface SyncSnapshotChange {
  type: 'added' | 'modified' | 'removed';
  id: string;
  /** JSON-encoded record for added/modified */
  payload?: string;
  /** True when the change is the echo of our own queued local write */
  fromLocalPending?: boolean;
}

export interface SyncWriteOp {
  collection: SyncCollection;
  id: string;
  type: 'set' | 'delete';
  payload?: string;
}

export interface SyncBackend {
  subscribe(
    collection: SyncCollection,
    onChanges: (changes: SyncSnapshotChange[]) => void,
    onError: (error: unknown) => void
  ): () => void;
  commit(ops: SyncWriteOp[]): Promise<void>;
}

export interface SyncEngineStatus {
  connected: boolean;
  initialLoading: boolean;
  syncing: boolean;
  pending: number;
  lastSyncAt: string | null;
  lastError: string | null;
}

export interface SyncEngineOptions {
  projectId: string;
  onStatus?: (status: SyncEngineStatus) => void;
  isOnline?: () => boolean;
  formatError?: (err: unknown) => string;
  debounceMs?: number;
}

const SHADOW_KEY = '__firebase_shadow__';
const MAX_BATCH_OPS = 400;

interface PersistedShadow {
  projectId: string;
  collections: Record<string, Record<string, string>>;
}

function hashRecordString(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16) + ':' + s.length;
}

function hashRecord(rec: unknown): string {
  return hashRecordString(JSON.stringify(rec));
}

export class SyncEngine {
  private readonly backend: SyncBackend;
  private readonly projectId: string;
  private readonly onStatus?: (status: SyncEngineStatus) => void;
  private readonly isOnline: () => boolean;
  private readonly formatError: (err: unknown) => string;
  private readonly debounceMs: number;

  private shadow = new Map<string, Map<string, string>>();
  private pendingLocal = new Map<string, Set<string>>();
  private unsubs: Array<() => void> = [];
  private started = false;
  private stopping = false;
  private waitingFirst = new Set<string>();
  private snapshotQueue: Promise<void> = Promise.resolve();
  private pushInFlight = false;
  private pushAgain = false;
  private pushTimer: ReturnType<typeof setTimeout> | null = null;
  private lastSyncAt: string | null = null;
  private lastError: string | null = null;

  constructor(backend: SyncBackend, options: SyncEngineOptions) {
    this.backend = backend;
    this.projectId = options.projectId || 'default';
    this.onStatus = options.onStatus;
    this.isOnline = options.isOnline || (() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));
    this.formatError = options.formatError || ((err: any) => String(err?.message || err || 'Sync error'));
    this.debounceMs = options.debounceMs ?? 600;
  }

  getStatus(): SyncEngineStatus {
    let pending = 0;
    for (const set of this.pendingLocal.values()) pending += set.size;
    return {
      connected: this.started,
      initialLoading: this.started && this.waitingFirst.size > 0,
      syncing: this.started && (this.pushInFlight || pending > 0 || this.waitingFirst.size > 0),
      pending,
      lastSyncAt: this.lastSyncAt,
      lastError: this.lastError,
    };
  }

  private emit(): void {
    this.onStatus?.(this.getStatus());
  }

  private shadowCol(collection: string): Map<string, string> {
    let map = this.shadow.get(collection);
    if (!map) {
      map = new Map();
      this.shadow.set(collection, map);
    }
    return map;
  }

  private getLocalRecords(collection: string): any[] {
    return ((getDb() as any)[collection] as any[]) || [];
  }

  private markPending(collection: string, id: string): void {
    let set = this.pendingLocal.get(collection);
    if (!set) {
      set = new Set();
      this.pendingLocal.set(collection, set);
    }
    set.add(id);
  }

  private clearPending(collection: string, id: string): void {
    this.pendingLocal.get(collection)?.delete(id);
  }

  private async loadShadow(): Promise<void> {
    this.shadow = new Map();
    try {
      const saved = await idbGet<PersistedShadow>(COLLECTION_STORE, SHADOW_KEY);
      if (saved && saved.projectId === this.projectId && saved.collections) {
        for (const [col, recs] of Object.entries(saved.collections)) {
          this.shadow.set(col, new Map(Object.entries(recs || {})));
        }
      }
    } catch {
      // start with empty shadow
    }
  }

  private async saveShadow(): Promise<void> {
    const collections: Record<string, Record<string, string>> = {};
    for (const [col, map] of this.shadow) {
      if (map.size > 0) collections[col] = Object.fromEntries(map);
    }
    try {
      await idbPut(COLLECTION_STORE, { projectId: this.projectId, collections } as PersistedShadow, SHADOW_KEY);
    } catch {
      // non-fatal
    }
  }

  /** Load shadow and attach realtime listeners. */
  async start(): Promise<void> {
    if (this.started) return;
    this.stopping = false;
    await initDb();
    await this.loadShadow();
    this.started = true;
    this.lastError = null;
    this.waitingFirst = new Set<string>(SYNC_COLLECTIONS);
    this.emit();

    for (const col of SYNC_COLLECTIONS) {
      const unsub = this.backend.subscribe(
        col,
        (changes) => {
          this.snapshotQueue = this.snapshotQueue
            .then(() => this.handleChanges(col, changes))
            .catch((err) => {
              this.lastError = this.formatError(err);
              this.emit();
            });
        },
        (err) => {
          this.lastError = this.formatError(err);
          this.emit();
        }
      );
      this.unsubs.push(unsub);
    }
    this.emit();
  }

  stop(): void {
    this.stopping = true;
    if (this.pushTimer) {
      clearTimeout(this.pushTimer);
      this.pushTimer = null;
    }
    for (const unsub of this.unsubs) {
      try {
        unsub();
      } catch {
        // ignore
      }
    }
    this.unsubs = [];
    this.started = false;
    this.waitingFirst.clear();
    this.emit();
  }

  private async handleChanges(collection: SyncCollection, changes: SyncSnapshotChange[]): Promise<void> {
    if (!this.started || this.stopping) return;
    const localById = new Map<string, any>(this.getLocalRecords(collection).map((r) => [r.id, r]));
    const pendingSet = this.pendingLocal.get(collection);
    const shadowCol = this.shadowCol(collection);
    const upserts: unknown[] = [];
    const removes: string[] = [];
    let shadowChanged = false;
    let localWins = false;

    for (const ch of changes) {
      if (ch.fromLocalPending) continue;

      if (ch.type === 'removed') {
        if (pendingSet?.has(ch.id)) continue; // our own pending edit/delete in flight
        if (localById.has(ch.id)) removes.push(ch.id);
        if (shadowCol.delete(ch.id)) shadowChanged = true;
        continue;
      }

      const payload = ch.payload;
      if (typeof payload !== 'string') continue;
      let remoteRec: any;
      try {
        remoteRec = JSON.parse(payload);
      } catch {
        continue;
      }
      if (!remoteRec || typeof remoteRec !== 'object') continue;
      if (remoteRec.id !== ch.id) remoteRec.id = ch.id;
      const remoteHash = hashRecord(remoteRec);
      const localRec = localById.get(ch.id);
      const shadowHash = shadowCol.get(ch.id) ?? null;

      if (localRec) {
        const localHash = hashRecord(localRec);
        if (localHash === remoteHash) {
          if (shadowHash !== remoteHash) {
            shadowCol.set(ch.id, remoteHash);
            shadowChanged = true;
          }
          continue;
        }
        if (pendingSet?.has(ch.id)) continue; // local write pending -> local wins
        if (shadowHash !== null && localHash !== shadowHash) {
          // local changed since last sync -> local wins; push after
          localWins = true;
          continue;
        }
        // remote wins (also first-ever sync with no shadow)
        upserts.push(remoteRec);
        shadowCol.set(ch.id, remoteHash);
        shadowChanged = true;
      } else {
        upserts.push(remoteRec);
        localById.set(ch.id, remoteRec);
        shadowCol.set(ch.id, remoteHash);
        shadowChanged = true;
      }
    }

    if (upserts.length > 0 || removes.length > 0) {
      await applyRemoteChanges(collection, upserts, removes);
    }
    if (shadowChanged) await this.saveShadow();

    if (this.waitingFirst.delete(collection) && this.waitingFirst.size === 0) {
      // First snapshots for every collection have been processed
      this.lastSyncAt = new Date().toISOString();
      this.emit();
      await this.pushChanges();
      return;
    }
    if (localWins) this.schedulePush();
  }

  /** Debounced push of local changes. */
  schedulePush(delay = this.debounceMs): void {
    if (!this.started || this.stopping) return;
    if (this.pushTimer) clearTimeout(this.pushTimer);
    this.pushTimer = setTimeout(() => {
      this.pushTimer = null;
      void this.pushChanges();
    }, delay);
  }

  /** Force an immediate push (e.g. Sync Now or coming back online). */
  async pushNow(): Promise<void> {
    if (!this.started || this.stopping) return;
    if (this.pushTimer) {
      clearTimeout(this.pushTimer);
      this.pushTimer = null;
    }
    await this.pushChanges();
  }

  private async pushChanges(): Promise<void> {
    if (!this.started || this.stopping) return;
    if (this.pushInFlight) {
      this.pushAgain = true;
      return;
    }
    if (!this.isOnline()) {
      this.emit();
      return;
    }
    this.pushInFlight = true;
    this.emit();
    try {
      do {
        this.pushAgain = false;
        await initDb();

        const ops: Array<SyncWriteOp & { hash?: string }> = [];
        for (const col of SYNC_COLLECTIONS) {
          const shadowCol = this.shadowCol(col);
          const pendingSet = this.pendingLocal.get(col);
          const localRecords = this.getLocalRecords(col);
          const localIds = new Set<string>();

          for (const rec of localRecords) {
            const id = rec && typeof rec.id === 'string' ? rec.id : null;
            if (!id) continue;
            localIds.add(id);
            if (pendingSet?.has(id)) continue;
            const payload = JSON.stringify(rec);
            const hash = hashRecordString(payload);
            if (shadowCol.get(id) !== hash) {
              ops.push({ collection: col, id, type: 'set', payload, hash });
            }
          }
          for (const id of Array.from(shadowCol.keys())) {
            if (!localIds.has(id) && !pendingSet?.has(id)) {
              ops.push({ collection: col, id, type: 'delete' });
            }
          }
        }

        if (ops.length === 0) {
          this.lastError = null;
          break;
        }

        for (const op of ops) this.markPending(op.collection, op.id);
        this.emit();

        for (let i = 0; i < ops.length; i += MAX_BATCH_OPS) {
          const chunk = ops.slice(i, i + MAX_BATCH_OPS);
          try {
            await this.backend.commit(
              chunk.map(({ collection, id, type, payload }) => ({ collection, id, type, payload }))
            );
          } catch (err) {
            for (const op of chunk) this.clearPending(op.collection, op.id);
            this.lastError = this.formatError(err);
            this.emit();
            return;
          }
          for (const op of chunk) {
            const shadowCol = this.shadowCol(op.collection);
            if (op.type === 'set') shadowCol.set(op.id, op.hash!);
            else shadowCol.delete(op.id);
            this.clearPending(op.collection, op.id);
          }
          await this.saveShadow();
          this.lastSyncAt = new Date().toISOString();
          this.lastError = null;
          this.emit();
        }
      } while (this.pushAgain && !this.stopping);
    } finally {
      this.pushInFlight = false;
      this.emit();
    }
  }
}
