import express from 'express';
import { securityHeaders } from './middleware/security.ts';
import { apiNotFoundHandler, errorHandler } from './middleware/errorHandler.ts';
import { apiRouter } from './routes/apiRoutes.ts';

/**
 * Pure Express application shared between local/stateful `server.ts`
 * and Vercel Serverless (`api/index.ts`).
 *
 * Intentionally excludes Vite dev middleware, static SPA fallback,
 * `http.createServer`, `server.listen`, and persistent WebSocket servers.
 */
export function createApiApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(securityHeaders);
  app.use(express.json({ limit: '1mb' }));

  app.use('/api', apiRouter);
  app.use('/api/*', apiNotFoundHandler);

  // Global sanitized error handler for API requests
  app.use(errorHandler);

  return app;
}

export const app = createApiApp();
