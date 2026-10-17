/**
 * Job Description URL Import & Extraction Service with robust SSRF protection.
 *
 * Implements:
 * - Scheme validation (http/https only)
 * - DNS resolution & private IP/loopback/cloud metadata filtering (SSRF mitigation)
 * - Redirect limits & re-validation of each redirect target
 * - Max payload byte limit & request timeout
 * - Jina Reader extraction (when configured) and Mozilla Readability fallback
 * - Clean error mapping for bot blocks, logins, and CAPTCHAs
 */

import dns from 'node:dns/promises';
import { URL } from 'node:url';
import { JSDOM } from 'jsdom';
import { Readability } from '@mozilla/readability';

import { extraction as config } from '../env.js';
import { AppError } from '../errors.js';
import { log } from '../logger.js';

export interface ExtractedJob {
  sourceUrl: string;
  title: string;
  company: string;
  extractedText: string;
  method: 'jina' | 'readability' | 'fallback';
  characterCount: number;
  extractedAt: string;
}

export class ExtractorService {
  /**
   * Check if an IPv4 or IPv6 address is in a private, loopback, or reserved range.
   */
  public isPrivateOrRestrictedIp(ip: string): boolean {
    // IPv6 checks
    if (ip.includes(':')) {
      const lower = ip.toLowerCase();
      if (lower === '::1' || lower === '::' || lower === '0:0:0:0:0:0:0:1') return true;
      if (lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) return true;
      if (lower.startsWith('::ffff:')) {
        return this.isPrivateOrRestrictedIp(lower.replace('::ffff:', ''));
      }
      return false;
    }

    const parts = ip.split('.').map((p) => Number.parseInt(p, 10));
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
      return true; // Malformed IP is treated as restricted
    }

    const [a, b] = parts;
    // 0.0.0.0/8
    if (a === 0) return true;
    // 127.0.0.0/8 (Loopback)
    if (a === 127) return true;
    // 10.0.0.0/8 (Private)
    if (a === 10) return true;
    // 172.16.0.0/12 (Private)
    if (a === 172 && b >= 16 && b <= 31) return true;
    // 192.168.0.0/16 (Private)
    if (a === 192 && b === 168) return true;
    // 169.254.0.0/16 (Link-local & AWS/Cloud metadata 169.254.169.254)
    if (a === 169 && b === 254) return true;
    // 100.64.0.0/10 (Carrier-grade NAT)
    if (a === 100 && b >= 64 && b <= 127) return true;

    return false;
  }

  /**
   * Validates URL scheme and resolves hostname to ensure it does not target internal/private hosts.
   */
  public async validateUrlTarget(urlString: string): Promise<URL> {
    let parsed: URL;
    try {
      parsed = new URL(urlString);
    } catch {
      throw new AppError('extraction_blocked', 'Invalid URL format.', {
        hint: 'Please provide a valid http:// or https:// web address.',
      });
    }

    if (!['http:', 'https:'].includes(parsed.protocol)) {
      throw new AppError('extraction_blocked', `Disallowed URL protocol: ${parsed.protocol}`, {
        hint: 'Only standard HTTP and HTTPS job page URLs are allowed.',
      });
    }

    const hostname = parsed.hostname.toLowerCase();
    if (
      hostname === 'localhost' ||
      hostname.endsWith('.localhost') ||
      hostname.endsWith('.local') ||
      hostname.endsWith('.internal')
    ) {
      throw new AppError('extraction_blocked', 'Access to localhost or internal network domains is blocked.', {
        hint: 'URL import only accesses public job postings. Use manual copy/paste for local files.',
      });
    }

    // Resolve DNS and check all returned addresses
    try {
      const lookups = await dns.lookup(hostname, { all: true });
      if (!lookups || lookups.length === 0) {
        throw new AppError('extraction_failed', `Could not resolve domain: ${hostname}`);
      }

      for (const entry of lookups) {
        if (this.isPrivateOrRestrictedIp(entry.address)) {
          throw new AppError(
            'extraction_blocked',
            `Target URL resolves to private or restricted network address (${entry.address}). Request blocked.`,
            { hint: 'SSRF protection prevents accessing private, loopback, or metadata services.' }
          );
        }
      }
    } catch (err: any) {
      if (err instanceof AppError) throw err;
      throw new AppError('extraction_failed', `DNS resolution failed for ${hostname}: ${err.message}`);
    }

    return parsed;
  }

  public async extractJob(targetUrl: string): Promise<ExtractedJob> {
    if (!config.enabled) {
      throw new AppError('extraction_blocked', 'URL import is disabled in configuration.');
    }

    const validatedUrl = await this.validateUrlTarget(targetUrl);
    const normalizedUrl = validatedUrl.toString();

    // 1. Try Jina Reader if configured
    if (config.jina.enabled && config.jina.apiKey) {
      try {
        log.info('Attempting extraction via Jina Reader', { targetUrl: normalizedUrl });
        const jinaResult = await this.extractWithJina(normalizedUrl);
        if (jinaResult && jinaResult.extractedText.trim().length >= 80) {
          return jinaResult;
        }
      } catch (jinaErr: any) {
        log.warn('Jina extraction failed or returned insufficient text; falling back to direct fetch', {
          error: jinaErr.message,
        });
      }
    }

    // 2. Direct HTTP Fetch + Mozilla Readability
    try {
      log.info('Attempting direct readability extraction', { targetUrl: normalizedUrl });
      return await this.extractWithDirectFetch(normalizedUrl);
    } catch (directErr: any) {
      if (directErr instanceof AppError) throw directErr;
      throw new AppError(
        'extraction_failed',
        `Failed to import job description from URL: ${directErr.message}`,
        {
          hint: 'The job posting may be behind a login wall, CAPTCHA, or bot protection. Please copy and paste the job description text manually.',
        }
      );
    }
  }

  private async extractWithJina(targetUrl: string): Promise<ExtractedJob> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), config.jina.timeoutMs);

    const jinaUrl = `${config.jina.endpoint.replace(/\/$/, '')}/${targetUrl}`;

    try {
      const response = await fetch(jinaUrl, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${config.jina.apiKey}`,
          Accept: 'application/json',
          'X-Target-Selector': 'body',
          'X-With-Generated-Alt': 'true',
        },
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`Jina Reader HTTP ${response.status}: ${response.statusText}`);
      }

      const contentType = response.headers.get('content-type') || '';
      let text = '';
      let title = '';

      if (contentType.includes('application/json')) {
        const json = await response.json();
        const data = json.data || json;
        title = data.title || '';
        text = data.content || data.text || '';
      } else {
        text = await response.text();
      }

      if (!text || text.trim().length < 50) {
        throw new Error('Jina returned empty or truncated content');
      }

      return {
        sourceUrl: targetUrl,
        title: title || this.inferTitleFromText(text),
        company: '',
        extractedText: text.trim(),
        method: 'jina',
        characterCount: text.trim().length,
        extractedAt: new Date().toISOString(),
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  private async extractWithDirectFetch(targetUrl: string): Promise<ExtractedJob> {
    let currentUrl = targetUrl;
    let redirectsCount = 0;
    let response: Response | null = null;

    while (redirectsCount <= config.maxRedirects) {
      const validated = await this.validateUrlTarget(currentUrl);

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), config.timeoutMs);

      try {
        response = await fetch(validated.toString(), {
          method: 'GET',
          redirect: 'manual',
          headers: {
            'User-Agent': config.userAgent,
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.9',
          },
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeout);
      }

      // Handle redirect manually to re-verify target IP against SSRF
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get('location');
        if (!location) {
          throw new AppError('extraction_failed', 'Redirect response missing Location header.');
        }
        currentUrl = new URL(location, currentUrl).toString();
        redirectsCount++;
        continue;
      }

      break;
    }

    if (!response) {
      throw new AppError('extraction_failed', 'No response received from target URL.');
    }

    if ([401, 403].includes(response.status)) {
      throw new AppError(
        'extraction_failed',
        `Site returned HTTP ${response.status} (Access Denied). The page may require login, authentication, or blocked automated access.`,
        { hint: 'Please copy and paste the job description text manually.' }
      );
    }

    if (!response.ok) {
      throw new AppError(
        'extraction_failed',
        `Remote server returned error HTTP ${response.status} (${response.statusText}).`,
        { hint: 'Please verify the URL or paste the job description text manually.' }
      );
    }

    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('text/html') && !contentType.includes('text/plain')) {
      throw new AppError(
        'extraction_failed',
        `Unsupported content type '${contentType}'. Only HTML job postings can be parsed.`,
        { hint: 'Please copy the job text and use the manual paste option.' }
      );
    }

    const html = await response.text();
    if (html.length > config.maxBytes) {
      throw new AppError(
        'extraction_failed',
        `Job page size (${Math.round(html.length / 1024)} KB) exceeds the maximum allowed limit.`,
        { hint: 'Please copy and paste the relevant text directly.' }
      );
    }

    // Parse HTML with JSDOM and Mozilla Readability
    const dom = new JSDOM(html, { url: currentUrl });
    const reader = new Readability(dom.window.document);
    const article = reader.parse();

    let extractedText = '';
    let title = '';

    if (article && article.textContent && article.textContent.trim().length > 100) {
      extractedText = article.textContent.trim();
      title = article.title || '';
    } else {
      // Fallback: extract innerText from document body
      const body = dom.window.document.body;
      if (body) {
        extractedText = (body.textContent || '').replace(/\s+/g, ' ').trim();
      }
    }

    if (!extractedText || extractedText.length < 80) {
      throw new AppError(
        'extraction_failed',
        'Could not extract readable job description text from the page. The content might be rendered dynamically by JavaScript or protected.',
        { hint: 'Please copy and paste the job description directly into the editor.' }
      );
    }

    return {
      sourceUrl: targetUrl,
      title: title || this.inferTitleFromText(extractedText),
      company: '',
      extractedText,
      method: 'readability',
      characterCount: extractedText.length,
      extractedAt: new Date().toISOString(),
    };
  }

  private inferTitleFromText(text: string): string {
    const firstLine = text.split(/\r?\n/)[0]?.trim() || '';
    return firstLine.slice(0, 100);
  }
}

export const extractorService = new ExtractorService();
