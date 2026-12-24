import fs from 'node:fs';
import path from 'node:path';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

function resolveProjectId(): string {
  const envProjectId = process.env.FIREBASE_PROJECT_ID?.trim();
  if (envProjectId && envProjectId !== 'remixed-project-id') {
    return envProjectId;
  }

  // Load config safely without import assertions for broad Node/Vercel compatibility
  const candidates = [
    path.resolve(import.meta.dirname, '../../firebase-applet-config.json'),
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
  ];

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

// Initializes Firebase Admin solely with projectId for IAM-free ID token verification
const adminApp = getApps().length ? getApp() : initializeApp({ projectId });

export const adminAuth = getAuth(adminApp);
export const configuredProjectId = projectId;
