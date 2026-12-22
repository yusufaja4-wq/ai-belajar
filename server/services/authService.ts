import type { VerifiedUser } from '../middleware/auth.ts';
import { ENV } from '../config/env.ts';

export function buildSessionPayload(user: VerifiedUser) {
  return {
    authenticated: true,
    user: {
      uid: user.uid,
      email: user.email,
      emailVerified: user.emailVerified,
      name: user.name,
      authTime: new Date(user.authTime * 1000).toISOString(),
    },
    capabilities: {
      databaseConnected: true,
      authEnforced: true,
      aiStageReady: ENV.GEMINI_CONFIGURED,
      stage: 2,
    },
  };
}

export function buildAiReadinessStatus() {
  return {
    stage: 2,
    aiIntegrationEnabled: false,
    geminiKeyConfiguredOnServer: ENV.GEMINI_CONFIGURED,
    plannedStage3Modules: [
      'Live AI Tutor (Suara Real-Time)',
      'Analisis Materi Otomatis',
      'AI Study Chat Context-Aware',
      'Arabic Academic Assistant Otomatis',
      'Generator Mind Map, Flashcard & Quiz',
    ],
  };
}
