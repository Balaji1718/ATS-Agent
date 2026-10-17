import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/index.js';
import { extractorService } from '../src/services/extractor.js';
import { describeKey } from '../src/env.js';

describe('ATS Web Backend Test Suite', () => {
  const app = createApp();

  describe('GET /api/health', () => {
    it('returns status ok and valid uptime', async () => {
      const res = await request(app).get('/api/health');
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('ok');
      expect(res.body.service).toBe('ats-resume-agent-web');
      expect(typeof res.body.uptimeSeconds).toBe('number');
    });
  });

  describe('GET /api/config/status', () => {
    it('returns system status without leaking raw API secrets', async () => {
      const res = await request(app).get('/api/config/status');
      expect(res.status).toBe(200);
      expect(res.body.server).toBeDefined();
      expect(res.body.ai).toBeDefined();
      expect(Array.isArray(res.body.ai.providers)).toBe(true);

      // Verify that NO raw secret is present anywhere in the response string
      const jsonString = JSON.stringify(res.body);
      expect(jsonString).not.toMatch(/gsk_[A-Za-z0-9_]{10,}/);
      expect(jsonString).not.toMatch(/nvapi-[A-Za-z0-9_]{10,}/);
      expect(jsonString).not.toMatch(/sk-or-v1-[A-Za-z0-9_]{10,}/);
      expect(jsonString).not.toMatch(/jina_[A-Za-z0-9_]{10,}/);

      // Check masked display
      for (const provider of res.body.ai.providers) {
        expect(provider.keyMasked).toBeDefined();
        if (provider.configured) {
          expect(provider.keyMasked).toMatch(/^set \(\d+ chars\)$/);
        }
      }
    });
  });

  describe('SSRF Protection & URL Validation', () => {
    it('blocks private, loopback, and cloud metadata IPs', () => {
      expect(extractorService.isPrivateOrRestrictedIp('127.0.0.1')).toBe(true);
      expect(extractorService.isPrivateOrRestrictedIp('10.0.0.1')).toBe(true);
      expect(extractorService.isPrivateOrRestrictedIp('192.168.1.10')).toBe(true);
      expect(extractorService.isPrivateOrRestrictedIp('172.20.0.1')).toBe(true);
      expect(extractorService.isPrivateOrRestrictedIp('169.254.169.254')).toBe(true);
      expect(extractorService.isPrivateOrRestrictedIp('0.0.0.0')).toBe(true);
      expect(extractorService.isPrivateOrRestrictedIp('::1')).toBe(true);
      expect(extractorService.isPrivateOrRestrictedIp('fe80::1')).toBe(true);
    });

    it('allows public IP addresses', () => {
      expect(extractorService.isPrivateOrRestrictedIp('8.8.8.8')).toBe(false);
      expect(extractorService.isPrivateOrRestrictedIp('1.1.1.1')).toBe(false);
    });

    it('rejects POST /api/jobs/extract with localhost or internal URLs', async () => {
      const res = await request(app)
        .post('/api/jobs/extract')
        .send({ url: 'http://localhost:8080/job' });

      expect(res.status).toBe(400);
      expect(res.body.error).toBeDefined();
      expect(res.body.error.code).toBe('extraction_blocked');
    });

    it('rejects POST /api/jobs/extract with invalid URL schema', async () => {
      const res = await request(app)
        .post('/api/jobs/extract')
        .send({ url: 'file:///etc/passwd' });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('extraction_blocked');
    });
  });

  describe('POST /api/analysis input validation', () => {
    it('rejects empty or too-short job descriptions with a clear message', async () => {
      const res = await request(app)
        .post('/api/analysis')
        .send({ jdText: 'short' });

      expect(res.status).toBe(422);
      expect(res.body.error.message).toContain('at least 10 characters');
    });

    it('rejects unknown providers in request body', async () => {
      const res = await request(app)
        .post('/api/analysis')
        .send({ jdText: 'Software Engineer with Python and AWS experience', aiProvider: 'fake-ai' });

      expect(res.status).toBe(422);
    });

    it('returns honest persistence status in analysis response without false cloud save claims', async () => {
      const res = await request(app)
        .post('/api/analysis')
        .send({
          jdText: 'Looking for a Senior Python and React Software Engineer with AWS experience.',
          tailor: false,
          compile: false,
        });

      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);
      expect(res.body.runId).toBeDefined();
      expect(res.body.report).toBeDefined();
      expect(typeof res.body.report.overall_estimated_match).toBe('number');

      // Persistence tracking must be explicit and honest
      expect(res.body.persistence).toBeDefined();
      expect(typeof res.body.persistence.persisted).toBe('boolean');
      expect(['cloud', 'local_only', 'unpersisted']).toContain(res.body.persistence.mode);
      if (!res.body.persistence.persisted) {
        expect(res.body.persistence.warning).toBeDefined();
      }
    }, 15000);
  });

  describe('Cloud Deployment Configuration (render.yaml)', () => {
    it('requires ENCRYPTION_SECRET without hardcoded secrets in render.yaml', async () => {
      const fs = await import('node:fs');
      const path = await import('node:path');
      const renderYamlPath = path.resolve(__dirname, '../../../render.yaml');
      expect(fs.existsSync(renderYamlPath)).toBe(true);
      const content = fs.readFileSync(renderYamlPath, 'utf8');

      // Must declare ENCRYPTION_SECRET
      expect(content).toContain('key: ENCRYPTION_SECRET');
      expect(content).toContain('sync: false');

      // Must not contain any committed secret value
      expect(content).not.toMatch(/value:\s*[a-f0-9]{32,}/i);
    });
  });

  describe('Artifact download security', () => {
    it('rejects invalid runIds or path traversal attempts', async () => {
      const res = await request(app).get('/api/analysis/..%2f..%2fetc/artifacts/pdf');
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('bad_request');
    });

    it('rejects unsupported artifact types', async () => {
      const res = await request(app).get('/api/analysis/run_123/artifacts/exe');
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('bad_request');
    });
  });

  describe('GET /api/health/ready', () => {
    it('returns ready status with checks for engine and cloud services', async () => {
      const res = await request(app).get('/api/health/ready');
      expect([200, 503]).toContain(res.status);
      expect(res.body.checks).toBeDefined();
      expect(typeof res.body.checks.pythonEngine).toBe('boolean');
      expect(typeof res.body.checks.latexCompiler).toBe('boolean');
      expect(typeof res.body.checks.supabaseConfigured).toBe('boolean');
    });
  });

  describe('Authentication & Access Control', () => {
    it('rejects POST /api/resume/upload without auth token', async () => {
      const res = await request(app)
        .post('/api/resume/upload')
        .send({ filename: 'test.tex', contentBase64: 'dGVzdA==' });

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('unauthorized');
    });

    it('rejects POST /api/resume/:id/master without auth token', async () => {
      const res = await request(app).post('/api/resume/test-id/master');
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('unauthorized');
    });

    it('rejects GET /api/resume/:id/download without auth token', async () => {
      const res = await request(app).get('/api/resume/test-id/download');
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('unauthorized');
    });

    it('rejects DELETE /api/resume/:id without auth token', async () => {
      const res = await request(app).delete('/api/resume/test-id');
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('unauthorized');
    });

    it('rejects invalid or forged Bearer tokens', async () => {
      const res = await request(app)
        .post('/api/resume/upload')
        .set('Authorization', 'Bearer invalid-forged-token-xyz')
        .send({ filename: 'test.tex', contentBase64: 'dGVzdA==' });

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('unauthorized');
    });
  });

  describe('Resume Management & Defaults', () => {
    it('GET /api/resume unauthenticated returns default system master resume', async () => {
      const res = await request(app).get('/api/resume');
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.resumes)).toBe(true);
      expect(res.body.resumes.length).toBeGreaterThanOrEqual(1);
      expect(res.body.resumes[0].id).toBe('system-default-master');
      expect(res.body.resumes[0].is_master).toBe(true);
    });

    it('GET /api/resume/profile returns master resume details and doctor diagnostics', async () => {
      const res = await request(app).get('/api/resume/profile');
      expect(res.status).toBe(200);
      expect(res.body.masterResumeExists).toBeDefined();
      expect(res.body.skillsCount).toBeGreaterThan(0);
      expect(Array.isArray(res.body.sections)).toBe(true);
    });
  });

  describe('Storage Path & Ownership Security', () => {
    it('enforces that storage keys must be prefixed with user UUID', async () => {
      const { createSignedDownloadUrl, deleteUserFile } = await import(
        '../src/services/supabase.js'
      );
      const fakeUserId = '11111111-1111-1111-1111-111111111111';
      const foreignStorageKey = '22222222-2222-2222-2222-222222222222/resumes/secret.pdf';

      await expect(
        createSignedDownloadUrl(fakeUserId, foreignStorageKey)
      ).rejects.toThrow(/Access denied/);

      await expect(
        deleteUserFile(fakeUserId, foreignStorageKey)
      ).rejects.toThrow(/Access denied/);
    });
  });

  describe('Single-Server Static File Serving & API Separation', () => {
    it('GET / serves the built React application (HTML)', async () => {
      const res = await request(app).get('/');
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/text\/html/);
      expect(res.text).toContain('<!DOCTYPE html>');
    });

    it('GET /workspace (client-side route) falls back to index.html', async () => {
      const res = await request(app).get('/workspace');
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/text\/html/);
      expect(res.text).toContain('<!DOCTYPE html>');
    });

    it('GET /api/nonexistent-route returns JSON 404, not HTML index', async () => {
      const res = await request(app).get('/api/nonexistent-route');
      expect(res.status).toBe(404);
      expect(res.headers['content-type']).toMatch(/json/);
      expect(res.body.error).toBeDefined();
      expect(res.body.error.code).toBe('not_found');
    });

    it('GET /assets/missing-file.js returns 404 JSON, not HTML index', async () => {
      const res = await request(app).get('/assets/missing-file.js');
      expect(res.status).toBe(404);
      expect(res.headers['content-type']).toMatch(/json/);
      expect(res.body.error.code).toBe('not_found');
    });
  });

  describe('Evidence Library Endpoints', () => {
    it('rejects GET /api/evidence without auth token', async () => {
      const res = await request(app).get('/api/evidence');
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('unauthorized');
    });

    it('rejects POST /api/evidence without auth token', async () => {
      const res = await request(app)
        .post('/api/evidence')
        .send({ title: 'Test Project', category: 'project', description: 'Details about this project' });
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('unauthorized');
    });

    it('rejects POST /api/evidence/upload without auth token', async () => {
      const res = await request(app)
        .post('/api/evidence/upload')
        .attach('file', Buffer.from('test content'), 'test.txt');
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('unauthorized');
    });

    it('rejects POST /api/evidence/recommend without auth token', async () => {
      const res = await request(app)
        .post('/api/evidence/recommend')
        .send({ jdText: 'Software Engineer Python' });
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('unauthorized');
    });

    it('rejects DELETE /api/evidence/:id without auth token', async () => {
      const res = await request(app).delete('/api/evidence/test-item-id');
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('unauthorized');
    });
  });

  describe('Research and ATS Methodology Comparison', () => {
    it('rejects POST /api/research/company without company or jdText', async () => {
      const res = await request(app).post('/api/research/company').send({});
      expect(res.status).toBe(422);
      expect(res.body.error).toBeDefined();
    });

    it('returns honest educational ATS comparison without fabricated scores', async () => {
      const res = await request(app)
        .post('/api/research/ats-comparison')
        .send({
          roleTitle: 'Senior Python Developer'
        });
      expect(res.status).toBe(200);
      expect(res.body.comparison).toBeDefined();
      expect(res.body.comparison.comparisonType).toBe('educational_methodology_comparison');
      expect(res.body.comparison.educationalDisclaimer).toContain('educational');
      expect(res.body.comparison.ruleBasedEngine).toBeDefined();
      expect(res.body.comparison.legacyKeywordAts).toBeDefined();
      expect(res.body.comparison.modernSemanticAts).toBeDefined();
      expect(res.body.comparison.externalAtsNotice).toBeDefined();

      // Verify no fabricated external scores
      expect(res.body.comparison.externalAtsNotice.externalScoresAvailable).toBe(false);
      expect(res.body.comparison.externalAtsNotice.explanation).toContain('ATS');
    });
  });

  describe('Provider Settings Security', () => {
    it('rejects PUT /api/providers/settings without auth token', async () => {
      const res = await request(app)
        .put('/api/providers/settings')
        .send({ providerOrder: ['groq'] });
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('unauthorized');
    });

    it('rejects POST /api/providers/web-reader/test without auth token', async () => {
      const res = await request(app).post('/api/providers/web-reader/test').send({});
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('unauthorized');
    });

    it('rejects unknown provider in POST /api/providers/:provider/test', async () => {
      const res = await request(app).post('/api/providers/fake-provider/test').send({});
      expect(res.status).toBe(400);
      expect(res.body.error.message).toContain('Unknown provider');
    });
  });

  describe('Resume LaTeX Compile & Word Docx Export Endpoints', () => {
    it('rejects POST /api/analysis/:id/compile with missing latexSource', async () => {
      const res = await request(app)
        .post('/api/analysis/system-default-master/compile')
        .send({});
      expect(res.status).toBe(422);
      expect(res.body.error).toBeDefined();
      expect(res.body.error.message).toMatch(/latex source/i);
    });

    it('rejects POST /api/analysis/:id/export-docx with missing latexSource', async () => {
      const res = await request(app)
        .post('/api/analysis/system-default-master/export-docx')
        .send({});
      expect(res.status).toBe(422);
      expect(res.body.error).toBeDefined();
      expect(res.body.error.message).toMatch(/latex source/i);
    });

    it('rejects path traversal in compile route', async () => {
      const res = await request(app)
        .post('/api/analysis/..%2f..%2fetc/compile')
        .send({ latexSource: '\\documentclass{article}\\begin{document}Hi\\end{document}' });
      expect(res.status).toBe(422);
    });
  });

  describe('Helper utilities', () => {
    it('describeKey correctly masks secrets without exposing characters', () => {
      expect(describeKey('')).toBe('not set');
      expect(describeKey('abc12345')).toBe('set (8 chars)');
    });
  });
});


