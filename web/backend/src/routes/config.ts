import { Router } from 'express';

import { ai, extraction, server } from '../env.js';
import { engineService } from '../services/engine.js';
import { providerManager } from '../services/providers/manager.js';

export const configRouter = Router();

configRouter.get('/status', async (_req, res, next) => {
  try {
    let doctorInfo = null;
    try {
      doctorInfo = await engineService.getDoctor();
    } catch (err: any) {
      doctorInfo = { error: err.message };
    }

    const providers = providerManager.getStatusList();

    res.json({
      server: {
        port: server.port,
        host: server.host,
        logLevel: server.logLevel,
      },
      engine: doctorInfo,
      ai: {
        enabledByDefault: ai.enabledByDefault,
        primary: ai.primary,
        fallbackOrder: ai.fallbackOrder,
        providers,
      },
      extraction: {
        enabled: extraction.enabled,
        jinaConfigured: Boolean(extraction.jina.enabled && extraction.jina.apiKey),
        jinaEndpoint: extraction.jina.endpoint,
      },
    });
  } catch (err) {
    next(err);
  }
});
