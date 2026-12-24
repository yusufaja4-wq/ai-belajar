import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface DecodedIdToken {
  uid: string;
  sub: string;
  aud: string;
  iss: string;
  exp: number;
  iat: number;
  auth_time: number;
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
  firebase?: Record<string, unknown>;
}

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const DEFAULT_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour fallback
const MIN_REFRESH_COOLDOWN_MS = 30 * 1000; // prevent cert-fetch flooding on bogus kids
const CLOCK_SKEW_SECONDS = 60;

function resolveProjectId(): string {
  const envProjectId = process.env.FIREBASE_PROJECT_ID?.trim();
  if (envProjectId && envProjectId !== 'remixed-project-id') {
    return envProjectId;
  }

  // Load config safely without import assertions for broad Node/Vercel compatibility
  const candidates: string[] = [];
  if (typeof import.meta !== 'undefined' && typeof import.meta.dirname === 'string') {
    candidates.push(path.resolve(import.meta.dirname, '../../firebase-applet-config.json'));
  }
  candidates.push(path.resolve(process.cwd(), 'firebase-applet-config.json'));

  for (const filePath of candidates) {
    try {
      if (!fs.existsSync(filePath)) continue;
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as { projectId?: string };
      const pid = parsed.projectId?.trim();
      if (pid && pid !== 'remixed-project-id') {
        return pid;
      }
    } catch {
      // Try next candidate
    }
  }

  throw new Error(
    'Firebase projectId is missing or holds a placeholder value. Set FIREBASE_PROJECT_ID in environment variables.'
  );
}

const projectId = resolveProjectId();

let cachedCerts: Record<string, string> = {};
let certsExpiresAt = 0;
let lastFetchAttemptAt = 0;

function parseMaxAgeMs(cacheControl: string | null): number {
  if (!cacheControl) return DEFAULT_CACHE_TTL_MS;
  const match = cacheControl.match(/max-age=(\d+)/i);
  if (!match) return DEFAULT_CACHE_TTL_MS;
  const seconds = Number.parseInt(match[1], 10);
  if (!Number.isFinite(seconds) || seconds <= 0) return DEFAULT_CACHE_TTL_MS;
  return Math.min(seconds * 1000, 24 * 60 * 60 * 1000);
}

async function fetchGooglePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && certsExpiresAt > now && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }
  if (forceRefresh && now - lastFetchAttemptAt < MIN_REFRESH_COOLDOWN_MS && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }

  lastFetchAttemptAt = now;
  const res = await fetch(GOOGLE_CERTS_URL, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch Firebase public keys (${res.status}).`);
  }

  const data = (await res.json()) as Record<string, unknown>;
  const validCerts: Record<string, string> = {};
  for (const [kid, cert] of Object.entries(data)) {
    if (typeof kid === 'string' && typeof cert === 'string' && cert.includes('BEGIN CERTIFICATE')) {
      validCerts[kid] = cert;
    }
  }

  if (Object.keys(validCerts).length === 0) {
    throw new Error('No valid Firebase public certificates returned.');
  }

  cachedCerts = validCerts;
  certsExpiresAt = now + parseMaxAgeMs(res.headers.get('cache-control'));
  return cachedCerts;
}

function decodeBase64UrlJson<T>(segment: string): T {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const raw = Buffer.from(padded, 'base64').toString('utf8');
  return JSON.parse(raw) as T;
}

function decodeBase64UrlBuffer(segment: string): Buffer {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  return Buffer.from(padded, 'base64');
}

/**
 * Pure Node.js (`node:crypto`) Firebase ID Token verifier.
 * Avoids `firebase-admin` -> `jwks-rsa` -> `jose` (ERR_REQUIRE_ESM) crashes on Vercel nodejs26.x
 * while strictly enforcing RS256 signature verification and all Firebase JWT claims without IAM.
 */
async function verifyIdToken(idToken: string): Promise<DecodedIdToken> {
  if (typeof idToken !== 'string' || idToken.length === 0 || idToken.length > 4096) {
    throw new Error('Invalid Firebase ID token format.');
  }

  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed Firebase ID token.');
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  if (!headerB64 || !payloadB64 || !signatureB64) {
    throw new Error('Malformed Firebase ID token segments.');
  }

  let header: { alg?: unknown; kid?: unknown };
  let payload: Record<string, unknown>;
  try {
    header = decodeBase64UrlJson<{ alg?: unknown; kid?: unknown }>(headerB64);
    payload = decodeBase64UrlJson<Record<string, unknown>>(payloadB64);
  } catch {
    throw new Error('Unable to parse Firebase ID token.');
  }

  if (header.alg !== 'RS256') {
    throw new Error('Unsupported token algorithm.');
  }
  if (typeof header.kid !== 'string' || header.kid.length === 0 || header.kid.length > 128) {
    throw new Error('Missing or invalid token key ID.');
  }

  let certs = await fetchGooglePublicCerts(false);
  let certPem = Object.prototype.hasOwnProperty.call(certs, header.kid) ? certs[header.kid] : undefined;
  if (!certPem) {
    // Key may have rotated; attempt a single cooldown-guarded refresh
    certs = await fetchGooglePublicCerts(true);
    certPem = Object.prototype.hasOwnProperty.call(certs, header.kid) ? certs[header.kid] : undefined;
  }
  if (!certPem) {
    throw new Error('Unknown Firebase signing key.');
  }

  const publicKey = crypto.createPublicKey(certPem);
  const signature = decodeBase64UrlBuffer(signatureB64);
  const signedData = Buffer.from(`${headerB64}.${payloadB64}`, 'utf8');
  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(signedData);
  verifier.end();

  if (!verifier.verify(publicKey, signature)) {
    throw new Error('Invalid Firebase ID token signature.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${projectId}`;

  const exp = typeof payload.exp === 'number' ? payload.exp : Number.NaN;
  const iat = typeof payload.iat === 'number' ? payload.iat : Number.NaN;
  const authTime = typeof payload.auth_time === 'number' ? payload.auth_time : Number.NaN;
  const aud = payload.aud;
  const iss = payload.iss;
  const sub = payload.sub;

  if (!Number.isFinite(exp) || exp <= nowSec) {
    throw new Error('Firebase ID token has expired.');
  }
  if (!Number.isFinite(iat) || iat > nowSec + CLOCK_SKEW_SECONDS) {
    throw new Error('Firebase ID token issued-at time is invalid.');
  }
  if (!Number.isFinite(authTime) || authTime > nowSec + CLOCK_SKEW_SECONDS) {
    throw new Error('Firebase ID token auth_time is invalid.');
  }
  if (aud !== projectId) {
    throw new Error('Firebase ID token audience mismatch.');
  }
  if (iss !== expectedIssuer) {
    throw new Error('Firebase ID token issuer mismatch.');
  }
  if (typeof sub !== 'string' || sub.length === 0 || sub.length > 128) {
    throw new Error('Firebase ID token subject (uid) is invalid.');
  }

  return {
    uid: sub,
    sub,
    aud,
    iss,
    exp,
    iat,
    auth_time: authTime,
    email: typeof payload.email === 'string' ? payload.email : undefined,
    email_verified: typeof payload.email_verified === 'boolean' ? payload.email_verified : undefined,
    name: typeof payload.name === 'string' ? payload.name : undefined,
    picture: typeof payload.picture === 'string' ? payload.picture : undefined,
    firebase:
      payload.firebase && typeof payload.firebase === 'object'
        ? (payload.firebase as Record<string, unknown>)
        : undefined,
  };
}

export const adminAuth = {
  verifyIdToken,
};

export const configuredProjectId = projectId;
