import type { IncomingMessage } from 'node:http';
import { ENV } from '../config/env.ts';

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
  if (ENV.APP_URL && ENV.APP_URL !== 'MY_APP_URL') {
    try {
      const appUrl = new URL(ENV.APP_URL);
      allowedOrigins.add(`${appUrl.protocol}//${appUrl.host}`.toLowerCase());
    } catch {
      allowedOrigins.add(ENV.APP_URL.replace(/\/$/, '').toLowerCase());
    }
  }

  addNormalizedHost(allowedOrigins, req.headers['x-forwarded-host']);
  addNormalizedHost(allowedOrigins, req.headers.host);

  return allowedOrigins.has(normalizedOrigin);
}
