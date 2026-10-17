/**
 * Structured logging with mandatory secret redaction.
 *
 * Every log line passes through `redact()` before it is written. That function
 * removes anything that looks like a credential, so a provider key can never
 * reach a log file even if it is accidentally interpolated into a message.
 */

import { ai, server } from './env.js';

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 } as const;
type Level = keyof typeof LEVELS;

const KNOWN_SECRET_PREFIXES = [
  'gsk_',
  'nvapi-',
  'sk-or-v1-',
  'jina_',
  'sk-proj-',
  'sk-ant-',
  'xai-',
  'AIza',
];

/** Header names whose values must never be logged. */
const SENSITIVE_HEADERS = new Set([
  'authorization',
  'x-api-key',
  'api-key',
  'cookie',
  'set-cookie',
  'proxy-authorization',
]);

const REDACTED = '[REDACTED]';

export function redact(input: unknown, depth = 0): unknown {
  if (depth > 6) return '[deep]';
  if (input === null || input === undefined) return input;

  if (typeof input === 'string') {
    let out = input;
    // 1. Anything with a known credential prefix: keep only the prefix.
    for (const prefix of KNOWN_SECRET_PREFIXES) {
      out = out.replace(
        new RegExp(`${escapeRegExp(prefix)}[A-Za-z0-9_\\-.]{8,}`, 'g'),
        `${prefix}${REDACTED}`,
      );
    }
    // 2. Bearer tokens.
    out = out.replace(/Bearer\s+[A-Za-z0-9._\-]{8,}/gi, `Bearer ${REDACTED}`);
    // 3. Long opaque hex/base64 runs that appear after key-ish words.
    out = out.replace(
      /\b(api[_-]?key|token|secret|password|passwd|pwd)\b\s*[:=]\s*["']?[^\s"',}]{8,}/gi,
      `$1=${REDACTED}`,
    );
    // 4. Render openapi key (nvapi keys are UUID-ish with dashes).
    out = out.replace(/\bnvapi-[A-Za-z0-9_\-]{10,}/g, `nvapi-${REDACTED}`);
    // 5. Bare UUIDs are not secrets generally, but provider keys can look like
    //    them; only redact when the line mentions a key.
    if (/\b(api[_-]?key|token|secret)\b/i.test(out)) {
      out = out.replace(
        /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
        REDACTED,
      );
      out = out.replace(/\b[A-Za-z0-9]{32,}\b/g, REDACTED);
    }
    return out;
  }

  if (Array.isArray(input)) return input.map((v) => redact(v, depth + 1));

  if (typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
      if (SENSITIVE_HEADERS.has(key.toLowerCase())) {
        out[key] = REDACTED;
        continue;
      }
      if (/(api[_-]?key|secret|token|password|authorization)/i.test(key)) {
        out[key] = REDACTED;
        continue;
      }
      out[key] = redact(value, depth + 1);
    }
    return out;
  }

  return input;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function write(level: Level, message: string, context?: Record<string, unknown>): void {
  if (LEVELS[level] < LEVELS[server.logLevel]) return;
  const line = {
    ts: new Date().toISOString(),
    level,
    msg: redact(message),
    ...(context ? { ctx: redact(context) as Record<string, unknown> } : {}),
  };
  const text = JSON.stringify(line);
  if (level === 'error') process.stderr.write(`${text}\n`);
  else process.stdout.write(`${text}\n`);
}

export const log = {
  debug: (message: string, context?: Record<string, unknown>) => write('debug', message, context),
  info: (message: string, context?: Record<string, unknown>) => write('info', message, context),
  warn: (message: string, context?: Record<string, unknown>) => write('warn', message, context),
  error: (message: string, context?: Record<string, unknown>) => write('error', message, context),
};

/** Redact a value before returning it in an HTTP response. */
export function safeForClient<T>(value: T): T {
  return redact(value) as T;
}

/** Mask everything but the shape of a secret, for status panels. */
export function maskSecret(value: string): string {
  if (!value) return 'missing';
  return `configured (${value.length} chars)`;
}

export { ai as aiConfig };
