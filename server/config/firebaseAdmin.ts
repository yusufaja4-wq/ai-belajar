import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };

const projectId = firebaseConfig?.projectId;

if (!projectId || projectId === 'remixed-project-id') {
  throw new Error('Firebase projectId is missing or holds a placeholder value.');
}

// Initializes Firebase Admin solely with projectId for IAM-free ID token verification
const adminApp = getApps().length ? getApp() : initializeApp({ projectId });

export const adminAuth = getAuth(adminApp);
export const configuredProjectId = projectId;
