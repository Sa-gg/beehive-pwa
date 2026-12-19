// ============================================================================
// Live sync with Firebase Firestore (free Spark plan).
//
//  - Auth: Firebase Auth email/password using a dedicated manager "sync
//    account" created in the Firebase console. The Firebase session persists
//    in the browser (IndexedDB) so sync resumes automatically on next launch.
//    The sync password is never stored by the app.
//  - Data: every synced collection record is a Firestore document
//    `bh_<collection>/<recordId>` with a single `payload` field (JSON string).
//    Staff accounts (`users`), the manager PIN, settings and uploaded images
//    are NOT synced (kept on-device).
//  - Offline-first: IndexedDB stays the source of truth. The sync engine
//    (firebaseSyncCore.ts) pushes local diffs when online and applies remote
//    onSnapshot changes unless a local write is pending (local wins).
//  - Security: Firestore rules must allow only the sync account's UID; the
//    Settings card shows the exact rules to paste into the Firebase console.
// ============================================================================

import { initializeApp, deleteApp, type FirebaseApp, type FirebaseOptions } from 'firebase/app';
import {
  getAuth,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  type Auth,
} from 'firebase/auth';
import {
  getFirestore,
  collection,
  doc,
  onSnapshot,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import {
  SyncEngine,
  type SyncBackend,
  type SyncEngineStatus,
  type SyncSnapshotChange,
  type SyncWriteOp,
  type SyncCollection,
} from './firebaseSyncCore';
import {
  parseFirebaseConfig,
  buildFirestoreRules,
  friendlyFirebaseError,
} from './firebaseConfig';

const CONFIG_KEY = 'beehive.firebaseSync.v1';

export interface FirebaseSyncConfig {
  /** Normalized JSON of the Firebase web config (not secret) */
  configJson: string;
  syncEmail: string;
  lastSyncAt: string | null;
  lastError: string | null;
}

export interface FirebaseSyncState {
  configured: boolean;
  connected: boolean;
  connecting: boolean;
  email: string | null;
  uid: string | null;
  projectId: string | null;
  initialLoading: boolean;
  syncing: boolean;
  pending: number;
  lastSyncAt: string | null;
  lastError: string | null;
  online: boolean;
  rules: string | null;
}

const DEFAULT_CONFIG: FirebaseSyncConfig = {
  configJson: '',
  syncEmail: '',
  lastSyncAt: null,
  lastError: null,
};

function safeStorage(): Storage | null {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    // ignore
  }
  return null;
}

function loadConfig(): FirebaseSyncConfig {
  const ls = safeStorage();
  if (!ls) return { ...DEFAULT_CONFIG };
  try {
    const raw = ls.getItem(CONFIG_KEY);
    if (!raw) return { ...DEFAULT_CONFIG };
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_CONFIG, ...(parsed && typeof parsed === 'object' ? parsed : {}) };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

function saveConfig(): void {
  const ls = safeStorage();
  if (!ls) return;
  try {
    ls.setItem(CONFIG_KEY, JSON.stringify(config));
  } catch {
    // ignore
  }
}

let config: FirebaseSyncConfig = loadConfig();

// Runtime (not persisted)
let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let engine: SyncEngine | null = null;
let connecting = false;
let connectedEmail: string | null = null;
let connectedUid: string | null = null;
let connectedProjectId: string | null = null;
let lastStatus: SyncEngineStatus = {
  connected: false,
  initialLoading: false,
  syncing: false,
  pending: 0,
  lastSyncAt: null,
  lastError: null,
};
let initialized = false;
const listeners = new Set<(state: FirebaseSyncState) => void>();

function isOnline(): boolean {
  if (typeof navigator === 'undefined') return true;
  return navigator.onLine !== false;
}

export function getFirebaseSyncConfig(): FirebaseSyncConfig {
  return { ...config };
}

export function getFirebaseSyncState(): FirebaseSyncState {
  const connected = !!(connectedUid && engine && lastStatus.connected);
  return {
    configured: !!config.configJson,
    connected,
    connecting,
    email: connectedEmail || config.syncEmail || null,
    uid: connectedUid,
    projectId: connectedProjectId,
    initialLoading: !!(connected && lastStatus.initialLoading),
    syncing: !!(connected && lastStatus.syncing),
    pending: connected ? lastStatus.pending : 0,
    lastSyncAt: lastStatus.lastSyncAt || config.lastSyncAt,
    lastError: lastStatus.lastError || config.lastError,
    online: isOnline(),
    rules: connectedUid ? buildFirestoreRules(connectedUid) : null,
  };
}

export function subscribeFirebaseSync(listener: (state: FirebaseSyncState) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function emit(): void {
  const snapshot = getFirebaseSyncState();
  listeners.forEach((fn) => {
    try {
      fn(snapshot);
    } catch (err) {
      console.error('[firebase-sync] listener error:', err);
    }
  });
}

function projectIdFromConfigJson(): string {
  try {
    return parseFirebaseConfig(config.configJson).projectId;
  } catch {
    return 'default';
  }
}

// ----------------------------------------------------------------------------
// Firestore backend for the sync engine
// ----------------------------------------------------------------------------

function createFirestoreBackend(database: Firestore): SyncBackend {
  return {
    subscribe(
      collectionName: SyncCollection,
      onChanges: (changes: SyncSnapshotChange[]) => void,
      onError: (error: unknown) => void
    ): () => void {
      const colRef = collection(database, `bh_${collectionName}`);
      return onSnapshot(
        colRef,
        (snapshot) => {
          const changes: SyncSnapshotChange[] = snapshot.docChanges().map((change) => {
            const data = change.doc.data() as { payload?: string } | undefined;
            return {
              type: change.type,
              id: change.doc.id,
              payload: typeof data?.payload === 'string' ? data.payload : undefined,
              fromLocalPending: !!change.doc.metadata.hasPendingWrites,
            };
          });
          // Always notify (even with 0 changes) so the engine knows the
          // initial snapshot for this collection has arrived.
          onChanges(changes);
        },
        (error) => onError(error)
      );
    },

    async commit(ops: SyncWriteOp[]): Promise<void> {
      const batch = writeBatch(database);
      for (const op of ops) {
        const ref = doc(database, `bh_${op.collection}`, op.id);
        if (op.type === 'set') {
          batch.set(ref, { payload: op.payload ?? '' });
        } else {
          batch.delete(ref);
        }
      }
      await batch.commit();
    },
  };
}

// ----------------------------------------------------------------------------
// Engine lifecycle
// ----------------------------------------------------------------------------

function teardownRuntime(): void {
  if (engine) {
    try {
      engine.stop();
    } catch {
      // ignore
    }
    engine = null;
  }
  auth = null;
  if (app) {
    const oldApp = app;
    app = null;
    try {
      void deleteApp(oldApp).catch(() => {});
    } catch {
      // ignore
    }
  }
  lastStatus = {
    connected: false,
    initialLoading: false,
    syncing: false,
    pending: 0,
    lastSyncAt: null,
    lastError: null,
  };
}

async function startEngine(firebaseApp: FirebaseApp): Promise<void> {
  const database = getFirestore(firebaseApp);
  const syncEngine = new SyncEngine(createFirestoreBackend(database), {
    projectId: projectIdFromConfigJson(),
    onStatus: (status) => {
      lastStatus = status;
      if (status.lastSyncAt) {
        config.lastSyncAt = status.lastSyncAt;
        saveConfig();
      }
      if (status.lastError) {
        config.lastError = status.lastError;
        saveConfig();
      } else if (status.connected) {
        config.lastError = null;
      }
      emit();
    },
    formatError: friendlyFirebaseError,
  });
  engine = syncEngine;
  await syncEngine.start();
}

function stopEngine(): void {
  teardownRuntime();
  connectedEmail = null;
  connectedUid = null;
  connectedProjectId = null;
}

/** Connect with Firebase config + sync account email/password. */
export async function connectFirebaseSync(input: {
  configText: string;
  email: string;
  password: string;
}): Promise<{ email: string | null; uid: string }> {
  const email = (input.email || '').trim();
  if (!email) throw new Error('Enter the sync account email');
  if (!input.password) throw new Error('Enter the sync account password');
  const parsedConfig = parseFirebaseConfig(input.configText);
  if (!isOnline()) throw new Error('You are offline — connect to the internet first');

  connecting = true;
  config.lastError = null;
  emit();

  stopEngine();
  try {
    app = initializeApp(parsedConfig as unknown as FirebaseOptions, `beehive-sync-${Date.now()}`);
    auth = getAuth(app);
    const credential = await signInWithEmailAndPassword(auth, email, input.password);
    const user = credential.user;
    if (!user) throw new Error('Firebase sign-in failed');

    config.configJson = JSON.stringify(parsedConfig);
    config.syncEmail = email;
    config.lastError = null;
    config.lastSyncAt = null;
    saveConfig();

    connectedEmail = user.email || email;
    connectedUid = user.uid;
    connectedProjectId = parsedConfig.projectId;
    connecting = false;
    await startEngine(app);
    emit();
    return { email: connectedEmail, uid: user.uid };
  } catch (err: any) {
    connecting = false;
    const message = friendlyFirebaseError(err);
    config.lastError = message;
    saveConfig();
    const failedUid = connectedUid;
    stopEngine();
    // Keep config + the signed-in UID info for the rules hint only if auth
    // succeeded but engine setup failed; otherwise clear connection display.
    void failedUid;
    emit();
    throw new Error(message);
  }
}

/** Disconnect (signs out of Firebase and stops listeners). Config is kept for convenience. */
export async function disconnectFirebaseSync(): Promise<void> {
  const currentAuth = auth;
  stopEngine();
  if (currentAuth) {
    try {
      await signOut(currentAuth);
    } catch {
      // ignore
    }
  }
  config.lastError = null;
  saveConfig();
  emit();
}

/** Re-attach Firestore listeners using the existing Firebase Auth session. */
export async function retryFirebaseSync(): Promise<void> {
  if (!app || !auth?.currentUser) throw new Error('Not signed in — connect Live Sync again');
  if (!isOnline()) throw new Error('You are offline — try again when the internet returns');
  if (engine) {
    engine.stop();
    engine = null;
  }
  lastStatus = {
    connected: false,
    initialLoading: false,
    syncing: false,
    pending: 0,
    lastSyncAt: null,
    lastError: null,
  };
  config.lastError = null;
  saveConfig();
  await startEngine(app);
  emit();
}

/** Push local changes now (also flushes anything queued while offline). */
export async function syncNowFirebase(): Promise<void> {
  if (!engine) throw new Error('Live Sync is not connected');
  if (!isOnline()) throw new Error('You are offline — sync will resume when the internet returns');
  await engine.pushNow();
}

let resumePromise: Promise<void> | null = null;

async function resumeFirebaseSync(): Promise<void> {
  if (!config.configJson || !config.syncEmail) return;
  let parsed: ReturnType<typeof parseFirebaseConfig>;
  try {
    parsed = parseFirebaseConfig(config.configJson);
  } catch {
    return;
  }
  try {
    app = initializeApp(parsed as unknown as FirebaseOptions, `beehive-sync-${Date.now()}`);
    auth = getAuth(app);
    const user = await new Promise<{ uid: string; email: string | null } | null>((resolve) => {
      const unsub = onAuthStateChanged(
        auth!,
        (u) => {
          unsub();
          resolve(u ? { uid: u.uid, email: u.email } : null);
        },
        () => {
          unsub();
          resolve(null);
        }
      );
    });
    if (!user) {
      // Not signed in (e.g. previously disconnected) — keep runtime clean
      teardownRuntime();
      emit();
      return;
    }
    connectedEmail = user.email || config.syncEmail;
    connectedUid = user.uid;
    connectedProjectId = parsed.projectId;
    await startEngine(app);
    emit();
  } catch (err: any) {
    teardownRuntime();
    config.lastError = friendlyFirebaseError(err);
    saveConfig();
    emit();
  }
}

/**
 * Call once at app startup: wires local data changes to the sync engine and
 * resumes a previously authorized Firebase session automatically.
 */
export function initFirebaseSync(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  window.addEventListener('beehive:local-change', () => {
    engine?.schedulePush();
  });
  window.addEventListener('online', () => {
    emit();
    if (engine) engine.schedulePush(400);
  });
  window.addEventListener('offline', () => emit());

  if (config.configJson && config.syncEmail) {
    if (!resumePromise) resumePromise = resumeFirebaseSync();
  }
}
