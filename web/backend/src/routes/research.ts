import { Router } from 'express';
import { z } from 'zod';

import { AppError } from '../errors.js';
import { optionalAuth } from '../middleware/auth.js';
import { researchService } from '../services/research.js';

export const researchRouter = Router();

const CompanyResearchSchema = z.object({
  companyName: z.string().min(1, 'Company name is required').max(200),
  roleTitle: z.string().max(200).optional(),
  companyUrl: z.string().url('Invalid company URL').optional().or(z.literal('')),
});

const AtsComparisonSchema = z.object({
  scoreReport: z.record(z.any()).optional(),
  roleTitle: z.string().optional(),
});

// ---------------------------------------------------------------------------
// POST /api/research/company - Research company and role hiring patterns
// ---------------------------------------------------------------------------
researchRouter.post('/company', optionalAuth, async (req, res, next) => {
  try {
    const parse = CompanyResearchSchema.safeParse(req.body);
    if (!parse.success) {
      throw new AppError(
        'validation_failed',
        parse.error.errors.map((e) => e.message).join(', ')
      );
    }

    const { companyName, roleTitle, companyUrl } = parse.data;
    const result = await researchService.researchCompany(companyName, roleTitle, companyUrl || undefined);
    res.json({ ok: true, research: result });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// POST /api/research/ats-comparison - Genuine ATS methodology comparison
// ---------------------------------------------------------------------------
researchRouter.post('/ats-comparison', optionalAuth, (req, res, next) => {
  try {
    const parse = AtsComparisonSchema.safeParse(req.body);
    const scoreReport = parse.success ? parse.data.scoreReport : undefined;
    const comparison = researchService.getAtsComparison(scoreReport);
    res.json({ ok: true, comparison });
  } catch (err) {
    next(err);
  }
});
