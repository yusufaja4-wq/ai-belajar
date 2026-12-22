import { GoogleGenAI } from '@google/genai';
import { getOrderedModels, markModelRateLimited } from './aiModelState.ts';
import type { TutorEvaluationResult, TutorSessionRecord } from './tutorTypes.ts';

const EVAL_MODEL_CANDIDATES = ['gemini-helium', 'gemini-3.5-flash-lite'] as const;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('Layanan AI evaluasi belum terkonfigurasi di server.');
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
  return getOrderedModels(EVAL_MODEL_CANDIDATES);
}

const EVAL_SCHEMA = {
  type: 'object',
  properties: {
    masteryScore: {
      type: 'integer',
      description: 'Skor penguasaan materi 0-100 berdasarkan bukti nyata dalam transkrip percakapan.',
    },
    understandingLevel: {
      type: 'string',
      enum: ['Pemula', 'Dasar', 'Menengah', 'Baik', 'Sangat Baik'],
    },
    summary: { type: 'string' },
    rationale: { type: 'string' },
    strengths: { type: 'array', items: { type: 'string' } },
    correctAnswers: { type: 'array', items: { type: 'string' } },
    misconceptions: { type: 'array', items: { type: 'string' } },
    conceptsToReview: { type: 'array', items: { type: 'string' } },
    nextRecommendations: { type: 'array', items: { type: 'string' } },
  },
  required: [
    'masteryScore',
    'understandingLevel',
    'summary',
    'rationale',
    'strengths',
    'correctAnswers',
    'misconceptions',
    'conceptsToReview',
    'nextRecommendations',
  ],
};

export async function generateTutorSessionEvaluation(
  session: TutorSessionRecord
): Promise<TutorEvaluationResult> {
  const userTurns = session.turns.filter((t) => t.role === 'user' && t.text.trim().length > 0);
  const profTurns = session.turns.filter((t) => t.role === 'professor' && t.text.trim().length > 0);

  // Never invent fake scores for empty or trivial sessions
  if (userTurns.length === 0 || profTurns.length === 0) {
    return {
      evaluatedAt: new Date().toISOString(),
      model: 'none',
      hasSufficientData: false,
      masteryScore: null,
      understandingLevel: 'Belum Cukup Data',
      summary:
        'Sesi ini belum memiliki percakapan dua arah yang cukup untuk dinilai secara objektif. Lakukan tanya jawab bersama Profesor AI agar evaluasi pemahaman dapat dihitung dari interaksi nyata.',
      rationale: `Tercatat ${userTurns.length} giliran pengguna dan ${profTurns.length} giliran profesor.`,
      strengths: [],
      correctAnswers: [],
      misconceptions: [],
      conceptsToReview: [],
      nextRecommendations: [
        'Mulai sesi baru minimal 3–5 giliran tanya jawab agar Profesor dapat menilai pemahaman Anda.',
      ],
    };
  }

  const transcript = session.turns
    .slice(-80)
    .map((t, idx) => `${idx + 1}. [${t.role === 'user' ? 'MAHASISWA' : 'PROFESOR'}]${t.interrupted ? ' (disela)' : ''}: ${t.text}`)
    .join('\n');

  const docsInfo =
    session.documentTitles.length > 0
      ? `Dokumen acuan: ${session.documentTitles.join(', ')}`
      : 'Dokumen acuan: Diskusi umum tanpa dokumen';

  const systemInstruction = `Anda adalah evaluator akademik objektif untuk AI STUDY MASTER.
Tugas Anda mengevaluasi hasil belajar mahasiswa HANYA berdasarkan bukti transkrip sesi Live AI Tutor.
- JANGAN mengarang nilai atau mengarang pertanyaan/jawaban yang tidak ada di transkrip.
- Jika percakapan masih sangat singkat atau mahasiswa hanya menyapa/bertanya tanpa diuji pemahamannya, berikan skor yang jujur/konservatif dan jelaskan alasannya di "rationale" serta "summary".
- Gunakan Bahasa Indonesia yang jelas, sopan, dan membangun (kecuali mengutip istilah Arab/Inggris dari transkrip).`;

  const prompt = `Evaluasi sesi Live AI Tutor berikut secara jujur dan objektif:
- Topik: ${session.topic}
- Mode Belajar: ${session.mode}
- Bahasa: ${session.language}
- Durasi: ${session.durationSeconds} detik
- ${docsInfo}

TRANSKRIP PERCAKAPAN:
${transcript}`;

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
          schema: EVAL_SCHEMA,
        },
        store: false,
      });

      const raw = interaction.output_text?.trim() || '{}';
      const parsed = JSON.parse(raw) as Partial<TutorEvaluationResult>;
      const score =
        typeof parsed.masteryScore === 'number'
          ? Math.max(0, Math.min(100, Math.round(parsed.masteryScore)))
          : null;

      return {
        evaluatedAt: new Date().toISOString(),
        model,
        hasSufficientData: true,
        masteryScore: score,
        understandingLevel:
          (parsed.understandingLevel as TutorEvaluationResult['understandingLevel']) || 'Dasar',
        summary: String(parsed.summary || '').trim(),
        rationale: String(parsed.rationale || '').trim(),
        strengths: Array.isArray(parsed.strengths) ? parsed.strengths.slice(0, 6).map(String) : [],
        correctAnswers: Array.isArray(parsed.correctAnswers)
          ? parsed.correctAnswers.slice(0, 8).map(String)
          : [],
        misconceptions: Array.isArray(parsed.misconceptions)
          ? parsed.misconceptions.slice(0, 8).map(String)
          : [],
        conceptsToReview: Array.isArray(parsed.conceptsToReview)
          ? parsed.conceptsToReview.slice(0, 8).map(String)
          : [],
        nextRecommendations: Array.isArray(parsed.nextRecommendations)
          ? parsed.nextRecommendations.slice(0, 6).map(String)
          : [],
      };
    } catch (err) {
      lastErr = err;
      if (isQuotaError(err)) {
        markModelRateLimited(model, err);
        continue;
      }
      throw err;
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error('Gagal membuat evaluasi sesi AI.');
}
