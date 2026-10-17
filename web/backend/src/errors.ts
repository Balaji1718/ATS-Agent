/**
 * Typed application errors and the single centralized Express error handler.
 * Clients only ever see a code, a human-readable message, and the request id.
 */

import type { NextFunction, Request, Response } from 'express';

import { log } from './logger.js';

export type ErrorCode =
  | 'bad_request'
  | 'validation_failed'
  | 'not_found'
  | 'unauthorized'
  | 'forbidden'
  | 'payload_too_large'
  | 'file_too_large'
  | 'invalid_file_type'
  | 'rate_limited'
  | 'engine_unavailable'
  | 'engine_error'
  | 'engine_timeout'
  | 'extraction_failed'
  | 'extraction_blocked'
  | 'provider_error'
  | 'provider_not_configured'
  | 'all_providers_failed'
  | 'artifact_not_found'
  | 'database_error'
  | 'storage_error'
  | 'supabase_not_configured'
  | 'service_unavailable'
  | 'internal_error';

const STATUS: Record<ErrorCode, number> = {
  bad_request: 400,
  validation_failed: 422,
  not_found: 404,
  unauthorized: 401,
  forbidden: 403,
  payload_too_large: 413,
  file_too_large: 413,
  invalid_file_type: 400,
  rate_limited: 429,
  engine_unavailable: 503,
  engine_error: 500,
  engine_timeout: 504,
  extraction_failed: 502,
  extraction_blocked: 400,
  provider_error: 502,
  provider_not_configured: 400,
  all_providers_failed: 503,
  artifact_not_found: 404,
  database_error: 500,
  storage_error: 500,
  supabase_not_configured: 503,
  service_unavailable: 503,
  internal_error: 500,
};

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly details?: unknown;
  readonly hint?: string;

  constructor(code: ErrorCode, message: string, options: { details?: unknown; hint?: string } = {}) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.details = options.details;
    this.hint = options.hint;
  }

  get status(): number {
    return STATUS[this.code] ?? 500;
  }
}

export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({
    error: {
      code: 'not_found',
      message: `No route matches ${req.method} ${req.path}.`,
      requestId: req.requestId,
    },
  });
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const appError =
    err instanceof AppError
      ? err
      : new AppError('internal_error', 'An unexpected server error occurred.');

  const level = appError.status >= 500 ? 'error' : 'warn';
  log[level]('request failed', {
    requestId: req.requestId,
    method: req.method,
    path: req.path,
    code: appError.code,
    status: appError.status,
    message: appError.message,
    // Stack traces stay server-side.
    stack: appError.status >= 500 ? (err as Error)?.stack : undefined,
  });

  if (res.headersSent) return;

  res.status(appError.status).json({
    error: {
      code: appError.code,
      message: appError.message,
      ...(appError.hint ? { hint: appError.hint } : {}),
      ...(appError.details !== undefined ? { details: appError.details } : {}),
      requestId: req.requestId,
    },
  });
}
