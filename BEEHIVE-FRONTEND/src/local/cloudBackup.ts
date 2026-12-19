// ============================================================================
// Cloud backup to the owner's own Google Drive (free, no server).
//
// How it works:
//  - Auth: Google Identity Services token client (OAuth, scope `drive.file`
//    + `openid email`). The app can only see files it created itself; access
//    tokens live in memory only (never persisted).
//  - Storage: encrypted backup snapshots (AES-256-GCM, see backupCrypto.ts)
//    are uploaded to an app-created folder "BEEHIVE POS Backups". The newest
//    12 snapshots are kept; older ones are pruned.
//  - Auto backup: after any local data change (debounced) + when the app comes
//    back online, a silent token is requested and a new snapshot is uploaded.
//    If Google requires interaction, the state flags `needsAuth` so Settings
//    can prompt the manager to reconnect.
//  - Restore: downloads the newest snapshot, decrypts with the backup
//    passphrase and imports it (accounts + manager PIN are preserved by
//    importDatabase).
//
// Configuration (OAuth Client ID, passphrase, auto-backup preference, last
// backup info) is stored locally in localStorage.
// ============================================================================

import { exportDatabase } from './db';
import { restoreBackupText } from './backup';
import { encryptBackup, isEncryptedBackup, MIN_BACKUP_PASSPHRASE_LENGTH } from './backupCrypto';

const CONFIG_KEY = 'beehive.cloudBackup.v1';
const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
const DRIVE_API = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';
const GOOGLE_SCOPE = 'https://www.googleapis.com/auth/drive.file openid email';
const FOLDER_NAME = 'BEEHIVE POS Backups';
const FILE_PREFIX = 'beehive-backup-';
const MAX_SNAPSHOTS = 12;
const AUTO_DEBOUNCE_MS = 6000;
const STARTUP_CATCHUP_MS = 15000;
const STALE_AFTER_MS = 15 * 60 * 1000;

export interface CloudBackupConfig {
  clientId: string;
  passphrase: string;
  autoBackup: boolean;
  connectedEmail: string | null;
  folderId: string | null;
  lastBackupAt: string | null;
  lastBackupFile: string | null;
  lastError: string | null;
}

export interface CloudBackupState {
  configured: boolean;
  connected: boolean;
  clientId: string;
  passphraseSet: boolean;
  autoBackup: boolean;
  connectedEmail: string | null;
  lastBackupAt: string | null;
  lastBackupFile: string | null;
  syncing: boolean;
  needsAuth: boolean;
  lastError: string | null;
  online: boolean;
}

const DEFAULT_CONFIG: CloudBackupConfig = {
  clientId: '',
  passphrase: '',
  autoBackup: true,
  connectedEmail: null,
  folderId: null,
  lastBackupAt: null,
  lastBackupFile: null,
  lastError: null,
};

class NeedsAuthError extends Error {
  readonly code = 'NEEDS_AUTH';
}

class DriveError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

// ----------------------------------------------------------------------------
// Local config + observable state
// ----------------------------------------------------------------------------

function safeStorage(): Storage | null {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    // storage access denied
  }
  return null;
}

function loadConfig(): CloudBackupConfig {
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
    // storage full / denied
  }
}

let config: CloudBackupConfig = loadConfig();
let token: { value: string; expiresAt: number } | null = null;
let syncing = false;
let needsAuth = false;
let pendingBackup = false;
let gisPromise: Promise<void> | null = null;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let initialized = false;

const listeners = new Set<(state: CloudBackupState) => void>();

function isOnline(): boolean {
  if (typeof navigator === 'undefined') return true;
  return navigator.onLine !== false;
}

function buildState(): CloudBackupState {
  return {
    configured: !!(config.clientId && config.passphrase),
    connected: !!(config.clientId && config.passphrase && (config.connectedEmail || config.folderId)),
    clientId: config.clientId,
    passphraseSet: !!config.passphrase,
    autoBackup: config.autoBackup,
    connectedEmail: config.connectedEmail,
    lastBackupAt: config.lastBackupAt,
    lastBackupFile: config.lastBackupFile,
    syncing,
    needsAuth,
    lastError: config.lastError,
    online: isOnline(),
  };
}

function emit(): void {
  const snapshot = buildState();
  listeners.forEach((fn) => {
    try {
      fn(snapshot);
    } catch (err) {
      console.error('[cloud-backup] listener error:', err);
    }
  });
}

export function getCloudBackupConfig(): CloudBackupConfig {
  return { ...config };
}

export function getCloudBackupState(): CloudBackupState {
  return buildState();
}

export function subscribeCloudBackup(listener: (state: CloudBackupState) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// ----------------------------------------------------------------------------
// Google Identity Services (token client)
// ----------------------------------------------------------------------------

function loadGis(): Promise<void> {
  if (typeof window === 'undefined') return Promise.reject(new Error('Not in a browser'));
  const w = window as any;
  if (w.google?.accounts?.oauth2?.initTokenClient) return Promise.resolve();
  if (gisPromise) return gisPromise;
  gisPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-beehive-gis]');
    const onReady = () => {
      if (w.google?.accounts?.oauth2?.initTokenClient) resolve();
      else reject(new Error('Google sign-in library failed to initialize'));
    };
    if (existing) {
      if (w.google?.accounts?.oauth2?.initTokenClient) resolve();
      else {
        existing.addEventListener('load', onReady, { once: true });
        existing.addEventListener('error', () => reject(new Error('Could not load Google sign-in')), { once: true });
      }
      return;
    }
    const script = document.createElement('script');
    script.src = GIS_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.dataset.beehiveGis = '1';
    script.onload = onReady;
    script.onerror = () => {
      gisPromise = null;
      reject(new Error('Could not load Google sign-in (are you online?)'));
    };
    document.head.appendChild(script);
  });
  return gisPromise;
}

async function requestToken(interactive: boolean): Promise<string> {
  if (token && token.expiresAt > Date.now() + 60000) return token.value;
  if (!config.clientId) throw new NeedsAuthError('Google OAuth Client ID is not configured');
  await loadGis();
  const w = window as any;
  return new Promise<string>((resolve, reject) => {
    let settled = false;
    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      reject(err);
    };
    try {
      const client = w.google.accounts.oauth2.initTokenClient({
        client_id: config.clientId,
        scope: GOOGLE_SCOPE,
        callback: (resp: any) => {
          if (!resp || resp.error) {
            fail(new Error(resp?.error_description || resp?.error || 'Google authorization failed'));
            return;
          }
          if (settled) return;
          settled = true;
          const expiresIn = Number(resp.expires_in) || 3600;
          token = {
            value: resp.access_token,
            expiresAt: Date.now() + Math.max(60, expiresIn - 90) * 1000,
          };
          resolve(resp.access_token);
        },
        error_callback: (err: any) => {
          const type = err?.type ? String(err.type) : 'authorization_error';
          const message =
            type === 'popup_closed'
              ? 'Google sign-in was closed before finishing'
              : type === 'popup_failed_to_open'
                ? 'Google sign-in popup was blocked. Allow popups for this site and try again (on iPhone, open the site in Safari instead of the home-screen app).'
                : `Google authorization failed (${type})`;
          fail(new Error(message));
        },
      });
      client.requestAccessToken(interactive ? {} : { prompt: '' });
    } catch (err: any) {
      fail(new Error(err?.message || 'Could not start Google authorization'));
    }
  });
}

async function ensureToken(interactive: boolean): Promise<string> {
  try {
    return await requestToken(interactive);
  } catch (err: any) {
    if (!interactive) {
      throw new NeedsAuthError(
        err?.message || 'Google Drive needs re-authorization. Open Settings → Cloud Backup and press Backup Now.'
      );
    }
    throw err;
  }
}

// ----------------------------------------------------------------------------
// Drive helpers
// ----------------------------------------------------------------------------

async function driveFetch(
  url: string,
  interactive: boolean,
  init: RequestInit = {}
): Promise<Response> {
  const accessToken = await ensureToken(interactive);
  const headers = new Headers(init.headers || {});
  headers.set('Authorization', `Bearer ${accessToken}`);
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers });
  } catch {
    throw new Error('Cannot reach Google Drive — check your internet connection');
  }
  if (res.status === 401) {
    token = null;
    throw new NeedsAuthError('Google Drive authorization expired — reconnect in Settings → Cloud Backup');
  }
  if (!res.ok) {
    let message = `Google Drive request failed (${res.status})`;
    try {
      const j: any = await res.json();
      if (j?.error?.message) message = j.error.message;
    } catch {
      // response wasn't JSON
    }
    throw new DriveError(message, res.status);
  }
  return res;
}

async function driveJson(url: string, interactive: boolean, init: RequestInit = {}): Promise<any> {
  const res = await driveFetch(url, interactive, init);
  return res.json();
}

interface DriveFile {
  id: string;
  name: string;
  createdTime?: string;
  size?: string;
}

async function ensureFolderId(interactive: boolean): Promise<string> {
  if (config.folderId) return config.folderId;
  const params = new URLSearchParams({
    q: `name='${FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false`,
    fields: 'files(id,name)',
    pageSize: '5',
    spaces: 'drive',
  });
  const listed = await driveJson(`${DRIVE_API}?${params.toString()}`, interactive);
  let folderId: string | undefined = listed?.files?.[0]?.id;
  if (!folderId) {
    const created = await driveJson(`${DRIVE_API}?fields=id`, interactive, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: FOLDER_NAME,
        mimeType: 'application/vnd.google-apps.folder',
        appProperties: { beehive: 'cloudBackup' },
      }),
    });
    folderId = created?.id;
  }
  if (!folderId) throw new Error('Could not create the Google Drive backup folder');
  config.folderId = folderId;
  saveConfig();
  return folderId;
}

async function listBackups(interactive: boolean): Promise<DriveFile[]> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const folderId = await ensureFolderId(interactive);
    const params = new URLSearchParams({
      q: `'${folderId}' in parents and trashed=false and name contains '${FILE_PREFIX}'`,
      fields: 'files(id,name,createdTime,size)',
      orderBy: 'createdTime desc',
      pageSize: '100',
      spaces: 'drive',
    });
    try {
      const data = await driveJson(`${DRIVE_API}?${params.toString()}`, interactive);
      const files: DriveFile[] = Array.isArray(data?.files) ? data.files : [];
      files.sort((a, b) => String(b.createdTime || '').localeCompare(String(a.createdTime || '')));
      return files;
    } catch (err) {
      if (err instanceof DriveError && (err.status === 404 || err.status === 403) && attempt === 0) {
        // Stored folder may have been deleted in Drive — re-find/create it once.
        config.folderId = null;
        saveConfig();
        continue;
      }
      throw err;
    }
  }
  return [];
}

async function uploadSnapshot(
  encryptedEnvelope: string,
  interactive: boolean
): Promise<{ id: string; name: string }> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const folderId = await ensureFolderId(interactive);
    const now = new Date();
    const name = `${FILE_PREFIX}${now.toISOString().replace(/[:.]/g, '-')}.json.enc`;
    const boundary = `beehive${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
    const metadata = {
      name,
      parents: [folderId],
      mimeType: 'application/json',
      appProperties: { beehiveBackup: '1' },
    };
    const body =
      `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: application/json\r\n\r\n` +
      `${encryptedEnvelope}\r\n` +
      `--${boundary}--`;
    try {
      const data = await driveJson(
        `${DRIVE_UPLOAD_API}?uploadType=multipart&fields=id,name,createdTime`,
        interactive,
        {
          method: 'POST',
          headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
          body,
        }
      );
      return { id: data.id, name: data.name || name };
    } catch (err) {
      if (err instanceof DriveError && (err.status === 404 || err.status === 403) && attempt === 0) {
        config.folderId = null;
        saveConfig();
        continue;
      }
      throw err;
    }
  }
  throw new Error('Could not upload the backup to Google Drive');
}

async function pruneOldSnapshots(interactive: boolean): Promise<void> {
  const files = await listBackups(interactive);
  for (const file of files.slice(MAX_SNAPSHOTS)) {
    try {
      await driveFetch(`${DRIVE_API}/${file.id}`, interactive, { method: 'DELETE' });
    } catch {
      // Pruning is best-effort; don't fail the backup because of it.
    }
  }
}

function friendlyError(err: any): string {
  if (err instanceof NeedsAuthError) return err.message;
  if (err?.message) return String(err.message);
  return 'Unknown error';
}

// ----------------------------------------------------------------------------
// Public operations
// ----------------------------------------------------------------------------

/** Connect Google Drive (interactive OAuth) and upload the first snapshot. */
export async function connectGoogleDrive(input: {
  clientId: string;
  passphrase: string;
  autoBackup?: boolean;
}): Promise<{ email: string | null; file: string | null }> {
  const clientId = (input.clientId || '').trim();
  if (!clientId) throw new Error('Google OAuth Client ID is required');
  if (!input.passphrase || input.passphrase.length < MIN_BACKUP_PASSPHRASE_LENGTH) {
    throw new Error(`Backup passphrase must be at least ${MIN_BACKUP_PASSPHRASE_LENGTH} characters`);
  }
  if (!isOnline()) throw new Error('You are offline — connect to the internet first');

  config.clientId = clientId;
  config.passphrase = input.passphrase;
  if (input.autoBackup !== undefined) config.autoBackup = input.autoBackup;
  config.connectedEmail = null;
  config.folderId = null;
  config.lastError = null;
  token = null;
  needsAuth = false;
  saveConfig();
  emit();

  try {
    const accessToken = await requestToken(true);
    // Resolve the Google account email for display
    let email: string | null = null;
    try {
      const r = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (r.ok) {
        const j: any = await r.json();
        email = j.email || null;
      }
    } catch {
      // email is just informational
    }
    config.connectedEmail = email;
    saveConfig();
    await ensureFolderId(true);
    const result = await backupToDriveNow({ interactive: true });
    return { email, file: result.file };
  } catch (err) {
    config.lastError = friendlyError(err);
    saveConfig();
    emit();
    throw err;
  }
}

/** Upload an encrypted snapshot now. */
export async function backupToDriveNow(opts: { interactive?: boolean } = {}): Promise<{
  file: string;
  at: string;
}> {
  const interactive = opts.interactive !== false;
  if (!config.clientId) throw new Error('Google OAuth Client ID is not configured');
  if (!config.passphrase || config.passphrase.length < MIN_BACKUP_PASSPHRASE_LENGTH) {
    throw new Error('Backup passphrase is not set');
  }
  if (!isOnline()) throw new Error('You are offline — the backup will run when the internet returns');
  if (syncing) {
    pendingBackup = true;
    return { file: config.lastBackupFile || '', at: config.lastBackupAt || '' };
  }

  syncing = true;
  emit();
  try {
    const encrypted = await encryptBackup(exportDatabase(), config.passphrase);
    const uploaded = await uploadSnapshot(encrypted, interactive);
    const at = new Date().toISOString();
    config.lastBackupAt = at;
    config.lastBackupFile = uploaded.name;
    config.lastError = null;
    needsAuth = false;
    saveConfig();
    emit();
    try {
      await pruneOldSnapshots(interactive);
    } catch (err) {
      console.warn('[cloud-backup] pruning old snapshots failed:', err);
    }
    return { file: uploaded.name, at };
  } catch (err) {
    config.lastError = friendlyError(err);
    if (err instanceof NeedsAuthError) needsAuth = true;
    saveConfig();
    throw err;
  } finally {
    syncing = false;
    emit();
    if (pendingBackup) {
      pendingBackup = false;
      scheduleAutoBackup(500);
    }
  }
}

/** Download the newest snapshot from Drive, decrypt and restore it. */
export async function restoreLatestFromDrive(opts: {
  interactive?: boolean;
  passphrase?: string;
} = {}): Promise<{ file: string; restored: number; encrypted: boolean }> {
  const interactive = opts.interactive !== false;
  if (!config.clientId) throw new Error('Connect Google Drive first');
  if (!isOnline()) throw new Error('You are offline — connect to the internet to restore from Google Drive');

  const files = await listBackups(interactive);
  if (files.length === 0) throw new Error('No backups found in Google Drive');

  const latest = files[0];
  const res = await driveFetch(`${DRIVE_API}/${latest.id}?alt=media`, interactive);
  const text = await res.text();
  const supplied = opts.passphrase || '';
  let passphrase = supplied || config.passphrase || '';
  if (isEncryptedBackup(text)) {
    if (!passphrase) throw new Error('This backup is encrypted — enter the backup passphrase');
    let result;
    try {
      result = await restoreBackupText(text, passphrase);
    } catch (err: any) {
      if (supplied) throw err;
      // Stored passphrase may be outdated — let the caller prompt for the right one.
      const e: any = new Error(err?.message || 'Incorrect backup passphrase');
      e.code = 'WRONG_PASSPHRASE';
      throw e;
    }
    return { file: latest.name, ...result };
  }
  const result = await restoreBackupText(text);
  return { file: latest.name, ...result };
}

/** Forget the Drive connection locally (client ID + passphrase are kept). */
export function disconnectGoogleDrive(): void {
  token = null;
  needsAuth = false;
  config.connectedEmail = null;
  config.folderId = null;
  config.lastError = null;
  saveConfig();
  emit();
}

export function setAutoBackup(enabled: boolean): void {
  config.autoBackup = enabled;
  saveConfig();
  emit();
}

// ----------------------------------------------------------------------------
// Automatic backups
// ----------------------------------------------------------------------------

function canAutoBackup(): boolean {
  return !!(
    config.autoBackup &&
    config.clientId &&
    config.passphrase &&
    config.passphrase.length >= MIN_BACKUP_PASSPHRASE_LENGTH
  );
}

function scheduleAutoBackup(delay: number): void {
  if (!canAutoBackup() || typeof window === 'undefined') return;
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    void runAutoBackup();
  }, delay);
}

async function runAutoBackup(): Promise<void> {
  if (!canAutoBackup()) return;
  if (syncing) {
    pendingBackup = true;
    return;
  }
  if (!isOnline()) {
    pendingBackup = true;
    emit();
    return;
  }
  try {
    await backupToDriveNow({ interactive: false });
  } catch (err) {
    if (err instanceof NeedsAuthError) needsAuth = true;
    emit();
  }
}

/**
 * Start listening for local data changes + online events so configured
 * devices back up automatically. Safe to call once at app startup.
 */
export function initCloudBackupAutoSync(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  window.addEventListener('beehive:local-change', () => {
    scheduleAutoBackup(AUTO_DEBOUNCE_MS);
  });

  window.addEventListener('online', () => {
    emit();
    if (pendingBackup || canAutoBackup()) scheduleAutoBackup(1500);
  });

  window.addEventListener('offline', () => emit());

  // Catch up on startup if the last backup is stale (or never happened).
  if (canAutoBackup()) {
    const last = config.lastBackupAt ? new Date(config.lastBackupAt).getTime() : 0;
    if (Date.now() - last > STALE_AFTER_MS) {
      scheduleAutoBackup(STARTUP_CATCHUP_MS);
    }
  }
}
