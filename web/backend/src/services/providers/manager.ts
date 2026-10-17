/**
 * AI Provider Manager for ATS Advisory Review.
 *
 * Enforces:
 * - Deterministic ATS Engine is the source of truth.
 * - AI review is optional and advisory only; it never invents skills or changes ATS scores.
 * - Automatic fallback chain through enabled providers.
 * - Robust error handling (401/403 bad auth, 429 rate limit, 5xx server issues, timeouts).
 * - Redaction of secrets: keys are never returned or logged.
 */

import {
  ai as aiConfig,
  describeKey,
  providerKey,
  providerModel,
  PROVIDERS,
  type ProviderId,
  PROVIDER_IDS,
  resolvedFallbackChain,
} from '../../env.js';
import { AppError } from '../../errors.js';
import { log } from '../../logger.js';

export interface ProviderStatus {
  id: ProviderId;
  label: string;
  configured: boolean;
  keyMasked: string;
  model: string;
  models: string[];
  docsUrl: string;
  lastTest?: {
    ok: boolean;
    timestamp: string;
    latencyMs?: number;
    error?: string;
  };
}

export interface AiReviewOutput {
  provider: ProviderId;
  model: string;
  latencyMs: number;
  executiveSummary: string;
  keywordOptimization: string[];
  bulletPointEnhancements: Array<{
    before: string;
    suggestion: string;
    reason: string;
  }>;
  tailoringAdvice: string[];
  disclaimer: string;
}

export class ProviderManager {
  private lastTestResults: Map<
    ProviderId,
    { ok: boolean; timestamp: string; latencyMs?: number; error?: string }
  > = new Map();

  public getStatusList(): ProviderStatus[] {
    return PROVIDER_IDS.map((id) => {
      const def = PROVIDERS[id];
      const key = providerKey(id);
      return {
        id,
        label: def.label,
        configured: Boolean(key && key.length > 5),
        keyMasked: describeKey(key),
        model: providerModel(id),
        models: def.models,
        docsUrl: def.docsUrl,
        lastTest: this.lastTestResults.get(id),
      };
    });
  }

  public isProviderConfigured(id: ProviderId): boolean {
    const key = providerKey(id);
    return Boolean(key && key.length > 5);
  }

  /**
   * Performs an actual lightweight live test request to verify API key and model connectivity.
   */
  public async testProvider(
    id: ProviderId
  ): Promise<{ ok: boolean; latencyMs: number; model: string; error?: string }> {
    const def = PROVIDERS[id];
    if (!def) {
      throw new AppError('bad_request', `Unknown provider '${id}'.`);
    }

    const key = providerKey(id);
    if (!key) {
      const result = {
        ok: false,
        latencyMs: 0,
        model: providerModel(id),
        error: `No API key configured for ${def.label} (${def.envKeyName} is empty in .env).`,
      };
      this.lastTestResults.set(id, { ...result, timestamp: new Date().toISOString() });
      return result;
    }

    const model = providerModel(id);
    const start = Date.now();

    try {
      if (def.kind === 'cohere') {
        await this.callCohereApi(
          key,
          model,
          'Respond with the single word "READY".',
          def.endpoint,
          50,
          15_000
        );
      } else {
        // OpenAI-compatible format (Groq, Nvidia NIM, OpenRouter, SambaNova)
        await this.callOpenAiCompatibleApi(
          id,
          key,
          model,
          [{ role: 'user', content: 'Respond with the single word "READY".' }],
          def.endpoint,
          50,
          15_000,
          def.extraHeaders
        );
      }

      const latencyMs = Date.now() - start;
      const testResult = {
        ok: true,
        latencyMs,
        model,
      };
      this.lastTestResults.set(id, { ...testResult, timestamp: new Date().toISOString() });
      return testResult;
    } catch (err: any) {
      const latencyMs = Date.now() - start;
      const sanitizedError = this.sanitizeErrorMessage(err.message || 'Connection test failed');
      const testResult = {
        ok: false,
        latencyMs,
        model,
        error: sanitizedError,
      };
      this.lastTestResults.set(id, { ...testResult, timestamp: new Date().toISOString() });
      return testResult;
    }
  }

  /**
   * Generates optional structured advisory review using primary provider with automatic fallback.
   * If userSettings are provided, respects the user's preferred order, enabled/disabled flags,
   * custom decrypted API keys, and selected models.
   */
  public async generateAdvisoryReview(
    jobSummary: string,
    resumeSummary: string,
    scoreReport: Record<string, any>,
    preferredProvider?: ProviderId,
    userSettings?: {
      preferredProvider?: ProviderId;
      fallbackOrder?: ProviderId[];
      providers?: Partial<
        Record<
          ProviderId,
          {
            enabled: boolean;
            apiKeyDecrypted?: string;
            model?: string;
          }
        >
      >;
    }
  ): Promise<AiReviewOutput | null> {
    // 1. Resolve fallback chain based on user settings or system config
    const targetPreferred = preferredProvider || userSettings?.preferredProvider;
    let chain: ProviderId[] = [];

    if (userSettings?.fallbackOrder && userSettings.fallbackOrder.length > 0) {
      const order = targetPreferred
        ? [targetPreferred, ...userSettings.fallbackOrder.filter((p) => p !== targetPreferred)]
        : userSettings.fallbackOrder;
      const seen = new Set<ProviderId>();
      for (const p of order) {
        if (!seen.has(p) && PROVIDER_IDS.includes(p)) {
          seen.add(p);
          chain.push(p);
        }
      }
    } else {
      chain = resolvedFallbackChain(targetPreferred);
    }

    // 2. Filter chain: Exclude any provider explicitly disabled by the user
    // and verify the provider has either a user-provided key or a system env key
    const effectiveChain: Array<{
      id: ProviderId;
      key: string;
      model: string;
    }> = [];

    for (const providerId of chain) {
      const userCfg = userSettings?.providers?.[providerId];
      if (userCfg && userCfg.enabled === false) {
        log.info('Skipping disabled provider in fallback chain', { provider: providerId });
        continue;
      }

      const key = userCfg?.apiKeyDecrypted || providerKey(providerId);
      if (!key || key.length < 5) {
        continue;
      }

      const model = userCfg?.model || providerModel(providerId);
      effectiveChain.push({ id: providerId, key, model });
    }

    if (effectiveChain.length === 0) {
      log.warn(
        'No active AI providers available (all disabled or unconfigured). Proceeding deterministic-only.'
      );
      return null;
    }

    const systemPrompt = `You are an expert ATS and resume advisory assistant.
CRITICAL RULES:
1. The deterministic ATS scoring engine is the sole source of truth. Do NOT contradict, change, or invent ATS scores, eligibility results, or match percentages.
2. Never invent experience, companies, degrees, qualifications, or skills that are absent from the candidate's profile.
3. Provide honest, constructive feedback to help the candidate present their real experience clearly.
4. Output MUST be valid JSON with this exact schema:
{
  "executiveSummary": "Concise summary of alignment and key strengths",
  "keywordOptimization": ["Advice on aligning existing verified terminology with the job description"],
  "bulletPointEnhancements": [
    {
      "before": "Original bullet from resume or summary",
      "suggestion": "Strengthened phrasing emphasizing action and quantified metrics without fabricating facts",
      "reason": "Why this aligns better with the target role"
    }
  ],
  "tailoringAdvice": ["Actionable step 1", "Actionable step 2"]
}`;

    const userPrompt = `Target Job Title: ${scoreReport.job?.title || 'Unknown'}
Company: ${scoreReport.job?.company || 'Unknown'}
Required Skills: ${(scoreReport.job?.required_skills || []).slice(0, 15).join(', ')}

Deterministic Match Score: ${scoreReport.overall_estimated_match || 0}/100
Missing Skills Identified by Engine: ${(scoreReport.skills || [])
      .filter((s: any) => s.status === 'missing')
      .slice(0, 8)
      .map((s: any) => s.skill)
      .join(', ')}

Selected Projects: ${(scoreReport.projects || [])
      .filter((p: any) => p.selected)
      .map((p: any) => `${p.display_name}: ${p.one_liner || ''}`)
      .join('\n')}

Review the candidate's verified background against the job description and generate your advisory review JSON:`;

    let lastError: any = null;
    for (const item of effectiveChain) {
      const providerId = item.id;
      const def = PROVIDERS[providerId];
      const key = item.key;
      const model = item.model;
      const start = Date.now();

      log.info('Attempting AI advisory review', { provider: providerId, model });

      try {
        let rawResponse = '';
        if (def.kind === 'cohere') {
          rawResponse = await this.callCohereApi(
            key,
            model,
            `${systemPrompt}\n\n${userPrompt}`,
            def.endpoint,
            aiConfig.maxOutputTokens,
            aiConfig.requestTimeoutMs
          );
        } else {
          rawResponse = await this.callOpenAiCompatibleApi(
            providerId,
            key,
            model,
            [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt },
            ],
            def.endpoint,
            aiConfig.maxOutputTokens,
            aiConfig.requestTimeoutMs,
            def.extraHeaders
          );
        }

        const parsed = this.parseJsonOutput(rawResponse);
        const latencyMs = Date.now() - start;

        return {
          provider: providerId,
          model,
          latencyMs,
          executiveSummary:
            parsed.executiveSummary ||
            'Review completed. Alignment is verified against candidate evidence base.',
          keywordOptimization: Array.isArray(parsed.keywordOptimization)
            ? parsed.keywordOptimization
            : [],
          bulletPointEnhancements: Array.isArray(parsed.bulletPointEnhancements)
            ? parsed.bulletPointEnhancements
            : [],
          tailoringAdvice: Array.isArray(parsed.tailoringAdvice) ? parsed.tailoringAdvice : [],
          disclaimer:
            'Advisory note: AI recommendations are qualitative suggestions. All scoring and eligibility checks are computed deterministically by the Python ATS engine.',
        };
      } catch (err: any) {
        lastError = err;
        log.warn('Provider failed during advisory review, trying next in fallback chain', {
          provider: providerId,
          error: this.sanitizeErrorMessage(err.message),
        });
      }
    }

    log.warn('All configured AI providers failed during advisory review. Falling back to deterministic results.', {
      lastError: lastError?.message,
    });
    return null;
  }

  private async callOpenAiCompatibleApi(
    providerId: ProviderId,
    apiKey: string,
    model: string,
    messages: Array<{ role: string; content: string }>,
    endpoint: string,
    maxTokens: number,
    timeoutMs: number,
    extraHeaders?: Record<string, string>
  ): Promise<string> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      ...(extraHeaders || {}),
    };

    const payload = {
      model,
      messages,
      temperature: aiConfig.temperature,
      max_tokens: maxTokens,
    };

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      if (!res.ok) {
        const errorText = await res.text();
        throw new Error(`HTTP ${res.status} (${res.statusText}): ${errorText.slice(0, 300)}`);
      }

      const json: any = await res.json();
      const content = json.choices?.[0]?.message?.content;
      if (!content) {
        throw new Error('Empty response content received from provider.');
      }
      return content;
    } finally {
      clearTimeout(timer);
    }
  }

  private async callCohereApi(
    apiKey: string,
    model: string,
    prompt: string,
    endpoint: string,
    maxTokens: number,
    timeoutMs: number
  ): Promise<string> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    // Cohere Chat v2 API
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    };

    const payload = {
      model,
      messages: [{ role: 'user', content: prompt }],
      temperature: aiConfig.temperature,
      max_tokens: maxTokens,
    };

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      if (!res.ok) {
        const errorText = await res.text();
        throw new Error(`HTTP ${res.status} (${res.statusText}): ${errorText.slice(0, 300)}`);
      }

      const json: any = await res.json();
      const text = json.message?.content?.[0]?.text;
      if (!text) {
        throw new Error('Empty response received from Cohere API.');
      }
      return text;
    } finally {
      clearTimeout(timer);
    }
  }

  private parseJsonOutput(raw: string): any {
    // Strip markdown code fences if present
    let cleaned = raw.trim();
    if (cleaned.startsWith('```')) {
      cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
    }
    try {
      return JSON.parse(cleaned);
    } catch {
      // Find JSON object slice
      const firstBrace = cleaned.indexOf('{');
      const lastBrace = cleaned.lastIndexOf('}');
      if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
        const sub = cleaned.slice(firstBrace, lastBrace + 1);
        return JSON.parse(sub);
      }
      throw new Error('Failed to parse structured JSON from model response.');
    }
  }

  private sanitizeErrorMessage(msg: string): string {
    // Redact any accidental tokens or long hashes in error messages
    return msg
      .replace(/gsk_[A-Za-z0-9_]{10,}/g, 'gsk_[REDACTED]')
      .replace(/nvapi-[A-Za-z0-9_]{10,}/g, 'nvapi-[REDACTED]')
      .replace(/sk-or-v1-[A-Za-z0-9_]{10,}/g, 'sk-or-[REDACTED]')
      .replace(/Bearer\s+[A-Za-z0-9._-]{10,}/gi, 'Bearer [REDACTED]')
      .slice(0, 250);
  }
}

export const providerManager = new ProviderManager();
