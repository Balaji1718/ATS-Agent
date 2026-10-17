import { Router } from 'express';
import { z } from 'zod';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import {
  type ProviderId,
  PROVIDER_IDS,
  PROVIDERS,
  providerKey,
  providerModel,
  describeKey,
  paths,
  supabaseConfig,
  extraction,
} from '../env.js';
import { AppError } from '../errors.js';
import { optionalAuth, requireAuth } from '../middleware/auth.js';
import { providerManager } from '../services/providers/manager.js';
import { encryptSecret, decryptSecret } from '../services/crypto.js';
import { getAdminClient } from '../services/supabase.js';
import { extractorService } from '../services/extractor.js';
import { log } from '../logger.js';

export const providersRouter = Router();

export interface UserProviderConfig {
  enabled: boolean;
  apiKeyEncrypted?: string;
  model?: string;
}

export interface UserProviderSettings {
  preferredProvider?: ProviderId;
  fallbackOrder?: ProviderId[];
  providers: Partial<Record<ProviderId, UserProviderConfig>>;
  webReader?: {
    enabled: boolean;
    provider: 'jina' | 'readability';
    apiKeyEncrypted?: string;
    endpoint?: string;
  };
}

function getUserSettingsPath(userId: string): string {
  const settingsDir = path.resolve(paths.outputRoot, 'settings');
  if (!existsSync(settingsDir)) mkdirSync(settingsDir, { recursive: true });
  return path.join(settingsDir, `${userId.replace(/[^a-zA-Z0-9_-]/g, '_')}_providers.json`);
}

export async function loadUserSettings(userId: string): Promise<UserProviderSettings | null> {
  if (supabaseConfig.isConfigured) {
    try {
      const admin = getAdminClient();
      const { data, error } = await admin
        .from('user_provider_settings')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle();

      if (error) {
        log.error('Failed to load user provider settings from Supabase DB', {
          userId,
          error: error.message,
        });
        throw new AppError('internal_error', `Failed to load provider settings: ${error.message}`);
      }

      if (data) {
        const json = (data.settings_json as any) || {};
        return {
          preferredProvider: data.preferred_provider as ProviderId,
          fallbackOrder: data.fallback_order as ProviderId[],
          providers: json.providers || {},
          webReader: json.webReader,
        };
      }
      return null;
    } catch (err: any) {
      if (err instanceof AppError) throw err;
      log.error('Supabase load user provider settings error', { userId, error: err.message });
      throw new AppError('internal_error', 'Database connection error loading provider settings.');
    }
  }

  // Local development mode only
  const localPath = getUserSettingsPath(userId);
  if (existsSync(localPath)) {
    try {
      return JSON.parse(readFileSync(localPath, 'utf8'));
    } catch {
      return null;
    }
  }

  return null;
}

export async function saveUserSettings(userId: string, settings: UserProviderSettings): Promise<void> {
  if (supabaseConfig.isConfigured) {
    const admin = getAdminClient();
    const { error } = await admin
      .from('user_provider_settings')
      .upsert({
        user_id: userId,
        preferred_provider: settings.preferredProvider || 'groq',
        fallback_order: settings.fallbackOrder || ['groq', 'nvidia', 'openrouter', 'cohere', 'sambanova'],
        settings_json: {
          providers: settings.providers || {},
          webReader: settings.webReader,
        },
        updated_at: new Date().toISOString(),
      });

    if (error) {
      log.error('Failed to save user provider settings to Supabase DB', {
        userId,
        error: error.message,
      });
      throw new AppError('internal_error', `Failed to save provider settings: ${error.message}`);
    }
    return;
  }

  // Local development mode only
  log.info('Running in local-only development mode without Supabase', { userId });
  const jsonStr = JSON.stringify(settings, null, 2);
  const localPath = getUserSettingsPath(userId);
  writeFileSync(localPath, jsonStr, 'utf8');
}

// ---------------------------------------------------------------------------
// GET /api/providers - List available providers with user settings applied
// ---------------------------------------------------------------------------
providersRouter.get('/', optionalAuth, async (req, res, next) => {
  try {
    const systemStatus = providerManager.getStatusList();
    let userSettings: UserProviderSettings | null = null;

    if (req.user) {
      userSettings = await loadUserSettings(req.user.id);
    }

    const providers = systemStatus.map((p) => {
      const userCfg = userSettings?.providers?.[p.id];
      const hasCustomKey = Boolean(userCfg?.apiKeyEncrypted);
      const isEnabled = userCfg ? userCfg.enabled : p.configured;

      return {
        ...p,
        enabled: isEnabled,
        userConfigured: hasCustomKey,
        keyMasked: hasCustomKey ? 'set (user custom key)' : p.keyMasked,
        configured: hasCustomKey || p.configured,
        model: userCfg?.model || p.model,
      };
    });

    res.json({
      providers,
      preferredProvider: userSettings?.preferredProvider || 'groq',
      fallbackOrder: userSettings?.fallbackOrder || PROVIDER_IDS,
      webReader: {
        enabled: userSettings?.webReader?.enabled ?? extraction.jina.enabled,
        provider: userSettings?.webReader?.provider || 'jina',
        endpoint: userSettings?.webReader?.endpoint || extraction.jina.endpoint,
        configured: Boolean(userSettings?.webReader?.apiKeyEncrypted || extraction.jina.apiKey),
        keyMasked: userSettings?.webReader?.apiKeyEncrypted
          ? 'set (user custom key)'
          : describeKey(extraction.jina.apiKey),
      },
    });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// PUT /api/providers/settings - Save user-specific provider settings & encrypted keys
// ---------------------------------------------------------------------------
const SaveSettingsSchema = z.object({
  preferredProvider: z.enum(PROVIDER_IDS as [ProviderId, ...ProviderId[]]).optional(),
  fallbackOrder: z.array(z.enum(PROVIDER_IDS as [ProviderId, ...ProviderId[]])).optional(),
  providers: z
    .record(
      z.object({
        enabled: z.boolean(),
        model: z.string().optional(),
        apiKey: z.string().optional(),
      })
    )
    .optional(),
  webReader: z
    .object({
      enabled: z.boolean(),
      provider: z.enum(['jina', 'readability']),
      apiKey: z.string().optional(),
      endpoint: z.string().url().optional(),
    })
    .optional(),
});

providersRouter.put('/settings', requireAuth, async (req, res, next) => {
  try {
    const parse = SaveSettingsSchema.safeParse(req.body);
    if (!parse.success) {
      throw new AppError(
        'validation_failed',
        parse.error.errors.map((e) => e.message).join(', ')
      );
    }

    const { preferredProvider, fallbackOrder, providers: inputProviders, webReader } = parse.data;
    const existing = (await loadUserSettings(req.user!.id)) || { providers: {} };

    const updatedProviders: Partial<Record<ProviderId, UserProviderConfig>> = {
      ...existing.providers,
    };

    if (inputProviders) {
      for (const [id, cfg] of Object.entries(inputProviders)) {
        const pId = id as ProviderId;
        if (!PROVIDER_IDS.includes(pId)) continue;

        let apiKeyEncrypted = existing.providers[pId]?.apiKeyEncrypted;
        if (cfg.apiKey && cfg.apiKey.trim()) {
          apiKeyEncrypted = encryptSecret(cfg.apiKey.trim());
        }

        updatedProviders[pId] = {
          enabled: cfg.enabled,
          model: cfg.model || existing.providers[pId]?.model,
          apiKeyEncrypted,
        };
      }
    }

    let updatedWebReader = existing.webReader;
    if (webReader) {
      let webKeyEnc = existing.webReader?.apiKeyEncrypted;
      if (webReader.apiKey && webReader.apiKey.trim()) {
        webKeyEnc = encryptSecret(webReader.apiKey.trim());
      }
      updatedWebReader = {
        enabled: webReader.enabled,
        provider: webReader.provider,
        endpoint: webReader.endpoint || existing.webReader?.endpoint,
        apiKeyEncrypted: webKeyEnc,
      };
    }

    const newSettings: UserProviderSettings = {
      preferredProvider: preferredProvider || existing.preferredProvider || 'groq',
      fallbackOrder: fallbackOrder || existing.fallbackOrder || PROVIDER_IDS,
      providers: updatedProviders,
      webReader: updatedWebReader,
    };

    await saveUserSettings(req.user!.id, newSettings);

    res.json({
      ok: true,
      message: 'Provider settings updated and credentials safely encrypted server-side.',
    });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// POST /api/providers/web-reader/test - Test web-reader connectivity
// ---------------------------------------------------------------------------
providersRouter.post('/web-reader/test', requireAuth, async (req, res) => {
  const start = Date.now();
  try {
    const userId = req.user?.id;
    const bodyEndpoint = req.body.endpoint?.trim();
    const bodyApiKey = req.body.apiKey?.trim();
    const bodyProvider = req.body.provider || 'jina';

    let targetEndpoint = bodyEndpoint;
    let targetKey = bodyApiKey;
    let targetProvider = bodyProvider;

    // Load user's saved web-reader settings if not provided in body
    if (userId && (!targetEndpoint || !targetKey)) {
      try {
        const saved = await loadUserSettings(userId);
        if (saved?.webReader) {
          if (!targetEndpoint && saved.webReader.endpoint) {
            targetEndpoint = saved.webReader.endpoint;
          }
          if (!targetKey && saved.webReader.apiKeyEncrypted) {
            targetKey = decryptSecret(saved.webReader.apiKeyEncrypted) || undefined;
          }
          if (!bodyProvider && saved.webReader.provider) {
            targetProvider = saved.webReader.provider;
          }
        }
      } catch (err: any) {
        log.warn('Could not load user saved webReader settings for test', {
          error: err.message,
        });
      }
    }

    // Default fallbacks from environment
    if (!targetEndpoint) {
      targetEndpoint = extraction.jina.endpoint || 'https://r.jina.ai/';
    }
    if (!targetKey) {
      targetKey = extraction.jina.apiKey || '';
    }

    // Validate endpoint schema & SSRF protections
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(targetEndpoint);
    } catch {
      return res.status(400).json({
        ok: false,
        latencyMs: Date.now() - start,
        error: 'Invalid web-reader endpoint URL format.',
      });
    }

    if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
      return res.status(400).json({
        ok: false,
        latencyMs: Date.now() - start,
        error: `Disallowed protocol '${parsedUrl.protocol}'. Only HTTP/HTTPS allowed.`,
      });
    }

    const hostname = parsedUrl.hostname.toLowerCase();
    if (
      hostname === 'localhost' ||
      hostname.endsWith('.localhost') ||
      hostname.endsWith('.internal') ||
      hostname.endsWith('.local') ||
      extractorService.isPrivateOrRestrictedIp(hostname)
    ) {
      return res.status(400).json({
        ok: false,
        latencyMs: Date.now() - start,
        error: 'SSRF protection: Private network and cloud metadata addresses are blocked.',
      });
    }

    // Connectivity test via lightweight HEAD/GET on public test domain
    const testTarget = 'https://example.com';
    const testUrl = targetEndpoint.endsWith('/')
      ? `${targetEndpoint}${testTarget}`
      : `${targetEndpoint}/${testTarget}`;

    const headers: Record<string, string> = {
      'User-Agent': extraction.userAgent,
    };
    if (targetKey) {
      headers['Authorization'] = `Bearer ${targetKey}`;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12_000);

    const testRes = await fetch(testUrl, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });
    clearTimeout(timeout);

    const latencyMs = Date.now() - start;

    if (!testRes.ok) {
      return res.json({
        ok: false,
        latencyMs,
        provider: targetProvider,
        status: testRes.status,
        error: `Web-reader endpoint returned HTTP ${testRes.status} (${testRes.statusText})`,
        testedEndpoint: `${parsedUrl.origin}${parsedUrl.pathname}`,
      });
    }

    res.json({
      ok: true,
      latencyMs,
      provider: targetProvider,
      status: testRes.status,
      message: 'Web-reader connectivity verified successfully.',
      testedEndpoint: `${parsedUrl.origin}${parsedUrl.pathname}`,
    });
  } catch (err: any) {
    const sanitizedError = (err.message || 'Web reader test failed.')
      .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
      .replace(/jina_[A-Za-z0-9_]{10,}/gi, 'jina_[REDACTED]');

    res.json({
      ok: false,
      latencyMs: Date.now() - start,
      error: sanitizedError,
    });
  }
});

// ---------------------------------------------------------------------------
// POST /api/providers/:provider/test - Test provider connection (system or user)
// ---------------------------------------------------------------------------
const TestProviderSchema = z.object({
  apiKey: z.string().optional(),
  model: z.string().optional(),
});

providersRouter.post('/:provider/test', optionalAuth, async (req, res, next) => {
  try {
    const providerId = req.params.provider as ProviderId;
    if (!PROVIDER_IDS.includes(providerId)) {
      throw new AppError(
        'bad_request',
        `Unknown provider '${req.params.provider}'. Allowed: ${PROVIDER_IDS.join(', ')}`
      );
    }

    const parse = TestProviderSchema.safeParse(req.body);
    let candidateKey = parse.success && parse.data.apiKey ? parse.data.apiKey.trim() : '';
    let candidateModel = parse.success && parse.data.model ? parse.data.model.trim() : '';

    // If no key passed in body, check if user has saved custom encrypted key
    if (!candidateKey && req.user) {
      const userSettings = await loadUserSettings(req.user.id);
      const encKey = userSettings?.providers?.[providerId]?.apiKeyEncrypted;
      if (encKey) {
        candidateKey = decryptSecret(encKey) || '';
      }
      if (!candidateModel && userSettings?.providers?.[providerId]?.model) {
        candidateModel = userSettings.providers[providerId]!.model!;
      }
    }

    // If still no key, fallback to system provider key from .env
    if (!candidateKey) {
      candidateKey = providerKey(providerId);
    }
    if (!candidateModel) {
      candidateModel = providerModel(providerId);
    }

    if (!candidateKey) {
      return res.json({
        ok: false,
        latencyMs: 0,
        model: candidateModel,
        error: `No API key configured for ${PROVIDERS[providerId].label}. Please supply an API key.`,
      });
    }

    const def = PROVIDERS[providerId];
    const start = Date.now();

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15_000);

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${candidateKey}`,
        ...(def.extraHeaders || {}),
      };

      const payload = {
        model: candidateModel,
        messages: [{ role: 'user', content: 'Respond with the single word "READY".' }],
        max_tokens: 10,
      };

      const testRes = await fetch(def.endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      clearTimeout(timer);

      if (!testRes.ok) {
        const errorText = await testRes.text();
        return res.json({
          ok: false,
          latencyMs: Date.now() - start,
          model: candidateModel,
          error: `Provider returned HTTP ${testRes.status}: ${errorText.slice(0, 200)}`,
        });
      }

      res.json({
        ok: true,
        latencyMs: Date.now() - start,
        model: candidateModel,
      });
    } catch (testErr: any) {
      res.json({
        ok: false,
        latencyMs: Date.now() - start,
        model: candidateModel,
        error: testErr.message || 'Connection test timed out or failed.',
      });
    }
  } catch (err) {
    next(err);
  }
});



