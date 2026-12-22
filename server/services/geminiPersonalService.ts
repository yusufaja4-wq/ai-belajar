import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { getOrderedModels, markModelRateLimited } from './aiModelState.ts';
import { buildGroundedDocContext } from './geminiLearningService.ts';
import { isCardDueToday, isCardOverdue } from './sm2Service.ts';
import {
  collectRealLearningSignals,
  listCalendarEvents,
  listStudyGoals,
  loadPersonalProfile,
  todayDateStr,
} from './personalStorageService.ts';
import type {
  DailyAssistantBrief,
  LearningPathResult,
  StudyPlanResult,
  WeaknessReport,
} from './personalTypes.ts';

const MODEL_CANDIDATES = ['gemini-helium', 'gemini-3.5-flash-lite'] as const;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('Layanan AI belum terkonfigurasi di server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function isQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /429|RESOURCE_EXHAUSTED|quota|rate limit/i.test(msg);
}

function getActiveCandidates(): string[] {
  return getOrderedModels(MODEL_CANDIDATES);
}

async function runStructuredJson<T>(
  systemInstruction: string,
  prompt: string,
  schema: Record<string, unknown>
): Promise<{ data: T; model: string }> {
  const ai = getAiClient();
  let lastErr: unknown = null;

  for (const model of getActiveCandidates()) {
    try {
      const interaction = await ai.interactions.create({
        model,
        system_instruction: systemInstruction,
        input: prompt,
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema,
        },
        store: false,
      });

      const raw = interaction.output_text?.trim() || '{}';
      const parsed = JSON.parse(raw) as T;
      return { data: parsed, model };
    } catch (err) {
      lastErr = err;
      if (isQuotaError(err)) {
        markModelRateLimited(model, err);
        continue;
      }
      throw err;
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error('Gagal memanggil layanan AI.');
}

// ---- 1. AI Study Planner (Daily, Weekly, Monthly, Adaptive Adjustments) ----

const PLAN_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    dailyPlan: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          dayLabel: { type: 'string' },
          timeSlot: { type: 'string' },
          subject: { type: 'string' },
          topic: { type: 'string' },
          activityType: { type: 'string' },
          durationMinutes: { type: 'integer' },
          priority: { type: 'string' },
          notes: { type: 'string' },
        },
        required: ['dayLabel', 'timeSlot', 'subject', 'topic', 'activityType', 'durationMinutes', 'priority', 'notes'],
      },
    },
    weeklyPlan: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          dayLabel: { type: 'string' },
          timeSlot: { type: 'string' },
          subject: { type: 'string' },
          topic: { type: 'string' },
          activityType: { type: 'string' },
          durationMinutes: { type: 'integer' },
          priority: { type: 'string' },
          notes: { type: 'string' },
        },
        required: ['dayLabel', 'timeSlot', 'subject', 'topic', 'activityType', 'durationMinutes', 'priority', 'notes'],
      },
    },
    monthlyPlan: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          week: { type: 'string' },
          focus: { type: 'string' },
          milestone: { type: 'string' },
          reviewTask: { type: 'string' },
        },
        required: ['week', 'focus', 'milestone', 'reviewTask'],
      },
    },
    adaptiveAdjustments: { type: 'array', items: { type: 'string' } },
    reviewSchedule: { type: 'array', items: { type: 'string' } },
  },
  required: ['summary', 'dailyPlan', 'weeklyPlan', 'monthlyPlan', 'adaptiveAdjustments', 'reviewSchedule'],
};

export async function generateAiStudyPlan(params: {
  uid: string;
  focusNotes?: string;
}): Promise<StudyPlanResult> {
  const profile = loadPersonalProfile(params.uid);
  const goals = listStudyGoals(params.uid).filter((g) => g.status === 'active');
  const signals = collectRealLearningSignals(params.uid);
  const dueCards = signals.cards.filter((c) => isCardDueToday(c.sm2)).length;

  const context = {
    profile: {
      subjects: profile.subjects,
      skillLevel: profile.skillLevel,
      dailyStudyMinutes: profile.dailyStudyMinutes,
      weeklyTargetSessions: profile.weeklyTargetSessions,
      preferredTime: profile.preferredTime,
      learningStyle: profile.learningStyle,
      targetGoals: profile.targetGoals,
    },
    activeGoals: goals.map((g) => ({
      title: g.title,
      subject: g.subject,
      progress: `${g.currentValue}/${g.targetValue} ${g.unit}`,
      deadline: g.deadline,
    })),
    uploadedDocuments: signals.docs.slice(0, 10).map((d) => d.title),
    weakTopicsDetected: signals.rawWeakTopics.slice(0, 5),
    dueFlashcardsSM2: dueCards,
    extraFocus: params.focusNotes || '',
  };

  const sys = `Anda adalah Manajer Pembelajaran Pribadi & Profesor Akademik.
Buat jadwal belajar harian (3–4 blok untuk hari ini), mingguan (7 hari, masing-masing 1 blok realistis), dan rencana bulanan (4 pekan) berdasarkan DATA NYATA pengguna.
Aturan:
- activityType wajib salah satu dari: study, review, quiz, exam, deadline, reading.
- priority wajib salah satu dari: low, medium, high.
- Sertakan review flashcard SM-2 bila dueFlashcardsSM2 > 0.
- Prioritaskan weakTopicsDetected dan target yang mendekati deadline.
- Sesuaikan jam belajar dengan preferredTime (${profile.preferredTime}) dan durasi total mendekati ${profile.dailyStudyMinutes} menit/hari.`;

  const { data, model } = await runStructuredJson<Omit<StudyPlanResult, 'id' | 'uid' | 'model' | 'createdAt'>>(
    sys,
    `Data nyata pembelajaran pengguna:\n${JSON.stringify(context, null, 2)}`,
    PLAN_SCHEMA
  );

  const validTypes = ['study', 'review', 'quiz', 'exam', 'deadline', 'reading'];
  const validPrio = ['low', 'medium', 'high'];

  const sanitizeBlocks = (arr: StudyPlanResult['dailyPlan']) =>
    (arr || []).slice(0, 10).map((b) => ({
      ...b,
      activityType: (validTypes.includes(b.activityType) ? b.activityType : 'study') as StudyPlanResult['dailyPlan'][number]['activityType'],
      priority: (validPrio.includes(b.priority) ? b.priority : 'medium') as StudyPlanResult['dailyPlan'][number]['priority'],
      durationMinutes: Math.max(10, Math.min(240, Math.round(b.durationMinutes || 30))),
    }));

  return {
    id: `plan_${crypto.randomBytes(4).toString('hex')}`,
    uid: params.uid,
    summary: data.summary || '',
    dailyPlan: sanitizeBlocks(data.dailyPlan),
    weeklyPlan: sanitizeBlocks(data.weeklyPlan),
    monthlyPlan: (data.monthlyPlan || []).slice(0, 4),
    adaptiveAdjustments: (data.adaptiveAdjustments || []).slice(0, 5),
    reviewSchedule: (data.reviewSchedule || []).slice(0, 5),
    model,
    createdAt: new Date().toISOString(),
  };
}

// ---- 2. AI Learning Path Generator ----

const PATH_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    rationale: { type: 'string' },
    stages: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          order: { type: 'integer' },
          title: { type: 'string' },
          description: { type: 'string' },
          prerequisites: { type: 'array', items: { type: 'string' } },
          difficulty: { type: 'string' },
          targetOutcome: { type: 'string' },
          estimatedMinutes: { type: 'integer' },
          evaluationChecklist: { type: 'array', items: { type: 'string' } },
        },
        required: [
          'order',
          'title',
          'description',
          'prerequisites',
          'difficulty',
          'targetOutcome',
          'estimatedMinutes',
          'evaluationChecklist',
        ],
      },
    },
  },
  required: ['title', 'rationale', 'stages'],
};

export async function generateAiLearningPath(params: {
  uid: string;
  subject: string;
  targetLevel: string;
  docId?: string | null;
}): Promise<LearningPathResult> {
  const profile = loadPersonalProfile(params.uid);
  const signals = collectRealLearningSignals(params.uid);

  let docSnippet = '';
  if (params.docId) {
    try {
      const ctx = buildGroundedDocContext(params.uid, params.docId, null, null, 7000);
      docSnippet = `\nRINGKASAN DOKUMEN "${ctx.documentTitle}":\n${ctx.contextText.slice(0, 6000)}`;
    } catch {
      docSnippet = '';
    }
  }

  const sys = `Anda adalah Arsitek Kurikulum Akademik & Dosen AI.
Rancang jalur belajar bertahap (5–7 tahap terurut) dari kemampuan saat ini (${profile.skillLevel}) menuju target pengguna.
Tentukan urutan materi logis, prasyarat, tingkat kesulitan (easy/medium/hard/expert), estimasi menit, target capaian, dan checklist evaluasi tiap tahap.`;

  const prompt = `Mata pelajaran/topik: ${params.subject}
Target penguasaan: ${params.targetLevel}
Gaya belajar: ${profile.learningStyle}, durasi harian: ${profile.dailyStudyMinutes} menit
Kelemahan terdeteksi: ${JSON.stringify(signals.rawWeakTopics.map((w) => w.topic))}
${docSnippet}`;

  interface RawPath {
    title: string;
    rationale: string;
    stages: Array<{
      order: number;
      title: string;
      description: string;
      prerequisites: string[];
      difficulty: string;
      targetOutcome: string;
      estimatedMinutes: number;
      evaluationChecklist: string[];
    }>;
  }

  const { data, model } = await runStructuredJson<RawPath>(sys, prompt, PATH_SCHEMA);
  const validDiff = ['easy', 'medium', 'hard', 'expert'];
  const now = new Date().toISOString();

  return {
    id: `lp_${crypto.randomBytes(4).toString('hex')}`,
    uid: params.uid,
    title: data.title || `Jalur Belajar ${params.subject}`,
    subject: params.subject,
    currentLevel: profile.skillLevel,
    targetLevel: params.targetLevel,
    rationale: data.rationale || '',
    stages: (data.stages || []).slice(0, 8).map((s, idx) => ({
      order: idx + 1,
      title: s.title,
      description: s.description,
      prerequisites: s.prerequisites || [],
      difficulty: (validDiff.includes(s.difficulty) ? s.difficulty : 'medium') as LearningPathResult['stages'][number]['difficulty'],
      targetOutcome: s.targetOutcome,
      estimatedMinutes: Math.max(15, Math.min(360, Math.round(s.estimatedMinutes || 45))),
      evaluationChecklist: (s.evaluationChecklist || []).slice(0, 5),
      completed: false,
      docId: params.docId ?? null,
    })),
    model,
    createdAt: now,
    updatedAt: now,
  };
}

// ---- 3. AI Weakness Detector & Adaptive Learning Engine ----

const WEAKNESS_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    adaptiveRecommendations: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          topic: { type: 'string' },
          status: { type: 'string' },
          evidence: { type: 'string' },
          recommendedAction: { type: 'string' },
          simpleExplanation: { type: 'string' },
          example: { type: 'string' },
          extraPractice: { type: 'string' },
          nextChallenge: { type: 'string' },
        },
        required: [
          'topic',
          'status',
          'evidence',
          'recommendedAction',
          'simpleExplanation',
          'example',
          'extraPractice',
          'nextChallenge',
        ],
      },
    },
  },
  required: ['summary', 'adaptiveRecommendations'],
};

export async function generateAdaptiveWeaknessReport(uid: string): Promise<WeaknessReport> {
  const signals = collectRealLearningSignals(uid);
  const now = new Date().toISOString();

  if (signals.rawWeakTopics.length === 0 && signals.rawMasteredTopics.length === 0) {
    return {
      uid,
      generatedAt: now,
      model: 'deterministic',
      sourceSignalsCount: signals.sourceSignalsCount,
      rawWeakTopics: [],
      rawMasteredTopics: [],
      adaptiveRecommendations: [],
      summary:
        'Belum cukup data evaluasi (kuis/ujian, lapse flashcard SM-2, atau sesi Live AI Tutor) untuk mendeteksi kelemahan atau penguasaan topik secara objektif.',
      hasSufficientData: false,
    };
  }

  const sys = `Anda adalah Profesor Spesialis Pembelajaran Adaptif.
Analisis HANYA data nyata kelemahan & penguasaan yang diberikan (JANGAN mengarang nilai/riwayat palsu).
Aturan adaptif:
- Untuk status "weak": berikan simpleExplanation yang sangat mudah dipahami, example konkret, extraPractice terukur, dan recommendedAction.
- Untuk status "mastered": berikan nextChallenge yang lebih menantang & materi lanjutan agar kemampuan terus naik.
- Untuk status "developing": berikan jembatan konsep dan latihan menengah.`;

  const prompt = `Data nyata dari aplikasi pengguna:
Topik Lemah (dari kuis salah, lapse SM-2, atau evaluasi Tutor):
${JSON.stringify(signals.rawWeakTopics, null, 2)}

Topik Dikuasai:
${JSON.stringify(signals.rawMasteredTopics, null, 2)}`;

  interface RawWeakness {
    summary: string;
    adaptiveRecommendations: WeaknessReport['adaptiveRecommendations'];
  }

  const { data, model } = await runStructuredJson<RawWeakness>(sys, prompt, WEAKNESS_SCHEMA);
  const validStatus = ['weak', 'developing', 'mastered'];

  return {
    uid,
    generatedAt: now,
    model,
    sourceSignalsCount: signals.sourceSignalsCount,
    rawWeakTopics: signals.rawWeakTopics,
    rawMasteredTopics: signals.rawMasteredTopics,
    adaptiveRecommendations: (data.adaptiveRecommendations || []).slice(0, 8).map((item) => ({
      ...item,
      status: (validStatus.includes(item.status) ? item.status : 'developing') as WeaknessReport['adaptiveRecommendations'][number]['status'],
    })),
    summary: data.summary || '',
    hasSufficientData: true,
  };
}

// ---- 4. AI Daily Study Assistant ----

const DAILY_SCHEMA = {
  type: 'object',
  properties: {
    greeting: { type: 'string' },
    agendaSummary: { type: 'string' },
    goalReminders: { type: 'array', items: { type: 'string' } },
    suggestedMaterial: { type: 'string' },
    dailyQuestion: { type: 'string' },
    dailyQuestionHint: { type: 'string' },
    dailyEvaluation: { type: 'string' },
    encouragement: { type: 'string' },
  },
  required: [
    'greeting',
    'agendaSummary',
    'goalReminders',
    'suggestedMaterial',
    'dailyQuestion',
    'dailyQuestionHint',
    'dailyEvaluation',
    'encouragement',
  ],
};

export async function generateDailyAssistantBrief(uid: string): Promise<DailyAssistantBrief> {
  const today = todayDateStr();
  const profile = loadPersonalProfile(uid);
  const goals = listStudyGoals(uid).filter((g) => g.status === 'active');
  const todayEvents = listCalendarEvents(uid).filter((e) => e.date === today);
  const completedToday = todayEvents.filter((e) => e.completed).length;
  const signals = collectRealLearningSignals(uid);
  const dueCards = signals.cards.filter((c) => isCardDueToday(c.sm2));
  const overdueCards = signals.cards.filter((c) => isCardOverdue(c.sm2));

  const context = {
    date: today,
    skillLevel: profile.skillLevel,
    subjects: profile.subjects,
    dailyTargetMinutes: profile.dailyStudyMinutes,
    todayEvents: todayEvents.map((e) => ({ title: e.title, time: e.startTime, done: e.completed, type: e.type })),
    activeGoals: goals.map((g) => ({ title: g.title, progress: `${g.currentValue}/${g.targetValue} ${g.unit}`, deadline: g.deadline })),
    dueFlashcardsCount: dueCards.length,
    overdueFlashcardsCount: overdueCards.length,
    sampleDueTopics: dueCards.slice(0, 5).map((c) => c.deck),
    weakTopics: signals.rawWeakTopics.slice(0, 4).map((w) => w.topic),
    uploadedDocs: signals.docs.slice(0, 5).map((d) => ({ id: d.docId, title: d.title })),
  };

  const sys = `Anda adalah Asisten Belajar Harian Pribadi AI STUDY MASTER.
Berdasarkan data nyata hari ini, buat ringkasan singkat, hangat, dan actionable:
- Sapaan personal.
- Ringkasan agenda & pengingat target mendekati deadline.
- Saran materi paling prioritas hari ini.
- 1 pertanyaan pemantik harian (dailyQuestion + dailyQuestionHint) sesuai mata pelajaran / topik lemah pengguna.
- Evaluasi singkat kondisi belajar hari ini & kalimat penyemangat.`;

  const { data, model } = await runStructuredJson<Omit<DailyAssistantBrief, 'uid' | 'date' | 'suggestedDocId' | 'dueFlashcardsCount' | 'overdueFlashcardsCount' | 'todayEventsCount' | 'completedEventsCount' | 'model' | 'createdAt'>>(
    sys,
    `Data nyata hari ini:\n${JSON.stringify(context, null, 2)}`,
    DAILY_SCHEMA
  );

  return {
    uid,
    date: today,
    greeting: data.greeting,
    agendaSummary: data.agendaSummary,
    goalReminders: (data.goalReminders || []).slice(0, 4),
    suggestedMaterial: data.suggestedMaterial,
    suggestedDocId: signals.docs[0]?.docId ?? null,
    dailyQuestion: data.dailyQuestion,
    dailyQuestionHint: data.dailyQuestionHint,
    dailyEvaluation: data.dailyEvaluation,
    encouragement: data.encouragement,
    dueFlashcardsCount: dueCards.length,
    overdueFlashcardsCount: overdueCards.length,
    todayEventsCount: todayEvents.length,
    completedEventsCount: completedToday,
    model,
    createdAt: new Date().toISOString(),
  };
}
