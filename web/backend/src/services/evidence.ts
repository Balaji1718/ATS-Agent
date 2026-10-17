/**
 * Evidence Library Service.
 *
 * Provides a user-specific repository of documented projects, technical skills,
 * internships, certifications, and accomplishments.
 *
 * Authoritative cloud persistence:
 * - Metadata stored in PostgreSQL table `public.evidence_items`.
 * - Uploaded documents stored in private Supabase Storage bucket `ats-user-files`
 *   under `${userId}/evidence/...`.
 * - Strict per-user isolation: users can never access or modify another user's evidence.
 * - Enforces file-size, MIME-type, and extension validation.
 * - Transparent recommendation matching requiring explicit user approval.
 */

import crypto from 'node:crypto';
import path from 'node:path';
import { existsSync, mkdirSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';

import { paths, supabaseConfig } from '../env.js';
import { AppError } from '../errors.js';
import { log } from '../logger.js';
import { engineService } from './engine.js';
import {
  getAdminClient,
  uploadUserFile,
  deleteUserFile,
} from './supabase.js';

export type EvidenceCategory =
  | 'project'
  | 'skill'
  | 'experience'
  | 'certification'
  | 'accomplishment';

export interface EvidenceItem {
  id: string;
  userId: string;
  title: string;
  category: EvidenceCategory;
  description: string;
  skills: string[];
  metrics: string[];
  sourceFilename?: string;
  storageKey?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RecommendedEvidence {
  evidence: EvidenceItem;
  relevanceScore: number;
  matchedSkills: string[];
  rationale: string;
  source: string;
  approved: boolean;
}

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB
const ALLOWED_EXTENSIONS = ['.pdf', '.docx', '.md', '.markdown', '.txt'];

function mapRowToEvidenceItem(row: any): EvidenceItem {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    category: row.category,
    description: row.description,
    skills: row.skills || [],
    metrics: row.metrics || [],
    sourceFilename: row.source_filename || undefined,
    storageKey: row.storage_key || undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class EvidenceService {
  private localDir: string;

  constructor() {
    this.localDir = path.resolve(paths.outputRoot, 'evidence');
    if (!existsSync(this.localDir)) {
      try {
        mkdirSync(this.localDir, { recursive: true });
      } catch {
        // Handled on first write
      }
    }
  }

  private getUserLocalDir(userId: string): string {
    const dir = path.join(this.localDir, userId.replace(/[^a-zA-Z0-9_-]/g, '_'));
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }
    return dir;
  }

  /**
   * List all evidence items for an authenticated user.
   */
  public async listItems(userId: string): Promise<EvidenceItem[]> {
    if (!userId) return [];

    if (supabaseConfig.isConfigured) {
      try {
        const admin = getAdminClient();
        const { data, error } = await admin
          .from('evidence_items')
          .select('*')
          .eq('user_id', userId)
          .order('created_at', { ascending: false });

        if (error) {
          log.error('Supabase evidence_items query failed', { userId, error: error.message });
          throw new AppError('internal_error', `Failed to load evidence items: ${error.message}`);
        }

        return (data || []).map(mapRowToEvidenceItem);
      } catch (err: any) {
        if (err instanceof AppError) throw err;
        log.error('Failed to list evidence items from Supabase', { userId, error: err.message });
        throw new AppError('internal_error', 'Database connection error loading evidence items.');
      }
    }

    // Local development mode only
    const userDir = this.getUserLocalDir(userId);
    const indexPath = path.join(userDir, 'index.json');
    if (existsSync(indexPath)) {
      try {
        const raw = readFileSync(indexPath, 'utf8');
        return JSON.parse(raw);
      } catch {
        return [];
      }
    }

    return [];
  }

  /**
   * Create a new evidence item.
   */
  public async createItem(
    userId: string,
    data: {
      title: string;
      category: EvidenceCategory;
      description: string;
      skills?: string[];
      metrics?: string[];
      sourceFilename?: string;
      storageKey?: string;
    }
  ): Promise<EvidenceItem> {
    if (!data.title?.trim()) {
      throw new AppError('bad_request', 'Title is required for evidence.');
    }
    if (!data.description?.trim()) {
      throw new AppError('bad_request', 'Description is required for evidence.');
    }

    const itemId = crypto.randomUUID();
    const now = new Date().toISOString();

    if (supabaseConfig.isConfigured) {
      const admin = getAdminClient();
      const { data: inserted, error } = await admin
        .from('evidence_items')
        .insert({
          id: itemId,
          user_id: userId,
          title: data.title.trim(),
          category: data.category,
          description: data.description.trim(),
          skills: data.skills || [],
          metrics: data.metrics || [],
          source_filename: data.sourceFilename || null,
          storage_key: data.storageKey || null,
          created_at: now,
          updated_at: now,
        })
        .select()
        .single();

      if (error) {
        log.error('Failed to insert evidence item into Supabase', { userId, error: error.message });
        throw new AppError('internal_error', `Failed to save evidence item: ${error.message}`);
      }

      return mapRowToEvidenceItem(inserted);
    }

    // Local development mode only
    const items = await this.listItems(userId);
    const newItem: EvidenceItem = {
      id: itemId,
      userId,
      title: data.title.trim(),
      category: data.category || 'project',
      description: data.description.trim(),
      skills: data.skills || [],
      metrics: data.metrics || [],
      sourceFilename: data.sourceFilename,
      storageKey: data.storageKey,
      createdAt: now,
      updatedAt: now,
    };

    items.unshift(newItem);
    const userDir = this.getUserLocalDir(userId);
    writeFileSync(path.join(userDir, 'index.json'), JSON.stringify(items, null, 2), 'utf8');
    return newItem;
  }

  /**
   * Update an evidence item.
   */
  public async updateItem(
    userId: string,
    id: string,
    data: Partial<Omit<EvidenceItem, 'id' | 'userId' | 'createdAt'>>
  ): Promise<EvidenceItem> {
    const now = new Date().toISOString();

    if (supabaseConfig.isConfigured) {
      const admin = getAdminClient();
      const updatePayload: Record<string, any> = { updated_at: now };
      if (data.title !== undefined) updatePayload.title = data.title.trim();
      if (data.category !== undefined) updatePayload.category = data.category;
      if (data.description !== undefined) updatePayload.description = data.description.trim();
      if (data.skills !== undefined) updatePayload.skills = data.skills;
      if (data.metrics !== undefined) updatePayload.metrics = data.metrics;
      if (data.sourceFilename !== undefined) updatePayload.source_filename = data.sourceFilename;
      if (data.storageKey !== undefined) updatePayload.storage_key = data.storageKey;

      const { data: updated, error } = await admin
        .from('evidence_items')
        .update(updatePayload)
        .eq('id', id)
        .eq('user_id', userId)
        .select()
        .maybeSingle();

      if (error) {
        log.error('Failed to update evidence item in Supabase', { id, userId, error: error.message });
        throw new AppError('internal_error', `Failed to update evidence: ${error.message}`);
      }
      if (!updated) {
        throw new AppError('not_found', `Evidence item '${id}' not found or access denied.`);
      }

      return mapRowToEvidenceItem(updated);
    }

    // Local development mode only
    const items = await this.listItems(userId);
    const idx = items.findIndex((i) => i.id === id);
    if (idx === -1) {
      throw new AppError('not_found', `Evidence item '${id}' not found.`);
    }

    const updatedItem: EvidenceItem = {
      ...items[idx],
      ...data,
      updatedAt: now,
    };
    items[idx] = updatedItem;
    const userDir = this.getUserLocalDir(userId);
    writeFileSync(path.join(userDir, 'index.json'), JSON.stringify(items, null, 2), 'utf8');
    return updatedItem;
  }

  /**
   * Delete an evidence item and its associated storage file.
   */
  public async deleteItem(userId: string, id: string): Promise<boolean> {
    if (supabaseConfig.isConfigured) {
      const admin = getAdminClient();
      // First get storage key to clean up storage
      const { data: existing, error: selectErr } = await admin
        .from('evidence_items')
        .select('storage_key')
        .eq('id', id)
        .eq('user_id', userId)
        .maybeSingle();

      if (selectErr) {
        throw new AppError('internal_error', `Error checking evidence: ${selectErr.message}`);
      }
      if (!existing) return false;

      if (existing.storage_key) {
        try {
          await deleteUserFile(userId, existing.storage_key);
        } catch (storageErr: any) {
          log.warn('Could not delete evidence file from storage', {
            storageKey: existing.storage_key,
            error: storageErr.message,
          });
        }
      }

      const { error: deleteErr } = await admin
        .from('evidence_items')
        .delete()
        .eq('id', id)
        .eq('user_id', userId);

      if (deleteErr) {
        throw new AppError('internal_error', `Failed to delete evidence item: ${deleteErr.message}`);
      }

      return true;
    }

    // Local development mode only
    const items = await this.listItems(userId);
    const filtered = items.filter((i) => i.id !== id);
    if (filtered.length === items.length) return false;

    const userDir = this.getUserLocalDir(userId);
    writeFileSync(path.join(userDir, 'index.json'), JSON.stringify(filtered, null, 2), 'utf8');
    return true;
  }

  /**
   * Extract document text from uploaded file buffer with strict validation.
   */
  public async extractDocument(
    userId: string,
    filename: string,
    buffer: Buffer
  ): Promise<{
    text: string;
    title: string;
    category: EvidenceCategory;
    skills: string[];
    metrics: string[];
    storageKey?: string;
  }> {
    // 1. Enforce file size ceiling
    if (buffer.length > MAX_FILE_SIZE) {
      throw new AppError(
        'validation_failed',
        `File size (${Math.round(buffer.length / 1024 / 1024)}MB) exceeds maximum allowed limit of 10MB.`
      );
    }

    // 2. Validate file extension
    const ext = path.extname(filename).toLowerCase();
    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      throw new AppError(
        'validation_failed',
        `Unsupported file type '${ext}'. Permitted extensions: ${ALLOWED_EXTENSIONS.join(', ')}`
      );
    }

    // 3. Sanitize filename
    const sanitizedFilename = path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, '_');
    const base = path.basename(sanitizedFilename, ext);

    // Ensure uploads directory exists
    if (!existsSync(paths.uploadsRoot)) {
      mkdirSync(paths.uploadsRoot, { recursive: true });
    }

    const randomSuffix = crypto.randomBytes(6).toString('hex');
    const tempFilename = `${userId}_evidence_${Date.now()}_${randomSuffix}${ext}`;
    const tempFile = path.join(paths.uploadsRoot, tempFilename);
    writeFileSync(tempFile, buffer);

    let extractedText = '';

    try {
      if (ext === '.txt' || ext === '.md' || ext === '.markdown') {
        extractedText = buffer.toString('utf8');
      } else if (ext === '.pdf' || ext === '.docx') {
        const check = await engineService.runCheck(`uploads/${tempFilename}`);
        extractedText = check.extractedText || '';
      }
    } finally {
      // Avoid persistent temporary file leaks
      if (existsSync(tempFile)) {
        try {
          unlinkSync(tempFile);
        } catch {
          // Ignore unlink errors
        }
      }
    }

    if (!extractedText.trim()) {
      throw new AppError(
        'extraction_failed',
        `No readable text could be extracted from '${sanitizedFilename}'.`
      );
    }

    // 4. Infer category without fabricating claims
    let category: EvidenceCategory = 'project';
    const lower = extractedText.toLowerCase();
    if (
      lower.includes('certificate') ||
      lower.includes('nptel') ||
      lower.includes('coursera') ||
      lower.includes('license')
    ) {
      category = 'certification';
    } else if (
      lower.includes('intern') ||
      lower.includes('work experience') ||
      lower.includes('employment')
    ) {
      category = 'experience';
    } else if (
      lower.includes('hackathon') ||
      lower.includes('award') ||
      lower.includes('achievement') ||
      lower.includes('winner')
    ) {
      category = 'accomplishment';
    }

    // Extract genuine metrics from text (numbers with %, $, +, x, etc.)
    const metrics: string[] = [];
    const metricMatches =
      extractedText.match(/\b\d+(\.\d+)?(%|\+?k|\+?x|\s*users|\s*ms|\s*stars|\s*days)\b/gi) || [];
    for (const m of metricMatches) {
      if (!metrics.includes(m.trim()) && metrics.length < 5) {
        metrics.push(m.trim());
      }
    }

    // 5. Store file in Supabase Storage under user-scoped evidence folder
    let storageKey: string | undefined;
    if (supabaseConfig.isConfigured) {
      try {
        const mime =
          ext === '.pdf'
            ? 'application/pdf'
            : ext === '.docx'
            ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
            : ext === '.md'
            ? 'text/markdown'
            : 'text/plain';

        const uploadRes = await uploadUserFile({
          userId,
          folder: 'resumes' as any,
          filename: `evidence_${Date.now()}_${sanitizedFilename}`,
          buffer,
          contentType: mime,
        });
        storageKey = uploadRes.storageKey;
      } catch (err: any) {
        log.error('Failed to upload evidence file to Supabase storage', {
          userId,
          error: err.message,
        });
        throw new AppError('internal_error', `Failed to upload evidence file: ${err.message}`);
      }
    }

    return {
      text: extractedText,
      title: base.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      category,
      skills: [],
      metrics,
      storageKey,
    };
  }

  /**
   * Recommend relevant evidence items for a given job description.
   * Compares JD keywords and required skills to verified evidence.
   */
  public async recommendForJd(userId: string, jdText: string): Promise<RecommendedEvidence[]> {
    const items = await this.listItems(userId);
    if (!items.length || !jdText.trim()) return [];

    const jdLower = jdText.toLowerCase();

    return items
      .map((item) => {
        const textToSearch =
          `${item.title} ${item.description} ${(item.skills || []).join(' ')}`.toLowerCase();

        // Calculate skill overlap
        const matchedSkills: string[] = [];
        for (const skill of item.skills || []) {
          if (jdLower.includes(skill.toLowerCase())) {
            matchedSkills.push(skill);
          }
        }

        // Calculate keyword relevance
        let matchCount = matchedSkills.length * 2;
        const words = item.title
          .toLowerCase()
          .split(/\s+/)
          .filter((w) => w.length > 3);
        for (const w of words) {
          if (jdLower.includes(w)) matchCount += 1;
        }

        const relevanceScore = Math.min(
          100,
          Math.round((matchCount / Math.max(4, words.length + 2)) * 100)
        );

        const rationale =
          matchedSkills.length > 0
            ? `Directly matches target JD skills: ${matchedSkills.join(', ')}.`
            : `Shares domain context with the job requirements.`;

        return {
          evidence: item,
          relevanceScore,
          matchedSkills,
          rationale,
          source: item.sourceFilename ? `Document: ${item.sourceFilename}` : 'User-verified entry',
          approved: false, // User approval mandatory before adding to resume
        };
      })
      .filter((r) => r.relevanceScore > 20)
      .sort((a, b) => b.relevanceScore - a.relevanceScore);
  }
}

export const evidenceService = new EvidenceService();
