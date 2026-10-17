import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import crypto from 'node:crypto';
import {
  encryptSecret,
  decryptSecret,
  decryptSecretWithMigration,
  getEncryptionKey,
} from '../src/services/crypto.js';

describe('Credential Encryption Security (AES-256-GCM)', () => {
  const originalSecret = process.env.ENCRYPTION_SECRET;
  const testSecret = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

  beforeEach(() => {
    process.env.ENCRYPTION_SECRET = testSecret;
  });

  afterEach(() => {
    process.env.ENCRYPTION_SECRET = originalSecret;
  });

  it('successfully encrypts and decrypts a sensitive provider key', () => {
    const rawApiKey = 'gsk_mock_live_secret_key_123456789';
    const encrypted = encryptSecret(rawApiKey);

    expect(encrypted).not.toContain(rawApiKey);
    expect(encrypted.split(':')).toHaveLength(3);

    const decrypted = decryptSecret(encrypted);
    expect(decrypted).toBe(rawApiKey);
  });

  it('fails closed when ENCRYPTION_SECRET is missing from the environment', () => {
    delete process.env.ENCRYPTION_SECRET;
    expect(() => getEncryptionKey()).toThrow(/ENCRYPTION_SECRET is not configured/);
    expect(() => encryptSecret('my-key')).toThrow(/ENCRYPTION_SECRET is not configured/);
    expect(() => decryptSecret('iv:tag:data')).toThrow(/ENCRYPTION_SECRET is not configured/);
  });

  it('fails closed when ENCRYPTION_SECRET is too short (< 32 characters)', () => {
    process.env.ENCRYPTION_SECRET = 'short-secret-123';
    expect(() => getEncryptionKey()).toThrow(/ENCRYPTION_SECRET is too short/);
    expect(() => encryptSecret('my-key')).toThrow(/ENCRYPTION_SECRET is too short/);
  });

  it('rejects tampered ciphertext with auth tag mismatch', () => {
    const rawApiKey = 'nvapi-sensitive-token-999';
    const encrypted = encryptSecret(rawApiKey);
    const [iv, tag, ciphertext] = encrypted.split(':');

    // Tamper with the encrypted payload
    const tamperedCiphertext =
      ciphertext.slice(0, -2) + (ciphertext.slice(-2) === 'aa' ? 'bb' : 'aa');
    const tamperedString = `${iv}:${tag}:${tamperedCiphertext}`;

    const res = decryptSecretWithMigration(tamperedString);
    expect(res.decrypted).toBeNull();
  });

  it('rejects tampered authentication tag', () => {
    const rawApiKey = 'nvapi-sensitive-token-999';
    const encrypted = encryptSecret(rawApiKey);
    const [iv, tag, ciphertext] = encrypted.split(':');

    const tamperedTag = '00' + tag.slice(2);
    const tamperedString = `${iv}:${tamperedTag}:${ciphertext}`;

    const res = decryptSecretWithMigration(tamperedString);
    expect(res.decrypted).toBeNull();
  });

  it('gracefully handles legacy credentials encrypted with the fallback salt', () => {
    // Produce a ciphertext using the legacy fallback key
    const legacyKey = crypto.scryptSync(
      'ats-agent-fallback-encryption-salt-2026',
      'ats-provider-credentials-salt-v1',
      32
    );
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', legacyKey, iv);
    let encrypted = cipher.update('legacy-secret-api-key', 'utf8', 'hex');
    encrypted += cipher.final('hex');
    const tag = cipher.getAuthTag().toString('hex');
    const legacyCiphertext = `${iv.toString('hex')}:${tag}:${encrypted}`;

    // Under the new authoritative secret, it should detect legacy encryption
    const result = decryptSecretWithMigration(legacyCiphertext);
    expect(result.decrypted).toBe('legacy-secret-api-key');
    expect(result.needsReencryption).toBe(true);
  });
});
