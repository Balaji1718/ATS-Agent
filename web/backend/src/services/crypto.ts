import crypto from 'node:crypto';
import { log } from '../logger.js';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const MIN_SECRET_LENGTH = 32;

/**
 * Returns the authoritative 32-byte encryption key derived from ENCRYPTION_SECRET.
 * Fails closed immediately if the secret is missing or insufficiently strong.
 * Never substitutes the Supabase service key or any hardcoded default.
 */
export function getEncryptionKey(): Buffer {
  const secret = process.env.ENCRYPTION_SECRET?.trim();
  if (!secret) {
    throw new Error(
      'SECURITY ERROR: ENCRYPTION_SECRET is not configured in the server environment. ' +
        'A dedicated secret of at least 32 characters is required for credential operations.'
    );
  }
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error(
      `SECURITY ERROR: ENCRYPTION_SECRET is too short (${secret.length} chars). ` +
        `It must be at least ${MIN_SECRET_LENGTH} characters or a 64-hex-character string.`
    );
  }

  // If provided as a 64-character hex string (32 raw bytes), use directly
  if (secret.length === 64 && /^[0-9a-fA-F]+$/.test(secret)) {
    return Buffer.from(secret, 'hex');
  }

  // Otherwise derive a stable 32-byte key using scrypt with a dedicated domain salt
  return crypto.scryptSync(secret, 'ats-agent-credential-salt-v2', 32);
}

/**
 * Legacy key derivation helper for backwards-compatibility migration.
 * Used ONLY when decrypting credentials previously encrypted under the legacy fallback salt.
 */
function getLegacyFallbackKey(): Buffer {
  return crypto.scryptSync(
    'ats-agent-fallback-encryption-salt-2026',
    'ats-provider-credentials-salt-v1',
    32
  );
}

/**
 * Encrypt a sensitive credential using AES-256-GCM authenticated encryption.
 * Returns formatted string: `${ivHex}:${authTagHex}:${encryptedHex}`
 */
export function encryptSecret(plainText: string): string {
  if (typeof plainText !== 'string' || plainText.length === 0) {
    throw new Error('Cannot encrypt an empty or invalid secret.');
  }

  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, getEncryptionKey(), iv);
  let encrypted = cipher.update(plainText, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const authTag = cipher.getAuthTag().toString('hex');
  return `${iv.toString('hex')}:${authTag}:${encrypted}`;
}

/**
 * Decrypt an AES-256-GCM encrypted secret.
 * Returns the decrypted string, or null if invalid or tampered.
 */
export function decryptSecret(cipherText: string): string | null {
  const res = decryptSecretWithMigration(cipherText);
  return res.decrypted;
}

export interface DecryptionResult {
  decrypted: string | null;
  needsReencryption: boolean;
  error?: string;
}

/**
 * Decrypt an AES-256-GCM secret with migration detection.
 * If the secret was encrypted with the legacy fallback salt, it warns the server
 * so the record can be re-encrypted under the authoritative ENCRYPTION_SECRET.
 */
export function decryptSecretWithMigration(cipherText: string): DecryptionResult {
  if (!cipherText || typeof cipherText !== 'string') {
    return { decrypted: null, needsReencryption: false, error: 'Empty ciphertext' };
  }

  const parts = cipherText.split(':');
  if (parts.length !== 3) {
    return { decrypted: null, needsReencryption: false, error: 'Invalid ciphertext format' };
  }

  const [ivHex, authTagHex, encryptedHex] = parts;
  if (!ivHex || !authTagHex || !encryptedHex) {
    return { decrypted: null, needsReencryption: false, error: 'Malformed ciphertext segments' };
  }

  // 1. Try authoritative key
  try {
    const key = getEncryptionKey();
    const decipher = crypto.createDecipheriv(ALGORITHM, key, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(authTagHex, 'hex'));
    let decrypted = decipher.update(encryptedHex, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return { decrypted, needsReencryption: false };
  } catch (authoritativeErr: any) {
    // If ENCRYPTION_SECRET was missing or bad, rethrow so callers fail closed
    if (authoritativeErr.message?.startsWith('SECURITY ERROR:')) {
      throw authoritativeErr;
    }

    // 2. Authoritative decryption failed (tag mismatch or key change)
    // Attempt legacy fallback key for graceful migration if previous data existed
    try {
      const legacyKey = getLegacyFallbackKey();
      const legacyDecipher = crypto.createDecipheriv(
        ALGORITHM,
        legacyKey,
        Buffer.from(ivHex, 'hex')
      );
      legacyDecipher.setAuthTag(Buffer.from(authTagHex, 'hex'));
      let legacyDecrypted = legacyDecipher.update(encryptedHex, 'hex', 'utf8');
      legacyDecrypted += legacyDecipher.final('utf8');

      log.warn(
        'SECURITY WARNING: Credential was decrypted using legacy fallback key. ' +
          'It should be re-saved to re-encrypt under the authoritative ENCRYPTION_SECRET.'
      );
      return { decrypted: legacyDecrypted, needsReencryption: true };
    } catch {
      // Neither authoritative nor legacy key succeeded - data tampered or corrupted
      return { decrypted: null, needsReencryption: false, error: 'Authentication tag mismatch' };
    }
  }
}

