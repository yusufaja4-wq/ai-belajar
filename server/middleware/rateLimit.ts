import type { NextFunction, Request, Response } from 'express';

interface Bucket {
  count: number;
  resetAt: number;
}

// Note: In-memory buckets work safely in serverless without blocking exit, but reset per cold start.
// For strict global limits across multiple Vercel instances, back this with Upstash Redis / Vercel KV.
export function createRateLimiter(windowMs: number, maxRequests: number) {
  const store = new Map<string, Bucket>();

  // Periodic cleanup to keep memory bounded
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of store.entries()) {
      if (bucket.resetAt <= now) store.delete(key);
    }
  }, Math.max(windowMs, 60_000));
  if (typeof cleanupTimer.unref === 'function') {
    cleanupTimer.unref();
  }

  const MAX_STORE_ENTRIES = 10_000;

  return (req: Request, res: Response, next: NextFunction) => {
    const rawIp = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${rawIp}:${req.baseUrl}`;
    const now = Date.now();

    const current = store.get(key);
    if (!current || current.resetAt <= now) {
      if (store.size >= MAX_STORE_ENTRIES) {
        for (const [k, b] of store.entries()) {
          if (b.resetAt <= now) store.delete(k);
          if (store.size < MAX_STORE_ENTRIES) break;
        }
        if (store.size >= MAX_STORE_ENTRIES) {
          const oldestKey = store.keys().next().value;
          if (typeof oldestKey === 'string') store.delete(oldestKey);
        }
      }
      store.set(key, { count: 1, resetAt: now + windowMs });
      res.setHeader('X-RateLimit-Limit', String(maxRequests));
      res.setHeader('X-RateLimit-Remaining', String(maxRequests - 1));
      next();
      return;
    }

    current.count += 1;
    const remaining = Math.max(0, maxRequests - current.count);
    res.setHeader('X-RateLimit-Limit', String(maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(remaining));

    if (current.count > maxRequests) {
      const retryAfter = Math.ceil((current.resetAt - now) / 1000);
      res.setHeader('Retry-After', String(retryAfter));
      res.status(429).json({
        error: 'Terlalu banyak permintaan. Silakan coba kembali beberapa saat lagi.',
        code: 'RATE_LIMITED',
      });
      return;
    }

    next();
  };
}
