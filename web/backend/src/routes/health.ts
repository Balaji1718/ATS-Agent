import { Router } from 'express';
import { engineService } from '../services/engine.js';
import { supabaseConfig } from '../env.js';

export const healthRouter = Router();

healthRouter.get('/', (_req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    service: 'ats-resume-agent-web',
  });
});

healthRouter.get('/ready', async (_req, res) => {
  const engineCheck = engineService.checkPrerequisites();
  const ready = engineCheck.pythonExists && engineCheck.bridgeExists;

  res.status(ready ? 200 : 503).json({
    status: ready ? 'ready' : 'degraded',
    timestamp: new Date().toISOString(),
    checks: {
      pythonEngine: engineCheck.pythonExists,
      atsBridge: engineCheck.bridgeExists,
      latexCompiler: engineCheck.latexCompiler,
      supabaseConfigured: supabaseConfig.isConfigured,
      supabaseBucket: supabaseConfig.bucketName,
    },
  });
});
