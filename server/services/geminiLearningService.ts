import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { getOrderedModels, markModelRateLimited } from './aiModelState.ts';
import { loadJob, readAllPages, readChapters } from './documentStorageService.ts';
import { createInitialSm2State } from './sm2Service.ts';
import type {
  ArabicLearningFocus,
  ExamAttemptResult,
  ExamMode,
  FlashcardType,
  GeneratedStudyQuestion,
  GradedQuestionDetail,
  LearningQuizQuestion,
  MindMapCollection,
  MindMapCrossLink,
  MindMapNodeColor,
  QuestionBankSet,
  QuizCollection,
  QuizDifficulty,
  QuizQuestionType,
  SmartMindMapNode,
  SpacedFlashcard,
  StudyQuestionCategory,
  UserQuestionAnswer,
} from './learningTypes.ts';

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

/**
 * Loads grounded context text from a user's processed Stage 3 document.
 * Smartly samples evenly across the whole document if very long so every part
 * (beginning, middle, end) and real page numbers are represented.
 */
export function buildGroundedDocContext(
  uid: string,
  docId: string | null | undefined,
  chapterFilter?: string | null,
  customText?: string | null,
  maxChars = 16000
): {
  contextText: string;
  documentTitle: string | null;
  pageNumbers: number[];
} {
  if (!docId) {
    const clean = (customText || '').trim().slice(0, maxChars);
    return {
      contextText: clean,
      documentTitle: null,
      pageNumbers: [],
    };
  }

  const job = loadJob(uid, docId);
  if (!job || job.uid !== uid) {
    throw new Error('Dokumen tidak ditemukan atau tidak dapat diakses.');
  }

  let pages = readAllPages(uid, docId).filter((p) => p.contentText && p.contentText.trim().length > 0);
  const chapters = readChapters(uid, docId);

  if (pages.length === 0) {
    throw new Error('Dokumen belum memiliki teks hasil ekstraksi. Selesaikan proses baca dokumen terlebih dahulu.');
  }

  // Filter pages if chapter specified
  if (chapterFilter && chapterFilter.trim()) {
    const needle = chapterFilter.trim().toLowerCase();
    const matchedIdx = chapters.findIndex((c) => c.title.toLowerCase().includes(needle));
    if (matchedIdx >= 0) {
      const startPage = chapters[matchedIdx].pageNumber;
      const nextChap = chapters.slice(matchedIdx + 1).find((c) => c.pageNumber > startPage);
      const endPage = nextChap ? nextChap.pageNumber - 1 : pages[pages.length - 1].pageNumber;
      const sliced = pages.filter((p) => p.pageNumber >= startPage && p.pageNumber <= endPage);
      if (sliced.length > 0) pages = sliced;
    } else {
      const matchingBySection = pages.filter(
        (p) =>
          (p.sectionTitle || '').toLowerCase().includes(needle) ||
          p.contentText.toLowerCase().includes(needle)
      );
      if (matchingBySection.length > 0) pages = matchingBySection;
    }
  }

  // Sample evenly if document exceeds maxChars budget
  const perPageBudget = Math.max(300, Math.floor(maxChars / Math.min(pages.length, 24)));
  const selected =
    pages.length <= 24
      ? pages
      : Array.from({ length: 24 }, (_, idx) => {
          const pick = Math.floor((idx * (pages.length - 1)) / 23);
          return pages[pick];
        });

  const blocks: string[] = [];
  const usedPages: number[] = [];
  let totalLen = 0;

  if (chapters.length > 0) {
    const toc = chapters
      .slice(0, 30)
      .map((c) => `- Bab/Subbab "${c.title}" (hal. ${c.pageNumber})`)
      .join('\n');
    blocks.push(`DAFTAR ISI DOKUMEN:\n${toc}`);
    totalLen += toc.length;
  }

  for (const p of selected) {
    const excerpt = p.contentText.trim().slice(0, perPageBudget);
    const header = p.sectionTitle
      ? `[HALAMAN ${p.pageNumber} — ${p.sectionTitle}]`
      : `[HALAMAN ${p.pageNumber}]`;
    const block = `${header}\n${excerpt}`;
    if (totalLen + block.length > maxChars && blocks.length > 1) break;
    blocks.push(block);
    usedPages.push(p.pageNumber);
    totalLen += block.length;
  }

  if (customText && customText.trim()) {
    blocks.push(`[FOKUS TAMBAHAN PENGGUNA]\n${customText.trim().slice(0, 1500)}`);
  }

  return {
    contextText: blocks.join('\n\n'),
    documentTitle: job.title,
    pageNumbers: usedPages,
  };
}

const VALID_COLORS: MindMapNodeColor[] = [
  'indigo',
  'violet',
  'blue',
  'emerald',
  'amber',
  'rose',
  'cyan',
];

function hasArabicChars(text: string): boolean {
  return /[\u0600-\u06FF]/.test(text);
}

// ---- 1. AI Mind Map Generator ----

const MINDMAP_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    summary: { type: 'string' },
    nodes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          key: { type: 'string' },
          parentKey: { type: 'string' },
          title: { type: 'string' },
          description: { type: 'string' },
          color: { type: 'string' },
          chapterTitle: { type: 'string' },
          pageRef: { type: 'integer' },
        },
        required: ['key', 'parentKey', 'title', 'description', 'color'],
      },
    },
    crossLinks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          fromKey: { type: 'string' },
          toKey: { type: 'string' },
          label: { type: 'string' },
        },
        required: ['fromKey', 'toKey', 'label'],
      },
    },
  },
  required: ['title', 'summary', 'nodes', 'crossLinks'],
};

export async function generateMindMapFromDoc(params: {
  uid: string;
  docId?: string | null;
  chapterFilter?: string | null;
  customText?: string | null;
  folder?: string;
}): Promise<MindMapCollection> {
  const { contextText, documentTitle } = buildGroundedDocContext(
    params.uid,
    params.docId,
    params.chapterFilter,
    params.customText,
    15000
  );

  if (!contextText.trim()) {
    throw new Error('Pilih dokumen yang sudah diproses atau masukkan teks materi untuk membuat mind map.');
  }

  const sys = `Anda adalah Profesor Ahli Pemetaan Konsep Akademik & Kitab Turats.
Buat struktur mind map hierarkis yang akurat, ringkas, dan benar-benar berakar pada materi sumber.
Aturan wajib:
- Buat TEPAT 1 simpul akar (parentKey: "").
- Buat 3–6 cabang utama (bab/tema utama) yang parentKey-nya mengarah ke key akar.
- Di bawah tiap cabang utama, buat 2–4 subcabang konsep penting. Total ideal 14–26 simpul.
- Gunakan color dari daftar: indigo, violet, blue, emerald, amber, rose, cyan. Beri warna berbeda per cabang utama.
- Sertakan pageRef (nomor halaman asli dari [HALAMAN X]) jika tersedia, atau 0 jika tidak ada.
- Buat 1–4 crossLinks yang menunjukkan hubungan konseptual antar bab/cabang berbeda.
- Pertahankan istilah Arab berharakat jika materi mengandung bahasa Arab. Jangan mengarang fakta di luar sumber.`;

  const prompt = `Buat Mind Map interaktif dari materi berikut${params.chapterFilter ? ` (fokus bab: ${params.chapterFilter})` : ''}:\n\n${contextText}`;

  interface RawMap {
    title: string;
    summary: string;
    nodes: Array<{
      key: string;
      parentKey: string;
      title: string;
      description: string;
      color: string;
      chapterTitle?: string;
      pageRef?: number;
    }>;
    crossLinks: Array<{ fromKey: string; toKey: string; label: string }>;
  }

  const { data, model } = await runStructuredJson<RawMap>(sys, prompt, MINDMAP_SCHEMA);

  const keyToId = new Map<string, string>();
  const rawNodes = Array.isArray(data.nodes) && data.nodes.length > 0 ? data.nodes : [];
  for (const rn of rawNodes) {
    keyToId.set(rn.key, `mn_${crypto.randomBytes(4).toString('hex')}`);
  }

  const nodes: SmartMindMapNode[] = rawNodes.map((rn, idx) => {
    const id = keyToId.get(rn.key) || `mn_${idx}`;
    const parentId = rn.parentKey && keyToId.has(rn.parentKey) ? keyToId.get(rn.parentKey)! : null;
    const color = VALID_COLORS.includes(rn.color as MindMapNodeColor)
      ? (rn.color as MindMapNodeColor)
      : VALID_COLORS[idx % VALID_COLORS.length];
    return {
      id,
      parentId: idx === 0 ? null : parentId,
      title: (rn.title || 'Konsep').slice(0, 80),
      description: (rn.description || '').slice(0, 240),
      color,
      collapsed: false,
      chapterTitle: rn.chapterTitle || undefined,
      pageRef: rn.pageRef && rn.pageRef > 0 ? rn.pageRef : null,
      isArabic: hasArabicChars(rn.title || ''),
    };
  });

  // Ensure single root fallback if none
  if (nodes.length > 0 && !nodes.some((n) => n.parentId === null)) {
    nodes[0].parentId = null;
  }

  const crossLinks: MindMapCrossLink[] = (data.crossLinks || [])
    .filter((cl) => keyToId.has(cl.fromKey) && keyToId.has(cl.toKey) && cl.fromKey !== cl.toKey)
    .slice(0, 6)
    .map((cl) => ({
      id: `cl_${crypto.randomBytes(4).toString('hex')}`,
      fromId: keyToId.get(cl.fromKey)!,
      toId: keyToId.get(cl.toKey)!,
      label: (cl.label || 'Terkait').slice(0, 60),
    }));

  const now = new Date().toISOString();
  return {
    id: `mm_${crypto.randomBytes(5).toString('hex')}`,
    uid: params.uid,
    title: (data.title || documentTitle || 'Mind Map Baru').slice(0, 120),
    folder: params.folder?.trim() || 'Umum',
    docId: params.docId ?? null,
    documentTitle,
    chapterFilter: params.chapterFilter?.trim() || null,
    summary: data.summary || '',
    nodes,
    crossLinks,
    model,
    createdAt: now,
    updatedAt: now,
  };
}

// ---- 2. AI Flashcard Generator (including Arabic tools) ----

const FLASHCARD_SCHEMA = {
  type: 'object',
  properties: {
    deckName: { type: 'string' },
    cards: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          cardType: { type: 'string' },
          front: { type: 'string' },
          back: { type: 'string' },
          explanation: { type: 'string' },
          arabicText: { type: 'string' },
          pageRef: { type: 'integer' },
        },
        required: ['cardType', 'front', 'back', 'explanation'],
      },
    },
  },
  required: ['deckName', 'cards'],
};

export async function generateFlashcardsFromDoc(params: {
  uid: string;
  docId?: string | null;
  chapterFilter?: string | null;
  customText?: string | null;
  count?: number;
  deckName?: string;
  folder?: string;
  focusMode?: 'general' | 'arabic_vocab' | 'mufradat' | 'nahwu' | 'sharaf' | 'definition' | 'figure_event';
}): Promise<{ deckName: string; cards: SpacedFlashcard[]; model: string }> {
  const count = Math.max(3, Math.min(20, params.count ?? 8));
  const { contextText, documentTitle } = buildGroundedDocContext(
    params.uid,
    params.docId,
    params.chapterFilter,
    params.customText,
    14000
  );

  if (!contextText.trim()) {
    throw new Error('Pilih dokumen atau masukkan teks materi terlebih dahulu.');
  }

  const focusInstructions: Record<string, string> = {
    general: 'Buat variasi flashcard pertanyaan-jawaban, definisi, istilah akademik, konsep penting, tokoh/peristiwa, dan kosakata/kaidah Arab bila relevan.',
    arabic_vocab: 'Fokus membuat flashcard kosakata bahasa Arab (arab berharakat di arabicText/front, arti & contoh penggunaan di back/explanation).',
    mufradat: 'Fokus membuat flashcard mufradat kitab/akademik Arab lengkap dengan bentuk jamak/akar kata dan artinya dalam bahasa Indonesia.',
    nahwu: 'Fokus membuat flashcard kaidah ilmu Nahwu dari materi (definisi, syarat, tanda i\'rab, dan contoh Arab berharakat).',
    sharaf: 'Fokus membuat flashcard kaidah ilmu Sharaf & tasrif (wazan, akar kata, bentuk mashdar/fa\'il/maf\'ul, contoh).',
    definition: 'Fokus membuat flashcard definisi istilah penting dan definisi Arab klasik jika ada.',
    figure_event: 'Fokus membuat flashcard tokoh, ulama, pemikir, karya, dan peristiwa penting yang disebut dalam sumber.',
  };

  const sys = `Anda adalah Dosen AI spesialis pembuatan kartu hafalan (active recall & spaced repetition).
${focusInstructions[params.focusMode || 'general']}
Aturan wajib:
- Buat TEPAT ${count} kartu yang padat, akurat, dan berdasarkan teks sumber.
- Gunakan cardType dari: qa, definition, academic_term, arabic_vocab, mufradat, nahwu, sharaf, concept, figure_event.
- Isi arabicText dengan teks Arab berharakat jika kartu mengandung bahasa Arab.
- Isi pageRef dengan nomor halaman asli dari [HALAMAN X] jika ada, atau 0.`;

  const prompt = `Buat ${count} flashcard berkualitas dari materi berikut:\n\n${contextText}`;

  interface RawFlashcards {
    deckName: string;
    cards: Array<{
      cardType: string;
      front: string;
      back: string;
      explanation: string;
      arabicText?: string;
      pageRef?: number;
    }>;
  }

  const { data, model } = await runStructuredJson<RawFlashcards>(sys, prompt, FLASHCARD_SCHEMA);
  const deckName = params.deckName?.trim() || data.deckName || documentTitle || 'Koleksi AI';
  const folder = params.folder?.trim() || 'Umum';
  const now = new Date();
  const nowIso = now.toISOString();

  const validTypes: FlashcardType[] = [
    'qa',
    'definition',
    'academic_term',
    'arabic_vocab',
    'mufradat',
    'nahwu',
    'sharaf',
    'concept',
    'figure_event',
  ];

  const cards: SpacedFlashcard[] = (data.cards || []).slice(0, count).map((rc) => ({
    id: `sfc_${crypto.randomBytes(5).toString('hex')}`,
    uid: params.uid,
    deck: deckName,
    folder,
    cardType: validTypes.includes(rc.cardType as FlashcardType) ? (rc.cardType as FlashcardType) : 'qa',
    front: (rc.front || '').trim(),
    back: (rc.back || '').trim(),
    explanation: (rc.explanation || '').trim() || undefined,
    arabicText: (rc.arabicText || '').trim() || undefined,
    docId: params.docId ?? null,
    documentTitle,
    pageRef: rc.pageRef && rc.pageRef > 0 ? rc.pageRef : null,
    sm2: createInitialSm2State(now),
    createdAt: nowIso,
    updatedAt: nowIso,
  }));

  return { deckName, cards, model };
}

// ---- 3. AI Quiz & Exam Generator (6 types, 4 difficulties, Arabic tools) ----

const QUIZ_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    questions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string' },
          topic: { type: 'string' },
          question: { type: 'string' },
          arabicText: { type: 'string' },
          options: { type: 'array', items: { type: 'string' } },
          correctIndex: { type: 'integer' },
          expectedAnswer: { type: 'string' },
          matchingPairs: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                left: { type: 'string' },
                right: { type: 'string' },
              },
              required: ['left', 'right'],
            },
          },
          rubric: { type: 'array', items: { type: 'string' } },
          explanation: { type: 'string' },
          pageRef: { type: 'integer' },
          chapterTitle: { type: 'string' },
        },
        required: ['type', 'topic', 'question', 'expectedAnswer', 'explanation'],
      },
    },
  },
  required: ['title', 'questions'],
};

export async function generateQuizOrExamFromDoc(params: {
  uid: string;
  kind: 'quiz' | 'exam';
  docId?: string | null;
  chapterFilter?: string | null;
  customText?: string | null;
  count?: number;
  difficulty: QuizDifficulty;
  questionTypes: QuizQuestionType[];
  arabicFocus?: ArabicLearningFocus;
  durationMinutes?: number;
  folder?: string;
}): Promise<QuizCollection> {
  const count = Math.max(3, Math.min(20, params.count ?? (params.kind === 'exam' ? 10 : 6)));
  const qTypes =
    params.questionTypes.length > 0 ? params.questionTypes : (['multiple_choice', 'true_false'] as QuizQuestionType[]);

  const { contextText, documentTitle } = buildGroundedDocContext(
    params.uid,
    params.docId,
    params.chapterFilter,
    params.customText,
    15000
  );

  if (!contextText.trim()) {
    throw new Error('Pilih dokumen atau masukkan teks materi terlebih dahulu.');
  }

  const arabicMap: Record<ArabicLearningFocus, string> = {
    none: '',
    arabic_tasrif: 'Fokus khusus: LATIHAN TASRIF (perubahan bentuk fi\'il madhi, mudhari\', amr, mashdar, isim fa\'il/maf\'ul, dhamir). Sertakan teks Arab berharakat.',
    arabic_irab: 'Fokus khusus: LATIHAN I\'RAB (kedudukan kata, status marfu\'/manshub/majrur/majzum, dan tanda i\'rab). Sertakan teks Arab berharakat.',
    arabic_nahwu: 'Fokus khusus: KUIS NAHWU (jumlah ismiyah/fi\'liyah, mubtada-khabar, fa\'il-maf\'ul, idhafah, kana/inna, dll.).',
    arabic_sharaf: 'Fokus khusus: KUIS SHARAF (akar kata, wazan, shighah, mufrad/jamak, huruf illat/ziyadah).',
    arabic_translate: 'Fokus khusus: LATIHAN MENERJEMAHKAN Arab <-> Indonesia secara akurat dan kontekstual.',
    arabic_kitab: 'Fokus khusus: LATIHAN MEMAHAMI TEKS KITAB KLASIK (turats) dan maksud pengarang.',
    arabic_definition: 'Fokus khusus: LATIHAN MENGHAFAL DEFINISI ARAB istilah akademik/kitab.',
  };

  const diffDesc: Record<QuizDifficulty, string> = {
    easy: 'Easy (pengingatan dasar, istilah pokok, pemahaman langsung).',
    medium: 'Medium (pemahaman konsep, penerapan kaidah, hubungan sebab-akibat).',
    hard: 'Hard (analisis mendalam, perbandingan konsep, identifikasi kesalahan).',
    expert: 'Expert (evaluasi kritis, studi kasus kompleks, sintesis lintas bab setara ujian magister).',
  };

  const sys = `Anda adalah Profesor Penyusun Soal ${params.kind === 'exam' ? 'Ujian Akademik' : 'Kuis Interaktif'}.
Susun TEPAT ${count} soal berkualitas tinggi yang 100% berakar pada materi sumber.
Tingkat kesulitan: ${diffDesc[params.difficulty]}
Jenis soal yang diminta (sebar secara proporsional): ${qTypes.join(', ')}.
${params.arabicFocus && params.arabicFocus !== 'none' ? arabicMap[params.arabicFocus] : ''}

Aturan format WAJIB untuk tiap tipe soal:
- multiple_choice: options WAJIB berisi 4 pilihan berbeda, correctIndex 0..3, expectedAnswer teks pilihan benar.
- true_false: options WAJIB ["Benar", "Salah"], correctIndex 0 (Benar) atau 1 (Salah), expectedAnswer "Benar"/"Salah".
- short_answer: options [], expectedAnswer berisi jawaban singkat tepat (1–6 kata).
- matching: matchingPairs WAJIB berisi 3–4 pasangan {left, right}, options [], expectedAnswer ringkasan pasangan benar.
- open_ended: options [], expectedAnswer berisi kunci jawaban ideal, rubric berisi 3 kriteria penilaian jelas.
- case_study: options [], question menyajikan skenario kasus nyata/akademik terkait materi, expectedAnswer analisis ideal, rubric berisi 3 kriteria penilaian.
- Sertakan pageRef nomor halaman asli dari [HALAMAN X] jika ada, atau 0. Jangan mengarang fakta.`;

  const prompt = `Buat ${count} soal ${params.kind === 'exam' ? 'ujian' : 'kuis'} dari materi berikut${params.chapterFilter ? ` (fokus bab: ${params.chapterFilter})` : ''}:\n\n${contextText}`;

  interface RawQuiz {
    title: string;
    questions: Array<{
      type: string;
      topic: string;
      question: string;
      arabicText?: string;
      options?: string[];
      correctIndex?: number;
      expectedAnswer: string;
      matchingPairs?: Array<{ left: string; right: string }>;
      rubric?: string[];
      explanation: string;
      pageRef?: number;
      chapterTitle?: string;
    }>;
  }

  const { data, model } = await runStructuredJson<RawQuiz>(sys, prompt, QUIZ_SCHEMA);
  const validTypes: QuizQuestionType[] = [
    'multiple_choice',
    'true_false',
    'short_answer',
    'matching',
    'open_ended',
    'case_study',
  ];

  const questions: LearningQuizQuestion[] = (data.questions || []).slice(0, count).map((rq) => {
    const qType = validTypes.includes(rq.type as QuizQuestionType)
      ? (rq.type as QuizQuestionType)
      : 'multiple_choice';
    let options = rq.options;
    let correctIndex = rq.correctIndex;
    if (qType === 'true_false') {
      options = ['Benar', 'Salah'];
      correctIndex = correctIndex === 1 ? 1 : 0;
    } else if (qType === 'multiple_choice') {
      if (!Array.isArray(options) || options.length < 2) {
        options = [rq.expectedAnswer || 'Benar', 'Pilihan alternatif B', 'Pilihan alternatif C', 'Pilihan alternatif D'];
      }
      correctIndex =
        typeof correctIndex === 'number' && correctIndex >= 0 && correctIndex < options.length
          ? correctIndex
          : 0;
    } else {
      options = undefined;
      correctIndex = undefined;
    }

    return {
      id: `lq_${crypto.randomBytes(4).toString('hex')}`,
      type: qType,
      difficulty: params.difficulty,
      topic: (rq.topic || 'Umum').slice(0, 80),
      question: (rq.question || '').trim(),
      arabicText: (rq.arabicText || '').trim() || undefined,
      options,
      correctIndex,
      expectedAnswer: (rq.expectedAnswer || '').trim(),
      matchingPairs: qType === 'matching' ? (rq.matchingPairs || []).slice(0, 5) : undefined,
      rubric:
        qType === 'open_ended' || qType === 'case_study'
          ? (rq.rubric && rq.rubric.length > 0 ? rq.rubric : ['Ketepatan konsep', 'Kelengkapan penjelasan', 'Keterkaitan dengan sumber'])
          : undefined,
      explanation: (rq.explanation || '').trim(),
      pageRef: rq.pageRef && rq.pageRef > 0 ? rq.pageRef : null,
      chapterTitle: rq.chapterTitle || undefined,
    };
  });

  const now = new Date().toISOString();
  return {
    id: `qz_${crypto.randomBytes(5).toString('hex')}`,
    uid: params.uid,
    title: (data.title || `${params.kind === 'exam' ? 'Ujian' : 'Kuis'} — ${documentTitle || 'Materi'}`).slice(0, 120),
    folder: params.folder?.trim() || 'Umum',
    kind: params.kind,
    docId: params.docId ?? null,
    documentTitle,
    chapterFilter: params.chapterFilter?.trim() || null,
    difficulty: params.difficulty,
    arabicFocus: params.arabicFocus ?? 'none',
    durationMinutes:
      params.durationMinutes && params.durationMinutes > 0
        ? params.durationMinutes
        : Math.max(5, Math.ceil(questions.length * 1.5)),
    questions,
    model,
    createdAt: now,
    updatedAt: now,
  };
}

// ---- 4. Smart Grading & Rubric Evaluation ----

const GRADING_SCHEMA = {
  type: 'object',
  properties: {
    evaluations: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          questionId: { type: 'string' },
          score: { type: 'integer' },
          isCorrect: { type: 'boolean' },
          feedback: { type: 'string' },
          rubricBreakdown: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                criterion: { type: 'string' },
                score: { type: 'integer' },
                note: { type: 'string' },
              },
              required: ['criterion', 'score', 'note'],
            },
          },
        },
        required: ['questionId', 'score', 'isCorrect', 'feedback'],
      },
    },
    weakTopics: { type: 'array', items: { type: 'string' } },
    unmasteredConcepts: { type: 'array', items: { type: 'string' } },
    studyRecommendations: { type: 'array', items: { type: 'string' } },
    overallSummary: { type: 'string' },
  },
  required: ['evaluations', 'weakTopics', 'unmasteredConcepts', 'studyRecommendations', 'overallSummary'],
};

export async function gradeQuizOrExamAttempt(params: {
  uid: string;
  collection: QuizCollection;
  examMode: ExamMode;
  answers: Record<string, UserQuestionAnswer>;
  durationSeconds: number;
}): Promise<ExamAttemptResult> {
  const { collection, answers } = params;
  const gradedMap = new Map<string, GradedQuestionDetail>();
  const needsAiGrading: Array<{
    q: LearningQuizQuestion;
    userText: string;
  }> = [];

  // Deterministic grading for objective items
  for (const q of collection.questions) {
    const ans = answers[q.id];
    if (q.type === 'multiple_choice' || q.type === 'true_false') {
      const correct = ans?.selectedIndex === q.correctIndex;
      gradedMap.set(q.id, {
        questionId: q.id,
        isCorrect: correct,
        score: correct ? 100 : 0,
        maxScore: 100,
        feedback: correct
          ? `Tepat! ${q.explanation}`
          : `Belum tepat. Jawaban benar: ${q.options?.[q.correctIndex ?? 0] ?? q.expectedAnswer}. ${q.explanation}`,
      });
    } else if (q.type === 'matching' && q.matchingPairs && q.matchingPairs.length > 0) {
      const userMap = ans?.matchingMap || {};
      let hits = 0;
      for (const pair of q.matchingPairs) {
        if ((userMap[pair.left] || '').trim() === pair.right.trim()) hits += 1;
      }
      const pct = Math.round((hits / q.matchingPairs.length) * 100);
      gradedMap.set(q.id, {
        questionId: q.id,
        isCorrect: pct >= 70,
        score: pct,
        maxScore: 100,
        feedback: `Pasangan benar: ${hits}/${q.matchingPairs.length}. ${q.explanation}`,
      });
    } else {
      const userText = (ans?.textAnswer || '').trim();
      if (!userText) {
        gradedMap.set(q.id, {
          questionId: q.id,
          isCorrect: false,
          score: 0,
          maxScore: 100,
          feedback: `Tidak dijawab. Kunci jawaban: ${q.expectedAnswer}.`,
        });
      } else {
        needsAiGrading.push({ q, userText });
      }
    }
  }

  let gradingModel = 'deterministic';
  let weakTopics: string[] = [];
  let unmasteredConcepts: string[] = [];
  let studyRecommendations: string[] = [];
  let overallSummary = '';

  const wrongObjectiveTopics = collection.questions
    .filter((q) => gradedMap.has(q.id) && !gradedMap.get(q.id)!.isCorrect)
    .map((q) => q.topic);

  if (needsAiGrading.length > 0 || wrongObjectiveTopics.length > 0) {
    try {
      const sys = `Anda adalah Profesor Penilai Akademik yang objektif.
Tugas:
1. Nilai setiap jawaban terbuka / isian singkat / studi kasus berdasarkan RUBRIK yang jelas (bukan sekadar pencocokan kata persis). Skor 0–100.
2. Tandai isCorrect = true bila score >= 70.
3. Berikan umpan balik konstruktif dan rubricBreakdown untuk soal yang memiliki rubrik.
4. Analisis topik lemah, konsep yang belum dikuasai, dan rekomendasi belajar spesifik dari hasil keseluruhan.`;

      const promptItems = needsAiGrading.map(({ q, userText }) => ({
        questionId: q.id,
        type: q.type,
        topic: q.topic,
        question: q.question,
        expectedAnswer: q.expectedAnswer,
        rubric: q.rubric || ['Ketepatan substansi', 'Kelengkapan konsep'],
        studentAnswer: userText,
      }));

      const prompt = `Soal yang perlu dinilai berbasis rubrik:\n${JSON.stringify(promptItems, null, 2)}\n\nTopik soal objektif yang salah dijawab: ${JSON.stringify(wrongObjectiveTopics)}`;

      interface RawGrading {
        evaluations: Array<{
          questionId: string;
          score: number;
          isCorrect: boolean;
          feedback: string;
          rubricBreakdown?: Array<{ criterion: string; score: number; note: string }>;
        }>;
        weakTopics: string[];
        unmasteredConcepts: string[];
        studyRecommendations: string[];
        overallSummary: string;
      }

      const { data, model } = await runStructuredJson<RawGrading>(sys, prompt, GRADING_SCHEMA);
      gradingModel = model;

      for (const ev of data.evaluations || []) {
        const clampedScore = Math.max(0, Math.min(100, Math.round(ev.score)));
        gradedMap.set(ev.questionId, {
          questionId: ev.questionId,
          isCorrect: clampedScore >= 70,
          score: clampedScore,
          maxScore: 100,
          feedback: ev.feedback || '',
          rubricBreakdown: ev.rubricBreakdown,
        });
      }

      weakTopics = Array.from(new Set([...wrongObjectiveTopics, ...(data.weakTopics || [])])).slice(0, 6);
      unmasteredConcepts = (data.unmasteredConcepts || []).slice(0, 6);
      studyRecommendations = (data.studyRecommendations || []).slice(0, 5);
      overallSummary = data.overallSummary || '';
    } catch {
      // Honest fallback when AI grading call fails — mark open items neutrally with clear note
      for (const { q, userText } of needsAiGrading) {
        const matchRatio = q.expectedAnswer
          .toLowerCase()
          .split(/\s+/)
          .filter((w) => w.length > 3 && userText.toLowerCase().includes(w)).length;
        const est = matchRatio > 0 ? Math.min(65, 35 + matchRatio * 10) : 20;
        gradedMap.set(q.id, {
          questionId: q.id,
          isCorrect: false,
          score: est,
          maxScore: 100,
          feedback: `Penilaian AI sementara tidak tersedia — skor indikatif sementara ${est}/100. Bandingkan dengan kunci ideal: ${q.expectedAnswer}.`,
        });
      }
      weakTopics = Array.from(new Set(wrongObjectiveTopics)).slice(0, 6);
      studyRecommendations = ['Ulangi kembali topik soal yang belum terjawab tepat dan tinjau pembahasan sumber.'];
      overallSummary = 'Penilaian otomatis objektif selesai; penilaian rubrik AI sedang tidak tersedia sehingga jawaban esai diberi catatan pembanding manual.';
    }
  }

  const gradedDetails: GradedQuestionDetail[] = collection.questions.map(
    (q) =>
      gradedMap.get(q.id) || {
        questionId: q.id,
        isCorrect: false,
        score: 0,
        maxScore: 100,
        feedback: 'Belum dinilai.',
      }
  );

  const totalQuestions = Math.max(1, collection.questions.length);
  const sumScore = gradedDetails.reduce((acc, g) => acc + g.score, 0);
  const finalScorePercent = Math.round(sumScore / totalQuestions);
  const correctCount = gradedDetails.filter((g) => g.isCorrect).length;
  const wrongCount = collection.questions.length - correctCount;

  if (!overallSummary) {
    overallSummary =
      finalScorePercent >= 85
        ? 'Penguasaan materi sangat baik! Pertahankan dengan review berkala.'
        : finalScorePercent >= 70
        ? 'Pemahaman sudah baik. Perkuat beberapa topik yang masih meleset.'
        : 'Masih ada beberapa konsep inti yang perlu dipelajari ulang dari dokumen sumber.';
  }

  if (studyRecommendations.length === 0 && wrongCount > 0) {
    studyRecommendations = [
      'Buka kembali halaman referensi pada soal yang salah.',
      'Buat flashcard dari konsep yang belum dikuasai lalu ulangi dengan Review SM-2.',
    ];
  }

  return {
    id: `att_${crypto.randomBytes(5).toString('hex')}`,
    uid: params.uid,
    collectionId: collection.id,
    collectionTitle: collection.title,
    kind: collection.kind,
    examMode: params.examMode,
    docId: collection.docId,
    difficulty: collection.difficulty,
    answers,
    finalScorePercent,
    correctCount,
    wrongCount,
    totalQuestions: collection.questions.length,
    durationSeconds: Math.max(0, Math.round(params.durationSeconds)),
    gradedDetails,
    weakTopics,
    unmasteredConcepts,
    studyRecommendations,
    overallSummary,
    gradingModel,
    completedAt: new Date().toISOString(),
  };
}

// ---- 5. AI Question Generator (6 categories, page-grounded) ----

const QUESTION_SET_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    questions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          category: { type: 'string' },
          question: { type: 'string' },
          arabicExcerpt: { type: 'string' },
          hint: { type: 'string' },
          suggestedAnswerOutline: { type: 'string' },
          pageRef: { type: 'integer' },
          chapterTitle: { type: 'string' },
        },
        required: ['category', 'question', 'hint', 'suggestedAnswerOutline', 'pageRef'],
      },
    },
  },
  required: ['title', 'questions'],
};

export async function generateStudyQuestionsFromDoc(params: {
  uid: string;
  docId?: string | null;
  chapterFilter?: string | null;
  customText?: string | null;
  categories: StudyQuestionCategory[];
  count?: number;
  folder?: string;
}): Promise<QuestionBankSet> {
  const count = Math.max(4, Math.min(18, params.count ?? 9));
  const cats =
    params.categories.length > 0
      ? params.categories
      : (['comprehension', 'analysis', 'critical', 'discussion', 'memorization', 'exam_prep'] as StudyQuestionCategory[]);

  const { contextText, documentTitle } = buildGroundedDocContext(
    params.uid,
    params.docId,
    params.chapterFilter,
    params.customText,
    14000
  );

  if (!contextText.trim()) {
    throw new Error('Pilih dokumen atau masukkan teks materi terlebih dahulu.');
  }

  const sys = `Anda adalah Profesor Penyusun Pertanyaan Diskusi & Refleksi Akademik.
Buat TEPAT ${count} pertanyaan mendalam yang berakar langsung pada isi dokumen.
Sebarkan secara merata ke kategori: ${cats.join(', ')}.
Arti kategori:
- comprehension: pemahaman isi teks & maksud pengarang
- analysis: analisis struktur, argumen, sebab-akibat
- critical: berpikir kritis, evaluasi dalil/asumsi
- discussion: pemantik diskusi seminar/kelas
- memorization: hafalan definisi, istilah, kaidah, tokoh
- exam_prep: prediksi soal ujian esai/lisan
Setiap pertanyaan WAJIB memiliki pageRef dari [HALAMAN X] asli (atau 0 jika tidak ada sumber halaman), petunjuk (hint), dan kerangka jawaban singkat.`;

  const prompt = `Buat ${count} pertanyaan belajar dari materi berikut:\n\n${contextText}`;

  interface RawQSet {
    title: string;
    questions: Array<{
      category: string;
      question: string;
      arabicExcerpt?: string;
      hint: string;
      suggestedAnswerOutline: string;
      pageRef?: number;
      chapterTitle?: string;
    }>;
  }

  const { data, model } = await runStructuredJson<RawQSet>(sys, prompt, QUESTION_SET_SCHEMA);
  const validCats: StudyQuestionCategory[] = [
    'comprehension',
    'analysis',
    'critical',
    'discussion',
    'memorization',
    'exam_prep',
  ];

  const questions: GeneratedStudyQuestion[] = (data.questions || []).slice(0, count).map((rq) => ({
    id: `qs_${crypto.randomBytes(4).toString('hex')}`,
    category: validCats.includes(rq.category as StudyQuestionCategory)
      ? (rq.category as StudyQuestionCategory)
      : cats[0],
    question: (rq.question || '').trim(),
    arabicExcerpt: (rq.arabicExcerpt || '').trim() || undefined,
    hint: (rq.hint || '').trim(),
    suggestedAnswerOutline: (rq.suggestedAnswerOutline || '').trim(),
    pageRef: rq.pageRef && rq.pageRef > 0 ? rq.pageRef : null,
    chapterTitle: rq.chapterTitle || undefined,
  }));

  const now = new Date().toISOString();
  return {
    id: `qb_${crypto.randomBytes(5).toString('hex')}`,
    uid: params.uid,
    title: (data.title || `Pertanyaan Belajar — ${documentTitle || 'Materi'}`).slice(0, 120),
    folder: params.folder?.trim() || 'Umum',
    docId: params.docId ?? null,
    documentTitle,
    chapterFilter: params.chapterFilter?.trim() || null,
    categories: cats,
    questions,
    model,
    createdAt: now,
    updatedAt: now,
  };
}
