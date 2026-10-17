/**
 * Environment loading and provider configuration.
 *
 * SECURITY CONTRACT
 * -----------------
 * This module is the ONLY place secret values are read. Nothing here is ever
 * returned to a client, written to a log, or embedded in an error message.
 * `describeKey()` returns a masked, non-reversible summary for status displays.
 */

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import dotenv from 'dotenv';

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** web/backend/src -> web/backend -> web -> project root */
export const PROJECT_ROOT = path.resolve(HERE, '..', '..', '..');
export const BACKEND_ROOT = path.resolve(HERE, '..');

const ENV_PATH = path.join(BACKEND_ROOT, '.env');
if (existsSync(ENV_PATH)) {
  dotenv.config({ path: ENV_PATH, override: false });
}

function str(name: string, fallback = ''): string {
  const value = process.env[name];
  return value === undefined || value === null ? fallback : String(value).trim();
}

function num(name: string, fallback: number): number {
  const parsed = Number.parseInt(str(name), 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function bool(name: string, fallback: boolean): boolean {
  const value = str(name).toLowerCase();
  if (value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value);
}

// ---------------------------------------------------------------------------
// Server
// ---------------------------------------------------------------------------
export const server = {
  port: num('PORT', 8787),
  /**
   * Bind to 0.0.0.0 by default in cloud/container environments, or override via HOST.
   */
  host: str('HOST', '0.0.0.0'),
  frontendOrigins: str('FRONTEND_ORIGIN', 'http://127.0.0.1:5173,http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  logLevel: str('LOG_LEVEL', 'info') as 'debug' | 'info' | 'warn' | 'error',
  /** Serve built frontend assets from disk when they exist. */
  serveFrontend: bool('SERVE_FRONTEND', true),
};

// ---------------------------------------------------------------------------
// Supabase
// ---------------------------------------------------------------------------
export const supabaseConfig = {
  url: str('SUPABASE_URL') || str('VITE_SUPABASE_URL'),
  secretKey: str('SUPABASE_SECRET_KEY'),
  publishableKey: str('SUPABASE_PUBLISHABLE_KEY') || str('VITE_SUPABASE_PUBLISHABLE_KEY'),
  bucketName: str('SUPABASE_BUCKET_NAME', 'ats-user-files'),
  isConfigured: Boolean(
    (str('SUPABASE_URL') || str('VITE_SUPABASE_URL')) &&
      (str('SUPABASE_SECRET_KEY') || str('SUPABASE_PUBLISHABLE_KEY') || str('VITE_SUPABASE_PUBLISHABLE_KEY'))
  ),
};


// ---------------------------------------------------------------------------
// Python engine
// ---------------------------------------------------------------------------
export const engine = {
  pythonPath: str(
    'PYTHON_PATH',
    process.platform === 'win32'
      ? path.join(PROJECT_ROOT, '.venv', 'Scripts', 'python.exe')
      : existsSync(path.join(PROJECT_ROOT, '.venv', 'bin', 'python'))
        ? path.join(PROJECT_ROOT, '.venv', 'bin', 'python')
        : 'python3'
  ),
  bridgeScript: str('BRIDGE_SCRIPT', path.join(PROJECT_ROOT, 'scripts', 'ats_bridge.py')),
  /** Hard ceiling for one engine call. Compiling LaTeX is the slow path. */
  analysisTimeoutMs: num('ENGINE_ANALYSIS_TIMEOUT_MS', 120_000),
  tailorTimeoutMs: num('ENGINE_TAILOR_TIMEOUT_MS', 600_000),
  /** Captured stdout/stderr are truncated to this many bytes before logging. */
  maxOutputBytes: num('ENGINE_MAX_OUTPUT_BYTES', 8 * 1024 * 1024),
};

// ---------------------------------------------------------------------------
// URL extraction
// ---------------------------------------------------------------------------
export const extraction = {
  enabled: bool('URL_IMPORT_ENABLED', true),
  timeoutMs: num('URL_FETCH_TIMEOUT_MS', 20_000),
  maxBytes: num('URL_FETCH_MAX_BYTES', 3 * 1024 * 1024),
  maxRedirects: num('URL_FETCH_MAX_REDIRECTS', 5),
  userAgent: str('URL_FETCH_USER_AGENT', 'ATSLocalAgent/1.0 (+local use)'),
  jina: {
    enabled: bool('JINA_ENABLED', true),
    apiKey: str('JINA_API_KEY'),
    endpoint: str('JINA_ENDPOINT', 'https://r.jina.ai/'),
    timeoutMs: num('JINA_TIMEOUT_MS', 30_000),
  },
};

// ---------------------------------------------------------------------------
// AI providers
// ---------------------------------------------------------------------------
export type ProviderId = 'groq' | 'nvidia' | 'openrouter' | 'cohere' | 'sambanova';

export interface ProviderDefinition {
  id: ProviderId;
  label: string;
  kind: 'openai-compatible' | 'cohere';
  endpoint: string;
  envKeyName: string;
  envModelName: string;
  docsUrl: string;
  /** Default model, verified against the provider's current documentation. */
  defaultModel: string;
  /** Suggested alternates shown in the UI. */
  models: string[];
  /** Sending these is required by some providers. */
  extraHeaders?: Record<string, string>;
  /** Cohere authenticates with a bare token, not a Bearer prefix. */
  authScheme: 'bearer' | 'raw';
}

export const PROVIDERS: Record<ProviderId, ProviderDefinition> = {
  groq: {
    id: 'groq',
    label: 'Groq',
    kind: 'openai-compatible',
    endpoint: 'https://api.groq.com/openai/v1/chat/completions',
    envKeyName: 'GROQ_API_KEY',
    envModelName: 'GROQ_MODEL',
    docsUrl: 'https://console.groq.com/docs/api-reference',
    defaultModel: 'openai/gpt-oss-20b',
    models: ['openai/gpt-oss-20b', 'qwen/qwen3.8-27b', 'openai/gpt-oss-120b'],
    authScheme: 'bearer',
  },
  nvidia: {
    id: 'nvidia',
    label: 'NVIDIA NIM',
    kind: 'openai-compatible',
    endpoint: 'https://integrate.api.nvidia.com/v1/chat/completions',
    envKeyName: 'NVIDIA_API_KEY',
    envModelName: 'NVIDIA_MODEL',
    docsUrl: 'https://docs.api.nvidia.com/nim/reference/llm-apis',
    defaultModel: 'deepseek-ai/deepseek-v4.1-flash',
    models: ['deepseek-ai/deepseek-v4.1-flash', 'google/gemma-3-12b-it', 'google/gemma-3-4b-it'],
    authScheme: 'bearer',
  },
  openrouter: {
    id: 'openrouter',
    label: 'OpenRouter',
    kind: 'openai-compatible',
    endpoint: 'https://openrouter.ai/api/v1/chat/completions',
    envKeyName: 'OPENROUTER_API_KEY',
    envModelName: 'OPENROUTER_MODEL',
    docsUrl: 'https://openrouter.ai/docs/api-reference/overview',
    defaultModel: 'meta-llama/llama-3.1-8b-instruct',
    models: ['meta-llama/llama-3.1-8b-instruct', 'meta-llama/llama-3.3-70b-instruct', 'google/gemma-2-9b-it'],
    // OpenRouter attributes traffic when these are supplied.
    extraHeaders: {
      'HTTP-Referer': 'http://127.0.0.1',
      'X-Title': 'Local ATS Resume Agent',
    },
    authScheme: 'bearer',
  },
  cohere: {
    id: 'cohere',
    label: 'Cohere',
    kind: 'cohere',
    endpoint: 'https://api.cohere.com/v2/chat',
    envKeyName: 'COHERE_API_KEY',
    envModelName: 'COHERE_MODEL',
    docsUrl: 'https://docs.cohere.com/reference/chat',
    defaultModel: 'command-r7b-12-2024',
    models: ['command-r7b-12-2024', 'command-r-08-2024', 'command-a-03-2025'],
    authScheme: 'raw',
  },
  sambanova: {
    id: 'sambanova',
    label: 'SambaNova',
    kind: 'openai-compatible',
    endpoint: 'https://api.sambanova.ai/v1/chat/completions',
    envKeyName: 'SAMBANOVA_API_KEY',
    envModelName: 'SAMBANOVA_MODEL',
    docsUrl: 'https://docs.sambanova.ai/cloud/docs/get-started/supported-models',
    defaultModel: 'Meta-Llama-3.3-70B-Instruct',
    models: ['Meta-Llama-3.3-70B-Instruct', 'DeepSeek-V3.1', 'gpt-oss-120b'],
    authScheme: 'bearer',
  },
};

export const PROVIDER_IDS = Object.keys(PROVIDERS) as ProviderId[];

function parseOrder(raw: string): ProviderId[] {
  const out: ProviderId[] = [];
  for (const token of raw.split(',').map((s) => s.trim().toLowerCase())) {
    if (!token) continue;
    if ((PROVIDER_IDS as string[]).includes(token) && !out.includes(token as ProviderId)) {
      out.push(token as ProviderId);
    }
  }
  return out;
}

const configuredFallback = parseOrder(str('AI_PROVIDER_FALLBACK'));

export const ai = {
  /** AI review is opt-in even when keys exist; the UI must ask for it. */
  enabledByDefault: bool('AI_ENABLED_BY_DEFAULT', false),
  primary: (parseOrder(str('AI_PROVIDER_PRIMARY'))[0] ?? configuredFallback[0] ?? 'groq') as ProviderId,
  fallbackOrder: configuredFallback.length
    ? configuredFallback
    : PROVIDER_IDS.filter((id) => id !== (parseOrder(str('AI_PROVIDER_PRIMARY'))[0] ?? 'groq')),
  requestTimeoutMs: num('AI_REQUEST_TIMEOUT_MS', 45_000),
  maxRetries: num('AI_MAX_RETRIES', 1),
  maxOutputTokens: num('AI_MAX_OUTPUT_TOKENS', 1200),
  temperature: Number.parseFloat(str('AI_TEMPERATURE', '0.2')),
};

/** Read a secret. Never log or return the result of this outside this module. */
export function providerKey(id: ProviderId): string {
  return str(PROVIDERS[id].envKeyName);
}

export function providerModel(id: ProviderId): string {
  return str(PROVIDERS[id].envModelName) || PROVIDERS[id].defaultModel;
}

/**
 * A masked, non-reversible summary of a secret for status panels.
 * Shows only the length and whether it is present — never any characters.
 */
export function describeKey(value: string): string {
  if (!value) return 'not set';
  return `set (${value.length} chars)`;
}

export function resolvedFallbackChain(preferred?: ProviderId): ProviderId[] {
  const first = preferred ?? ai.primary;
  const rest = ai.fallbackOrder.filter((id) => id !== first);
  const seen = new Set<ProviderId>([first]);
  const chain: ProviderId[] = [first];
  for (const id of rest) {
    if (!seen.has(id)) {
      seen.add(id);
      chain.push(id);
    }
  }
  for (const id of PROVIDER_IDS) {
    if (!seen.has(id)) {
      seen.add(id);
      chain.push(id);
    }
  }
  return chain;
}

export function readEnvFileSafely(): Record<string, string> {
  // Used only for diagnostics: returns key NAMES, never values.
  if (!existsSync(ENV_PATH)) return {};
  const out: Record<string, string> = {};
  for (const line of readFileSync(ENV_PATH, 'utf8').split(/\r?\n/)) {
    const match = /^\s*([A-Z0-9_]+)\s*=/.exec(line);
    if (match) out[match[1]] = 'present';
  }
  return out;
}

export const paths = {
  projectRoot: PROJECT_ROOT,
  backendRoot: BACKEND_ROOT,
  envFile: ENV_PATH,
  outputRoot: path.join(PROJECT_ROOT, 'output'),
  webOutputRoot: path.join(PROJECT_ROOT, 'output', 'web'),
  uploadsRoot: path.join(PROJECT_ROOT, 'uploads'),
  historyFile: path.join(PROJECT_ROOT, 'output', 'web', 'history.json'),
  frontendDist: path.join(PROJECT_ROOT, 'web', 'frontend', 'dist'),
};
