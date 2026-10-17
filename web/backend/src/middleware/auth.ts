import { Request, Response, NextFunction } from 'express';
import { verifyAuthToken } from '../services/supabase.js';
import { AppError } from '../errors.js';
import { supabaseConfig } from '../env.js';

function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader) return null;
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  return match ? match[1] : null;
}

/**
 * Middleware that requires a verified Supabase authentication token.
 * Populates req.user with the verified User record.
 */
export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    if (!supabaseConfig.isConfigured) {
      throw new AppError(
        'service_unavailable',
        'Authentication service is not configured.'
      );
    }

    const token = extractBearerToken(req);
    if (!token) {
      throw new AppError('unauthorized', 'Authentication required. Missing Bearer token.');
    }

    const user = await verifyAuthToken(token);
    req.user = user;
    req.token = token;
    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Middleware that checks for an optional Supabase auth token.
 * If present and valid, attaches req.user.
 * If missing, leaves req.user undefined and continues.
 */
export async function optionalAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const token = extractBearerToken(req);
    if (token && supabaseConfig.isConfigured) {
      try {
        const user = await verifyAuthToken(token);
        req.user = user;
        req.token = token;
      } catch {
        // Soft fail: unauthenticated request continues as anonymous
      }
    }
    next();
  } catch {
    next();
  }
}
