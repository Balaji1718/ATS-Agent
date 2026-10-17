/**
 * Supabase service client and storage helpers.
 *
 * SECURITY CONTRACT:
 * - Secret key is server-side only; never leaked or returned.
 * - Storage operations enforce user-UUID-prefixed storage keys: `${userId}/...`
 * - RLS is respected by creating user-scoped clients using authenticated JWTs.
 */

import { createClient, SupabaseClient, User } from '@supabase/supabase-js';
import { supabaseConfig } from '../env.js';
import { AppError } from '../errors.js';
import { log } from '../logger.js';

let adminClientInstance: SupabaseClient | null = null;

export function getAdminClient(): SupabaseClient {
  if (!supabaseConfig.url || !supabaseConfig.secretKey) {
    throw new AppError(
      'supabase_not_configured',
      'Supabase server credentials are not configured.'
    );
  }

  if (!adminClientInstance) {
    adminClientInstance = createClient(supabaseConfig.url, supabaseConfig.secretKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }

  return adminClientInstance;
}

export function getUserClient(accessToken: string): SupabaseClient {
  if (!supabaseConfig.url) {
    throw new AppError(
      'supabase_not_configured',
      'Supabase URL is not configured.'
    );
  }

  const key = supabaseConfig.publishableKey || supabaseConfig.secretKey;
  return createClient(supabaseConfig.url, key, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  });
}

export async function verifyAuthToken(token: string): Promise<User> {
  if (!token) {
    throw new AppError('unauthorized', 'Missing authentication token.');
  }

  try {
    const admin = getAdminClient();
    const { data, error } = await admin.auth.getUser(token);

    if (error || !data.user) {
      throw new AppError('unauthorized', error?.message || 'Invalid or expired session token.');
    }

    return data.user;
  } catch (err: any) {
    if (err instanceof AppError) throw err;
    throw new AppError('unauthorized', err.message || 'Authentication verification failed.');
  }
}

export interface UploadFileOptions {
  userId: string;
  folder: 'resumes' | 'analyses' | 'tailored';
  filename: string;
  buffer: Buffer;
  contentType: string;
}

export interface UploadFileResult {
  storageKey: string;
  bucket: string;
  filename: string;
  sizeBytes: number;
  mimeType: string;
}

export async function uploadUserFile(options: UploadFileOptions): Promise<UploadFileResult> {
  const { userId, folder, filename, buffer, contentType } = options;
  if (!userId) {
    throw new AppError('unauthorized', 'User ID is required for storage operations.');
  }

  // Sanitize filename to prevent directory traversal or malformed keys
  const safeFilename = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
  const uniquePrefix = `${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  // Strict path convention: ${userId}/${folder}/${uniquePrefix}_${safeFilename}
  const storageKey = `${userId}/${folder}/${uniquePrefix}_${safeFilename}`;

  const admin = getAdminClient();
  const bucket = supabaseConfig.bucketName;

  const { error } = await admin.storage
    .from(bucket)
    .upload(storageKey, buffer, {
      contentType,
      upsert: true,
    });

  if (error) {
    log.error('Failed to upload file to Supabase storage', {
      storageKey,
      error: error.message,
    });
    throw new AppError('storage_error', `File upload failed: ${error.message}`);
  }

  return {
    storageKey,
    bucket,
    filename: safeFilename,
    sizeBytes: buffer.length,
    mimeType: contentType,
  };
}

export async function createSignedDownloadUrl(
  userId: string,
  storageKey: string,
  expiresInSeconds = 300
): Promise<string> {
  // Validate that storage key begins with the user's ID
  if (!storageKey.startsWith(`${userId}/`)) {
    throw new AppError('forbidden', 'Access denied to this storage object.');
  }

  const admin = getAdminClient();
  const { data, error } = await admin.storage
    .from(supabaseConfig.bucketName)
    .createSignedUrl(storageKey, expiresInSeconds);

  if (error || !data?.signedUrl) {
    throw new AppError('storage_error', error?.message || 'Could not generate download link.');
  }

  return data.signedUrl;
}

export async function downloadUserFile(
  userId: string,
  storageKey: string
): Promise<{ buffer: Buffer; contentType: string }> {
  if (!storageKey.startsWith(`${userId}/`)) {
    throw new AppError('forbidden', 'Access denied to this storage object.');
  }

  const admin = getAdminClient();
  const { data, error } = await admin.storage
    .from(supabaseConfig.bucketName)
    .download(storageKey);

  if (error || !data) {
    throw new AppError('storage_error', error?.message || 'Could not download file.');
  }

  const arrayBuffer = await data.arrayBuffer();
  return {
    buffer: Buffer.from(arrayBuffer),
    contentType: data.type || 'application/octet-stream',
  };
}

export async function deleteUserFile(userId: string, storageKey: string): Promise<boolean> {
  if (!storageKey.startsWith(`${userId}/`)) {
    throw new AppError('forbidden', 'Access denied to this storage object.');
  }

  const admin = getAdminClient();
  const { error } = await admin.storage
    .from(supabaseConfig.bucketName)
    .remove([storageKey]);

  if (error) {
    log.warn('Could not delete storage file', { storageKey, error: error.message });
    return false;
  }
  return true;
}
