import { Router } from 'express';

import { type ProviderId, PROVIDER_IDS } from '../env.js';
import { AppError } from '../errors.js';
import { providerManager } from '../services/providers/manager.js';

export const providersRouter = Router();

providersRouter.get('/', (_req, res) => {
  res.json({
    providers: providerManager.getStatusList(),
  });
});

providersRouter.post('/:provider/test', async (req, res, next) => {
  try {
    const providerId = req.params.provider as ProviderId;
    if (!PROVIDER_IDS.includes(providerId)) {
      throw new AppError(
        'bad_request',
        `Unknown provider '${req.params.provider}'. Allowed: ${PROVIDER_IDS.join(', ')}`
      );
    }

    const result = await providerManager.testProvider(providerId);
    res.json(result);
  } catch (err) {
    next(err);
  }
});
