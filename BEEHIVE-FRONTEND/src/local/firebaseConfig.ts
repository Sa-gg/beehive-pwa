// ============================================================================
// Pure helpers for Firebase configuration + Firestore security rules.
// ============================================================================

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId?: string;
  [key: string]: unknown;
}

/**
 * Accepts whatever the user pastes from the Firebase console:
 *   const firebaseConfig = { apiKey: "...", authDomain: "...", ... };
 * or plain JSON. Unquoted keys and trailing commas are tolerated.
 */
export function parseFirebaseConfig(input: string): FirebaseWebConfig {
  const raw = (input || '').trim();
  if (!raw) throw new Error('Paste your Firebase web config (firebaseConfig object) first');
  // If the whole console snippet was pasted (imports + `const firebaseConfig = {...}` +
  // initializeApp), anchor on the config assignment so the import braces are ignored.
  const decl = /firebaseConfig\s*=\s*/.exec(raw);
  const from = decl ? decl.index + decl[0].length : 0;
  const start = raw.indexOf('{', from);
  if (start === -1) throw new Error('Could not find a { ... } object in the Firebase config');
  // Find the matching closing brace (ignoring braces inside quoted strings).
  let end = -1;
  let depth = 0;
  let quote = '';
  for (let i = start; i < raw.length; i++) {
    const ch = raw[i];
    if (quote) {
      if (ch === '\\') { i++; continue; }
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (depth === 0) { end = i; break; } }
  }
  if (end === -1) throw new Error('Could not find a { ... } object in the Firebase config');
  let body = raw.slice(start, end + 1);
  // Remove JS comments (// ...) and /* ... */ just in case
  body = body.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:"'])\/\/[^\n\r]*/g, '$1');
  // Quote unquoted keys (apiKey: -> "apiKey":)
  body = body.replace(/([{,]\s*)([A-Za-z_][A-Za-z0-9_]*)\s*:/g, '$1"$2":');
  // Remove trailing commas before } or ]
  body = body.replace(/,\s*([}\]])/g, '$1');

  let parsed: any;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw new Error('Firebase config is not valid — copy the full firebaseConfig object from Firebase console');
  }
  if (!parsed || typeof parsed !== 'object') throw new Error('Firebase config must be an object');
  const config: FirebaseWebConfig = { ...parsed };
  for (const key of ['apiKey', 'authDomain', 'projectId'] as const) {
    if (typeof config[key] !== 'string' || !String(config[key]).trim()) {
      throw new Error(`Firebase config is missing "${key}"`);
    }
  }
  config.apiKey = config.apiKey.trim();
  config.authDomain = config.authDomain.trim();
  config.projectId = config.projectId.trim();
  if (config.appId) config.appId = String(config.appId).trim();
  return config;
}

/** Firestore rules that only allow the given Firebase Auth UIDs to read/write. */
export function buildFirestoreRules(uid: string): string {
  const safeUid = String(uid || '').replace(/[^A-Za-z0-9_-]/g, '');
  if (!safeUid) {
    return `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} {
      allow read, write: if request.auth != null && request.auth.uid == 'PASTE_YOUR_SYNC_UID_HERE';
    }
  }
}`;
  }
  return `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} {
      allow read, write: if request.auth != null && request.auth.uid == '${safeUid}';
    }
  }
}`;
}

/** Map common Firebase error codes to human-friendly messages. */
export function friendlyFirebaseError(err: any): string {
  const code = String(err?.code || '');
  const message = String(err?.message || err || '');
  if (code.includes('auth/invalid-credential') || code.includes('auth/wrong-password') || code.includes('auth/user-not-found')) {
    return 'Incorrect sync account email or password';
  }
  if (code.includes('auth/invalid-email')) return 'The sync account email is not valid';
  if (code.includes('auth/too-many-requests')) return 'Too many attempts — try again in a few minutes';
  if (code.includes('auth/network-request-failed')) return 'Cannot reach Firebase — check your internet connection';
  if (code.includes('permission-denied') || code.includes('insufficient-permission')) {
    return 'Firestore rules rejected access — publish the security rules shown with your UID, then reconnect';
  }
  if (code.includes('unavailable')) return 'Firebase is unreachable right now — check your connection';
  if (code.includes('invalid-api-key') || message.includes('API key not valid')) {
    return 'Firebase config API key is not valid — re-copy the firebaseConfig from Firebase console';
  }
  return message || 'Firebase sync error';
}
