import { Router } from 'express';
import { z } from 'zod';

import { AppError } from '../errors.js';
import { extractorService } from '../services/extractor.js';

export const jobsRouter = Router();

const ExtractSchema = z.object({
  url: z.string().min(1, 'Job URL is required').url('Invalid URL format'),
});

jobsRouter.post('/extract', async (req, res, next) => {
  try {
    const parseResult = ExtractSchema.safeParse(req.body);
    if (!parseResult.success) {
      throw new AppError(
        'validation_failed',
        parseResult.error.errors.map((e) => e.message).join(', ')
      );
    }

    const { url } = parseResult.data;
    const extracted = await extractorService.extractJob(url);

    res.json({
      ok: true,
      job: extracted,
    });
  } catch (err) {
    next(err);
  }
});
