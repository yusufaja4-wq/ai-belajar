import type { ChatSourceCitation } from './chatTypes.ts';

export type TutorTeachingMode =
  | 'explain'
  | 'discussion'
  | 'question'
  | 'exam'
  | 'socratic'
  | 'revision';

export type TutorLanguage = 'id' | 'ar' | 'en';

export type TutorVoiceName = 'Charon' | 'Zephyr' | 'Kore' | 'Puck';

export type TutorSessionStatus = 'active' | 'ended' | 'evaluated';

export interface TutorTranscriptTurn {
  id: string;
  role: 'user' | 'professor';
  text: string;
  timestamp: string;
  interrupted?: boolean;
  citations?: ChatSourceCitation[];
}

export interface TutorEvaluationResult {
  evaluatedAt: string;
  model: string;
  hasSufficientData: boolean;
  masteryScore: number | null; // 0-100, null if insufficient dialogue
  understandingLevel: 'Pemula' | 'Dasar' | 'Menengah' | 'Baik' | 'Sangat Baik' | 'Belum Cukup Data';
  summary: string;
  strengths: string[];
  correctAnswers: string[];
  misconceptions: string[];
  conceptsToReview: string[];
  nextRecommendations: string[];
  rationale: string;
}

export interface TutorSessionRecord {
  id: string;
  uid: string;
  title: string;
  topic: string;
  mode: TutorTeachingMode;
  language: TutorLanguage;
  voiceName: TutorVoiceName;
  documentIds: string[];
  documentTitles: string[];
  focusChapter?: string | null;
  focusPage?: number | null;
  status: TutorSessionStatus;
  startedAt: string;
  endedAt: string | null;
  durationSeconds: number;
  interruptionCount: number;
  turns: TutorTranscriptTurn[];
  citations: ChatSourceCitation[];
  evaluation: TutorEvaluationResult | null;
  updatedAt: string;
}

export interface TutorSessionSummary {
  id: string;
  title: string;
  topic: string;
  mode: TutorTeachingMode;
  language: TutorLanguage;
  voiceName: TutorVoiceName;
  documentIds: string[];
  documentTitles: string[];
  status: TutorSessionStatus;
  startedAt: string;
  endedAt: string | null;
  durationSeconds: number;
  turnCount: number;
  masteryScore: number | null;
  understandingLevel: string | null;
  updatedAt: string;
}

export const TUTOR_MODE_LABELS: Record<TutorTeachingMode, { label: string; shortDesc: string }> = {
  explain: {
    label: 'Explain Mode',
    shortDesc: 'Menjelaskan materi secara sistematis dan bertahap',
  },
  discussion: {
    label: 'Discussion Mode',
    shortDesc: 'Diskusi interaktif dua arah seperti seminar privat',
  },
  question: {
    label: 'Question Mode',
    shortDesc: 'Latihan tanya-jawab untuk menguji pemahaman',
  },
  exam: {
    label: 'Exam Mode',
    shortDesc: 'Simulasi ujian lisan dengan penilaian terstruktur',
  },
  socratic: {
    label: 'Socratic Mode',
    shortDesc: 'Pertanyaan bertahap agar Anda menemukan jawabannya sendiri',
  },
  revision: {
    label: 'Revision Mode',
    shortDesc: 'Mengulang inti materi & memperkuat bagian yang belum dikuasai',
  },
};

export const TUTOR_VOICES: Array<{
  id: TutorVoiceName;
  label: string;
  desc: string;
}> = [
  { id: 'Charon', label: 'Prof. Charon', desc: 'Hangat, berwibawa, tenang' },
  { id: 'Zephyr', label: 'Prof. Zephyr', desc: 'Jernih, ramah, komunikatif' },
  { id: 'Kore', label: 'Prof. Kore', desc: 'Lembut, artikulatif, sabar' },
  { id: 'Puck', label: 'Prof. Puck', desc: 'Energik, ekspresif, dinamis' },
];
