import { Router } from 'express';
import { z } from 'zod';

import { AppError } from '../errors.js';
import { requireAuth } from '../middleware/auth.js';
import { evidenceService, type EvidenceCategory } from '../services/evidence.js';

export const evidenceRouter = Router();

// Enforce authentication across all evidence library endpoints
evidenceRouter.use(requireAuth);

const CATEGORIES: [EvidenceCategory, ...EvidenceCategory[]] = [
  'project',
  'skill',
  'experience',
  'certification',
  'accomplishment',
];

const CreateEvidenceSchema = z.object({
  title: z.string().min(1, 'Title is required').max(200),
  category: z.enum(CATEGORIES),
  description: z.string().min(5, 'Description must be at least 5 characters').max(5000),
  skills: z.array(z.string()).default([]),
  metrics: z.array(z.string()).default([]),
  sourceFilename: z.string().optional(),
  storageKey: z.string().optional(),
});

const UpdateEvidenceSchema = CreateEvidenceSchema.partial();

const ExtractDocSchema = z.object({
  filename: z.string().min(1),
  contentBase64: z.string().min(1),
});

const RecommendSchema = z.object({
  jdText: z.string().min(10, 'Job description must be at least 10 characters.'),
});

function getEffectiveUserId(req: any): string {
  if (!req.user?.id) {
    throw new AppError('unauthorized', 'Authentication required for Evidence Library');
  }
  return req.user.id;
}

// ---------------------------------------------------------------------------
// GET /api/evidence - List user's evidence items
// ---------------------------------------------------------------------------
evidenceRouter.get('/', async (req, res, next) => {
  try {
    const userId = getEffectiveUserId(req);
    const items = await evidenceService.listItems(userId);
    res.json({ ok: true, items });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// POST /api/evidence - Create a new evidence item
// ---------------------------------------------------------------------------
evidenceRouter.post('/', async (req, res, next) => {
  try {
    const userId = getEffectiveUserId(req);
    const parse = CreateEvidenceSchema.safeParse(req.body);
    if (!parse.success) {
      throw new AppError(
        'validation_failed',
        parse.error.errors.map((e) => e.message).join(', ')
      );
    }

    const created = await evidenceService.createItem(userId, parse.data);
    res.status(201).json({ ok: true, evidence: created });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// PUT /api/evidence/:id - Update an evidence item
// ---------------------------------------------------------------------------
evidenceRouter.put('/:id', async (req, res, next) => {
  try {
    const userId = getEffectiveUserId(req);
    const { id } = req.params;
    const parse = UpdateEvidenceSchema.safeParse(req.body);
    if (!parse.success) {
      throw new AppError(
        'validation_failed',
        parse.error.errors.map((e) => e.message).join(', ')
      );
    }

    const updated = await evidenceService.updateItem(userId, id, parse.data);
    res.json({ ok: true, evidence: updated });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// DELETE /api/evidence/:id - Delete an evidence item
// ---------------------------------------------------------------------------
evidenceRouter.delete('/:id', async (req, res, next) => {
  try {
    const userId = getEffectiveUserId(req);
    const { id } = req.params;
    const deleted = await evidenceService.deleteItem(userId, id);
    if (!deleted) {
      throw new AppError('not_found', `Evidence item '${id}' not found.`);
    }
    res.json({ ok: true, id });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// POST /api/evidence/extract - Upload & extract evidence document
// ---------------------------------------------------------------------------
evidenceRouter.post('/extract', async (req, res, next) => {
  try {
    const userId = getEffectiveUserId(req);
    const parse = ExtractDocSchema.safeParse(req.body);
    if (!parse.success) {
      throw new AppError('validation_failed', 'Filename and contentBase64 are required.');
    }

    const { filename, contentBase64 } = parse.data;
    const buffer = Buffer.from(contentBase64, 'base64');

    const result = await evidenceService.extractDocument(userId, filename, buffer);
    res.json({ ok: true, extracted: result });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// POST /api/evidence/recommend - Recommend relevant evidence for target JD
// ---------------------------------------------------------------------------
evidenceRouter.post('/recommend', async (req, res, next) => {
  try {
    const userId = getEffectiveUserId(req);
    const parse = RecommendSchema.safeParse(req.body);
    if (!parse.success) {
      throw new AppError('validation_failed', 'Job description must be provided.');
    }

    const recommendations = await evidenceService.recommendForJd(userId, parse.data.jdText);
    res.json({ ok: true, recommendations });
  } catch (err) {
    next(err);
  }
});
