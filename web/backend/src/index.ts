import http from 'node:http';
import { existsSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';

import { paths, server as serverConfig } from './env.js';
import { errorHandler, notFoundHandler } from './errors.js';
import { log } from './logger.js';
import { healthRouter } from './routes/health.js';
import { configRouter } from './routes/config.js';
import { resumeRouter } from './routes/resume.js';
import { jobsRouter } from './routes/jobs.js';
import { providersRouter } from './routes/providers.js';
import { analysisRouter } from './routes/analysis.js';
import { evidenceRouter } from './routes/evidence.js';
import { researchRouter } from './routes/research.js';

export function createApp(): express.Application {
  const app = express();

  // Basic security headers
  app.use(
    helmet({
      contentSecurityPolicy: false, // Allows flexible local asset handling
      crossOriginEmbedderPolicy: false,
    })
  );

  // Strict CORS policy: permits same-origin requests, localhost dev, and configured FRONTEND_ORIGIN
  app.use((req, res, next) => {
    cors({
      origin: (origin, callback) => {
        // Allow requests with no origin (e.g. curl, server-to-server, mobile apps)
        if (!origin) return callback(null, true);

        // Allow same-origin requests dynamically based on Host header
        try {
          const originHost = new URL(origin).host;
          const reqHost = req.get('host');
          if (reqHost && (originHost === reqHost || originHost === reqHost.split(':')[0])) {
            return callback(null, true);
          }
        } catch {
          // ignore URL parse errors
        }

        if (
          serverConfig.frontendOrigins.includes(origin) ||
          origin.startsWith('http://localhost:') ||
          origin.startsWith('http://127.0.0.1:')
        ) {
          return callback(null, true);
        }
        callback(new Error(`CORS blocked request from unapproved origin: ${origin}`));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
    })(req, res, next);
  });

  // Request ID middleware
  app.use((req, res, next) => {
    const reqId = (req.headers['x-request-id'] as string) || crypto.randomUUID();
    req.requestId = reqId;
    res.setHeader('X-Request-Id', reqId);
    next();
  });

  // Body parsers with limits
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  // General rate limiter (e.g., 200 requests per minute per IP for local safety)
  const limiter = rateLimit({
    windowMs: 60 * 1000,
    max: 200,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: {
        code: 'rate_limited',
        message: 'Too many requests; please slow down.',
      },
    },
  });
  app.use('/api/', limiter);

  // Mount API routers
  app.use('/api/health', healthRouter);
  app.use('/api/config', configRouter);
  app.use('/api/resume', resumeRouter);
  app.use('/api/jobs', jobsRouter);
  app.use('/api/providers', providersRouter);
  app.use('/api/analysis', analysisRouter);
  app.use('/api/evidence', evidenceRouter);
  app.use('/api/research', researchRouter);

  // Serve compiled production frontend if built
  if (serverConfig.serveFrontend && existsSync(paths.frontendDist)) {
    log.info('Serving compiled frontend from', { dist: paths.frontendDist });
    app.use(express.static(paths.frontendDist));

    // Client-side routing fallback for HTML pages
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        return next();
      }
      // If request has a file extension (e.g. missing asset), pass to notFoundHandler
      if (/\.[a-zA-Z0-9]+$/.test(req.path)) {
        return next();
      }
      res.sendFile(path.join(paths.frontendDist, 'index.html'));
    });
  }

  // Error handling
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

export function startServer(): http.Server {
  const app = createApp();
  const server = app.listen(serverConfig.port, serverConfig.host, () => {
    log.info('ATS Local Web Backend started successfully', {
      url: `http://${serverConfig.host}:${serverConfig.port}`,
      host: serverConfig.host,
      port: serverConfig.port,
    });
  });

  const shutdown = () => {
    log.info('Shutting down backend server...');
    server.close(() => {
      log.info('Server closed cleanly.');
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  return server;
}

if (process.env.NODE_ENV !== 'test') {
  startServer();
}
