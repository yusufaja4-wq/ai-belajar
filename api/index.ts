import { app } from '../server/app.ts';

// Vercel Serverless Function entry point for all /api/* routes.
// Persistent WebSocket (/ws/live-tutor) is intentionally excluded here
// and must run on a stateful server using `server.ts` + `VITE_WS_URL`.
export default app;
