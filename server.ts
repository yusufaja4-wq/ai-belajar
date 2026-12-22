import express from 'express';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { ENV } from './server/config/env.ts';
import { securityHeaders } from './server/middleware/security.ts';
import { apiNotFoundHandler, errorHandler } from './server/middleware/errorHandler.ts';
import { apiRouter } from './server/routes/apiRoutes.ts';
import { attachLiveTutorWebSocket } from './server/services/liveTutorWsServer.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();

  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(securityHeaders);
  app.use(express.json({ limit: '1mb' }));

  // Mount API routes
  app.use('/api', apiRouter);
  app.use('/api/*', apiNotFoundHandler);

  if (!ENV.IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.resolve(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  // Global sanitized error handler
  app.use(errorHandler);

  const server = http.createServer(app);
  attachLiveTutorWebSocket(server);

  server.listen(ENV.PORT, '0.0.0.0', () => {
    console.log(`AI STUDY MASTER server running on http://0.0.0.0:${ENV.PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
