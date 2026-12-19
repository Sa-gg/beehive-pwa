// ============================================================================
// Backup helpers (plaintext or passphrase-encrypted).
// ============================================================================

import { exportDatabase, importDatabase } from './db';
import { decryptBackup, encryptBackup, isEncryptedBackup } from './backupCrypto';

/** Build a passphrase-encrypted backup envelope from the current local data. */
export async function buildEncryptedBackup(passphrase: string): Promise<string> {
  const plaintext = exportDatabase();
  return encryptBackup(plaintext, passphrase);
}

/**
 * Restore from backup file text. Accepts both encrypted (.json.enc) and legacy
 * plaintext (.json) backups. Accounts + manager PIN are preserved by
 * `importDatabase` either way.
 */
export async function restoreBackupText(
  text: string,
  passphrase?: string
): Promise<{ restored: number; encrypted: boolean }> {
  if (isEncryptedBackup(text)) {
    if (!passphrase) {
      throw new Error('This backup is encrypted. Enter its passphrase to restore.');
    }
    const plaintext = await decryptBackup(text, passphrase);
    const restored = await importDatabase(plaintext);
    return { restored, encrypted: true };
  }
  const restored = await importDatabase(text);
  return { restored, encrypted: false };
}
