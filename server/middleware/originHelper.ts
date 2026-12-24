import type { IncomingMessage } from 'node:http';
import { ENV } from '../config/env.ts';

function addNormalizedOrigin(allowed: Set<string>, rawUrl: string | undefined): void {
  const trimmed = rawUrl?.trim();
  if (!trimmed || trimmed === 'MY_APP_URL') return;
  try {
    const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(candidate);
    allowed.add(`${parsed.protocol}//${parsed.host}`.toLowerCase());
  } catch {
    allowed.add(trimmed.replace(/\/$/, '').toLowerCase());
  }
}

function addNormalizedHost(allowed: Set<string>, rawValue: string | string[] | undefined): void {
  if (!rawValue) return;
  const list = Array.isArray(rawValue) ? rawValue : [rawValue];
  for (const entry of list) {
    for (const part of entry.split(',')) {
      const host = part.trim().toLowerCase();
      if (!host) continue;
      allowed.add(`https://${host}`);
      allowed.add(`http://${host}`);
    }
  }
}

export function isAllowedOrigin(origin: string | undefined, req: Pick<IncomingMessage, 'headers'>): boolean {
  if (!origin) return true;

  let normalizedOrigin: string;
  try {
    const parsed = new URL(origin);
    normalizedOrigin = `${parsed.protocol}//${parsed.host}`.toLowerCase();
  } catch {
    return false;
  }

  const allowedOrigins = new Set<string>();

  // Explicit primary app URL (e.g. production domain or Vercel production URL)
  addNormalizedOrigin(allowedOrigins, ENV.APP_URL);

  // Automatic Vercel deployment hostnames for THIS project/deployment only (no wildcard *.vercel.app)
  addNormalizedOrigin(allowedOrigins, process.env.VERCEL_URL);
  addNormalizedOrigin(allowedOrigins, process.env.VERCEL_PROJECT_PRODUCTION_URL);

  // Optional comma-separated extra allowlisted origins (e.g. frontend Vercel URL on a separate WS host)
  if (process.env.ALLOWED_ORIGINS) {
    for (const entry of process.env.ALLOWED_ORIGINS.split(',')) {
      addNormalizedOrigin(allowedOrigins, entry);
    }
  }

  // Same-origin proxy headers
  addNormalizedHost(allowedOrigins, req.headers['x-forwarded-host']);
  addNormalizedHost(allowedOrigins, req.headers.host);

  return allowedOrigins.has(normalizedOrigin);
}
