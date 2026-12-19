// ============================================================================
// Client-side encryption for backups (Web Crypto API, no dependencies).
//
// Backups are encrypted with AES-256-GCM using a key derived from a manager
// passphrase via PBKDF2-SHA256 (310,000 iterations, random salt). Nothing is
// sent anywhere unless it has been encrypted first. The encrypted envelope is
// plain ASCII JSON so it can be stored/uploaded anywhere safely.
// ============================================================================

export const ENCRYPTED_BACKUP_FORMAT = 'beehive-pos-encrypted-backup';
export const MIN_BACKUP_PASSPHRASE_LENGTH = 8;
const KDF_ITERATIONS = 310000;
const SALT_BYTES = 16;
const IV_BYTES = 12;

function getSubtle(): SubtleCrypto {
  const c = typeof crypto !== 'undefined' ? crypto : undefined;
  if (!c || !c.subtle) {
    throw new Error(
      'Encryption is not available in this context (Web Crypto requires HTTPS or localhost)'
    );
  }
  return c.subtle;
}

function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(new ArrayBuffer(length));
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    throw new Error('Secure random number generator is unavailable');
  }
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunkSize)) as any);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function deriveKey(
  passphrase: string,
  salt: Uint8Array<ArrayBuffer>,
  usages: KeyUsage[]
): Promise<CryptoKey> {
  const subtle = getSubtle();
  const material = await subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase.normalize('NFKC')),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: new Uint8Array(salt),
      iterations: KDF_ITERATIONS,
      hash: 'SHA-256',
    },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    usages
  );
}

/** Returns true if `text` looks like an encrypted BEEHIVE backup envelope. */
export function isEncryptedBackup(text: string): boolean {
  try {
    const parsed = JSON.parse(text);
    return !!parsed && typeof parsed === 'object' && parsed.format === ENCRYPTED_BACKUP_FORMAT;
  } catch {
    return false;
  }
}

/**
 * Encrypt a plaintext backup JSON string with the given passphrase.
 * Throws if the passphrase is too short or Web Crypto is unavailable.
 */
export async function encryptBackup(plaintext: string, passphrase: string): Promise<string> {
  if (!passphrase || passphrase.length < MIN_BACKUP_PASSPHRASE_LENGTH) {
    throw new Error(
      `Backup passphrase must be at least ${MIN_BACKUP_PASSPHRASE_LENGTH} characters`
    );
  }
  const subtle = getSubtle();
  const salt = randomBytes(SALT_BYTES);
  const iv = randomBytes(IV_BYTES);
  const key = await deriveKey(passphrase, salt, ['encrypt']);
  const ciphertext = await subtle.encrypt(
    { name: 'AES-GCM', iv: new Uint8Array(iv) },
    key,
    new TextEncoder().encode(plaintext)
  );
  return JSON.stringify({
    format: ENCRYPTED_BACKUP_FORMAT,
    version: 1,
    createdAt: new Date().toISOString(),
    kdf: {
      name: 'PBKDF2',
      hash: 'SHA-256',
      iterations: KDF_ITERATIONS,
      salt: bytesToBase64(salt),
    },
    cipher: {
      name: 'AES-GCM',
      iv: bytesToBase64(iv),
    },
    data: bytesToBase64(new Uint8Array(ciphertext)),
  });
}

/**
 * Decrypt an encrypted backup envelope. Throws a friendly error for a wrong
 * passphrase or a tampered/corrupted file (GCM authentication fails).
 */
export async function decryptBackup(envelopeText: string, passphrase: string): Promise<string> {
  let env: any;
  try {
    env = JSON.parse(envelopeText);
  } catch {
    throw new Error('Not a valid backup file');
  }
  if (
    !env ||
    typeof env !== 'object' ||
    env.format !== ENCRYPTED_BACKUP_FORMAT ||
    !env.kdf ||
    !env.cipher ||
    typeof env.data !== 'string' ||
    typeof env.kdf.salt !== 'string' ||
    typeof env.cipher.iv !== 'string'
  ) {
    throw new Error('Not an encrypted BEEHIVE backup file');
  }
  try {
    const subtle = getSubtle();
    const key = await deriveKey(passphrase, base64ToBytes(env.kdf.salt), ['decrypt']);
    const plainBuf = await subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(base64ToBytes(env.cipher.iv)) },
      key,
      new Uint8Array(base64ToBytes(env.data))
    );
    return new TextDecoder().decode(plainBuf);
  } catch (err: any) {
    if (err && typeof err.message === 'string' && err.message.includes('Web Crypto')) throw err;
    throw new Error('Incorrect passphrase or corrupted backup file');
  }
}
