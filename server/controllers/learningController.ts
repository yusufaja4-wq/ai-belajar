import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  generateFlashcardsFromDoc,
  generateMindMapFromDoc,
  generateQuizOrExamFromDoc,
  generateStudyQuestionsFromDoc,
  gradeQuizOrExamAttempt,
} from '../services/geminiLearningService.ts';
import {
  computeLearningDashboardStats,
  deleteExamDraft,
  deleteMindMapCollection,
  deleteQuestionBankSet,
  deleteQuizCollection,
  deleteSpacedFlashcard,
  incrementReviewMeta,
  listExamAttempts,
  listMindMapCollections,
  listQuestionBankSets,
  listQuizCollections,
  listSpacedFlashcards,
  loadExamAttempt,
  loadExamDraft,
  loadMindMapCollection,
  loadQuestionBankSet,
  loadQuizCollection,
  saveExamAttempt,
  saveExamDraft,
  saveMindMapCollection,
  saveQuestionBankSet,
  saveQuizCollection,
  saveSpacedFlashcards,
  upsertSpacedFlashcards,
} from '../services/learningStorageService.ts';
import { computeNextSm2, createInitialSm2State, isCardDueToday, isCardOverdue, previewSm2Intervals } from '../services/sm2Service.ts';
import type {
  ExamMode,
  FlashcardType,
  MindMapNodeColor,
  QuizDifficulty,
  QuizQuestionType,
  Sm2Rating,
  SpacedFlashcard,
  StudyQuestionCategory,
  UserQuestionAnswer,
} from '../services/learningTypes.ts';

function getUid(req: Request, res: Response): string | null {
  const uid = req.authUser?.uid;
  if (!uid) {
    res.status(401).json({ error: 'Autentikasi diperlukan.' });
    return null;
  }
  return uid;
}

function handleLearningError(res: Response, err: unknown, fallback: string) {
  const msg = err instanceof Error ? err.message : fallback;
  if (/429|quota|RESOURCE_EXHAUSTED|rate limit/i.test(msg)) {
    res.status(429).json({ error: 'Kuota layanan AI sedang sibuk. Coba beberapa saat lagi.' });
    return;
  }
  if (/tidak ditemukan/i.test(msg)) {
    res.status(404).json({ error: msg });
    return;
  }
  if (/tidak valid|belum memiliki teks|wajib|Pilih dokumen/i.test(msg)) {
    res.status(400).json({ error: msg });
    return;
  }
  if (/belum terkonfigurasi/i.test(msg)) {
    res.status(503).json({ error: msg });
    return;
  }
  console.error('[Stage8 Learning]', msg);
  res.status(502).json({ error: fallback });
}

// ---- Mind Maps ----

const nodeColorSchema = z.enum(['indigo', 'violet', 'blue', 'emerald', 'amber', 'rose', 'cyan']);

const generateMindMapSchema = z.object({
  docId: z.string().max(128).nullable().optional(),
  chapterFilter: z.string().max(200).nullable().optional(),
  customText: z.string().max(16000).nullable().optional(),
  folder: z.string().max(80).optional(),
});

const patchMindMapSchema = z.object({
  title: z.string().min(1).max(120).optional(),
  folder: z.string().max(80).optional(),
  summary: z.string().max(2000).optional(),
  nodes: z
    .array(
      z.object({
        id: z.string().min(1).max(80),
        parentId: z.string().max(80).nullable(),
        title: z.string().min(1).max(120),
        description: z.string().max(400),
        color: nodeColorSchema,
        collapsed: z.boolean().optional(),
        chapterTitle: z.string().max(160).optional(),
        pageRef: z.number().int().positive().nullable().optional(),
        isArabic: z.boolean().optional(),
      })
    )
    .max(300)
    .optional(),
  crossLinks: z
    .array(
      z.object({
        id: z.string().min(1).max(80),
        fromId: z.string().min(1).max(80),
        toId: z.string().min(1).max(80),
        label: z.string().max(80),
      })
    )
    .max(50)
    .optional(),
});

export function getMindMaps(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  res.json({ items: listMindMapCollections(uid) });
}

export function getMindMapDetail(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  const item = loadMindMapCollection(uid, req.params.id);
  if (!item) {
    res.status(404).json({ error: 'Mind Map tidak ditemukan.' });
    return;
  }
  res.json({ item });
}

export async function postGenerateMindMap(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  const parsed = generateMindMapSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Input mind map tidak valid.' });
    return;
  }
  try {
    const item = await generateMindMapFromDoc({
      uid,
      docId: parsed.data.docId,
      chapterFilter: parsed.data.chapterFilter,
      customText: parsed.data.customText,
      folder: parsed.data.folder,
    });
    saveMindMapCollection(item);
    res.status(201).json({ item });
  } catch (err) {
    handleLearningError(res, err, 'Gagal membuat Mind Map AI.');
  }
}

export function patchMindMap(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  const existing = loadMindMapCollection(uid, req.params.id);
  if (!existing) {
    res.status(404).json({ error: 'Mind Map tidak ditemukan.' });
    return;
  }
  const parsed = patchMindMapSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Perubahan mind map tidak valid.' });
    return;
  }
  const updated = {
    ...existing,
    ...parsed.data,
    nodes: (parsed.data.nodes ?? existing.nodes).map((n) => ({
      ...n,
      color: n.color as MindMapNodeColor,
    })),
    updatedAt: new Date().toISOString(),
  };
  saveMindMapCollection(updated);
  res.json({ item: updated });
}

export function removeMindMap(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  const ok = deleteMindMapCollection(uid, req.params.id);
  if (!ok) {
    res.status(404).json({ error: 'Mind Map tidak ditemukan.' });
    return;
  }
  res.json({ deleted: true });
}

// ---- Spaced Repetition Flashcards (SM-2) ----

const cardTypeSchema = z.enum([
  'qa',
  'definition',
  'academic_term',
  'arabic_vocab',
  'mufradat',
  'nahwu',
  'sharaf',
  'concept',
  'figure_event',
]);

const generateFlashcardsSchema = z.object({
  docId: z.string().max(128).nullable().optional(),
  chapterFilter: z.string().max(200).nullable().optional(),
  customText: z.string().max(16000).nullable().optional(),
  count: z.number().int().min(3).max(20).optional(),
  deckName: z.string().max(120).optional(),
  folder: z.string().max(80).optional(),
  focusMode: z
    .enum(['general', 'arabic_vocab', 'mufradat', 'nahwu', 'sharaf', 'definition', 'figure_event'])
    .optional(),
});

const createFlashcardSchema = z.object({
  deck: z.string().min(1).max(120),
  folder: z.string().max(80).optional(),
  cardType: cardTypeSchema.optional(),
  front: z.string().min(1).max(1000),
  back: z.string().min(1).max(2000),
  explanation: z.string().max(2000).optional(),
  arabicText: z.string().max(1000).optional(),
  docId: z.string().max(128).nullable().optional(),
  documentTitle: z.string().max(200).nullable().optional(),
  pageRef: z.number().int().positive().nullable().optional(),
});

const updateFlashcardSchema = createFlashcardSchema.partial();

const reviewFlashcardSchema = z.object({
  rating: z.enum(['again', 'hard', 'good', 'easy']),
  studySeconds: z.number().int().min(1).max(300).optional(),
});

export function getFlashcards(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  const now = new Date();
  const cards = listSpacedFlashcards(uid).map((c) => ({
    ...c,
    isDueToday: isCardDueToday(c.sm2, now),
    isOverdue: isCardOverdue(c.sm2, now),
    previewIntervals: previewSm2Intervals(c.sm2, now),
  }));
  res.json({ items: cards });
}

export async function postGenerateFlashcards(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  const parsed = generateFlashcardsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Input generator flashcard tidak valid.' });
    return;
  }
  try {
    const result = await generateFlashcardsFromDoc({
      uid,
      docId: parsed.data.docId,
      chapterFilter: parsed.data.chapterFilter,
      customText: parsed.data.customText,
      count: parsed.data.count,
      deckName: parsed.data.deckName,
      folder: parsed.data.folder,
      focusMode: parsed.data.focusMode,
    });
    upsertSpacedFlashcards(uid, result.cards);
    res.status(201).json({
      deckName: result.deckName,
      addedCount: result.cards.length,
      items: result.cards,
      model: result.model,
    });
  } catch (err) {
    handleLearningError(res, err, 'Gagal membuat flashcard AI.');
  }
}

export function postCreateFlashcard(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  const parsed = createFlashcardSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Data flashcard tidak valid.' });
    return;
  }
  const now = new Date();
  const nowIso = now.toISOString();
  const card: SpacedFlashcard = {
    id: `sfc_${crypto.randomBytes(5).toString('hex')}`,
    uid,
    deck: parsed.data.deck.trim(),
    folder: parsed.data.folder?.trim() || 'Umum',
    cardType: (parsed.data.cardType ?? 'qa') as FlashcardType,
    front: parsed.data.front.trim(),
    back: parsed.data.back.trim(),
    explanation: parsed.data.explanation?.trim() || undefined,
    arabicText: parsed.data.arabicText?.trim() || undefined,
    docId: parsed.data.docId ?? null,
    documentTitle: parsed.data.documentTitle ?? null,
    pageRef: parsed.data.pageRef ?? null,
    sm2: createInitialSm2State(now),
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  upsertSpacedFlashcards(uid, [card]);
  res.status(201).json({ item: card });
}

export function patchFlashcard(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  const parsed = updateFlashcardSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Data perubahan flashcard tidak valid.' });
    return;
  }
  const list = listSpacedFlashcards(uid);
  const idx = list.findIndex((c) => c.id === req.params.id);
  if (idx < 0) {
    res.status(404).json({ error: 'Flashcard tidak ditemukan.' });
    return;
  }
  list[idx] = {
    ...list[idx],
    ...parsed.data,
    updatedAt: new Date().toISOString(),
  };
  saveSpacedFlashcards(uid, list);
  res.json({ item: list[idx] });
}

export function postReviewFlashcard(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  const parsed = reviewFlashcardSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Penilaian review SM-2 tidak valid.' });
    return;
  }
  const list = listSpacedFlashcards(uid);
  const idx = list.findIndex((c) => c.id === req.params.id);
  if (idx < 0) {
    res.status(404).json({ error: 'Flashcard tidak ditemukan.' });
    return;
  }
  const now = new Date();
  const nextSm2 = computeNextSm2(list[idx].sm2, parsed.data.rating as Sm2Rating, now);
  list[idx] = {
    ...list[idx],
    sm2: nextSm2,
    updatedAt: now.toISOString(),
  };
  saveSpacedFlashcards(uid, list);
  incrementReviewMeta(uid, parsed.data.studySeconds ?? 15);
  res.json({
    item: {
      ...list[idx],
      isDueToday: isCardDueToday(nextSm2, now),
      isOverdue: isCardOverdue(nextSm2, now),
      previewIntervals: previewSm2Intervals(nextSm2, now),
    },
  });
}

export function removeFlashcard(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  const ok = deleteSpacedFlashcard(uid, req.params.id);
  if (!ok) {
    res.status(404).json({ error: 'Flashcard tidak ditemukan.' });
    return;
  }
  res.json({ deleted: true });
}

// ---- Quizzes & Exams ----

const qTypeSchema = z.enum([
  'multiple_choice',
  'true_false',
  'short_answer',
  'matching',
  'open_ended',
  'case_study',
]);

const generateQuizSchema = z.object({
  kind: z.enum(['quiz', 'exam']),
  docId: z.string().max(128).nullable().optional(),
  chapterFilter: z.string().max(200).nullable().optional(),
  customText: z.string().max(16000).nullable().optional(),
  count: z.number().int().min(3).max(20).optional(),
  difficulty: z.enum(['easy', 'medium', 'hard', 'expert']),
  questionTypes: z.array(qTypeSchema).min(1).max(6),
  arabicFocus: z
    .enum([
      'none',
      'arabic_tasrif',
      'arabic_irab',
      'arabic_nahwu',
      'arabic_sharaf',
      'arabic_translate',
      'arabic_kitab',
      'arabic_definition',
    ])
    .optional(),
  durationMinutes: z.number().int().min(1).max(180).optional(),
  folder: z.string().max(80).optional(),
});

const submitAttemptSchema = z.object({
  examMode: z.enum(['practice', 'exam', 'timed_exam', 'oral_exam']),
  durationSeconds: z.number().int().min(0).max(14400),
  answers: z.record(
    z.string(),
    z.object({
      selectedIndex: z.number().int().min(0).max(10).optional(),
      textAnswer: z.string().max(5000).optional(),
      matchingMap: z.record(z.string(), z.string()).optional(),
    })
  ),
});

const draftSchema = z.object({
  examMode: z.enum(['practice', 'exam', 'timed_exam', 'oral_exam']),
  questionOrder: z.array(z.string()).max(100),
  answers: z.record(
    z.string(),
    z.object({
      selectedIndex: z.number().int().min(0).max(10).optional(),
      textAnswer: z.string().max(5000).optional(),
      matchingMap: z.record(z.string(), z.string()).optional(),
    })
  ),
  elapsedSeconds: z.number().int().min(0).max(14400),
  remainingSeconds: z.number().int().min(0).max(14400),
});

export function getQuizzes(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  res.json({ items: listQuizCollections(uid) });
}

export function getQuizDetail(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  const item = loadQuizCollection(uid, req.params.id);
  if (!item) {
    res.status(404).json({ error: 'Koleksi kuis/ujian tidak ditemukan.' });
    return;
  }
  const draft = loadExamDraft(uid, req.params.id);
  res.json({ item, draft });
}

export async function postGenerateQuiz(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  const parsed = generateQuizSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Input generator kuis/ujian tidak valid.' });
    return;
  }
  try {
    const item = await generateQuizOrExamFromDoc({
      uid,
      kind: parsed.data.kind,
      docId: parsed.data.docId,
      chapterFilter: parsed.data.chapterFilter,
      customText: parsed.data.customText,
      count: parsed.data.count,
      difficulty: parsed.data.difficulty as QuizDifficulty,
      questionTypes: parsed.data.questionTypes as QuizQuestionType[],
      arabicFocus: parsed.data.arabicFocus,
      durationMinutes: parsed.data.durationMinutes,
      folder: parsed.data.folder,
    });
    saveQuizCollection(item);
    res.status(201).json({ item });
  } catch (err) {
    handleLearningError(res, err, 'Gagal membuat kuis/ujian AI.');
  }
}

export function removeQuiz(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  const ok = deleteQuizCollection(uid, req.params.id);
  if (!ok) {
    res.status(404).json({ error: 'Koleksi kuis/ujian tidak ditemukan.' });
    return;
  }
  deleteExamDraft(uid, req.params.id);
  res.json({ deleted: true });
}

export function putSaveExamDraft(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  const col = loadQuizCollection(uid, req.params.id);
  if (!col) {
    res.status(404).json({ error: 'Koleksi ujian tidak ditemukan.' });
    return;
  }
  const parsed = draftSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Draft jawaban tidak valid.' });
    return;
  }
  saveExamDraft({
    uid,
    collectionId: col.id,
    examMode: parsed.data.examMode as ExamMode,
    questionOrder: parsed.data.questionOrder,
    answers: parsed.data.answers as Record<string, UserQuestionAnswer>,
    elapsedSeconds: parsed.data.elapsedSeconds,
    remainingSeconds: parsed.data.remainingSeconds,
    updatedAt: new Date().toISOString(),
  });
  res.json({ saved: true });
}

export async function postSubmitQuizAttempt(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  const col = loadQuizCollection(uid, req.params.id);
  if (!col) {
    res.status(404).json({ error: 'Koleksi kuis/ujian tidak ditemukan.' });
    return;
  }
  const parsed = submitAttemptSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Jawaban ujian tidak valid.' });
    return;
  }
  try {
    const attempt = await gradeQuizOrExamAttempt({
      uid,
      collection: col,
      examMode: parsed.data.examMode as ExamMode,
      answers: parsed.data.answers as Record<string, UserQuestionAnswer>,
      durationSeconds: parsed.data.durationSeconds,
    });
    saveExamAttempt(attempt);
    deleteExamDraft(uid, col.id);
    res.status(201).json({ attempt });
  } catch (err) {
    handleLearningError(res, err, 'Gagal menilai jawaban kuis/ujian.');
  }
}

export function getQuizAttempts(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  res.json({ items: listExamAttempts(uid) });
}

export function getQuizAttemptDetail(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  const item = loadExamAttempt(uid, req.params.id);
  if (!item) {
    res.status(404).json({ error: 'Hasil ujian tidak ditemukan.' });
    return;
  }
  res.json({ item });
}

// ---- Question Generator ----

const generateQuestionsSchema = z.object({
  docId: z.string().max(128).nullable().optional(),
  chapterFilter: z.string().max(200).nullable().optional(),
  customText: z.string().max(16000).nullable().optional(),
  categories: z
    .array(
      z.enum([
        'comprehension',
        'analysis',
        'critical',
        'discussion',
        'memorization',
        'exam_prep',
      ])
    )
    .min(1)
    .max(6),
  count: z.number().int().min(4).max(18).optional(),
  folder: z.string().max(80).optional(),
});

export function getQuestionSets(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  res.json({ items: listQuestionBankSets(uid) });
}

export function getQuestionSetDetail(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  const item = loadQuestionBankSet(uid, req.params.id);
  if (!item) {
    res.status(404).json({ error: 'Koleksi pertanyaan tidak ditemukan.' });
    return;
  }
  res.json({ item });
}

export async function postGenerateQuestionSet(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  const parsed = generateQuestionsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Input generator pertanyaan tidak valid.' });
    return;
  }
  try {
    const item = await generateStudyQuestionsFromDoc({
      uid,
      docId: parsed.data.docId,
      chapterFilter: parsed.data.chapterFilter,
      customText: parsed.data.customText,
      categories: parsed.data.categories as StudyQuestionCategory[],
      count: parsed.data.count,
      folder: parsed.data.folder,
    });
    saveQuestionBankSet(item);
    res.status(201).json({ item });
  } catch (err) {
    handleLearningError(res, err, 'Gagal membuat pertanyaan belajar AI.');
  }
}

export function removeQuestionSet(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  const ok = deleteQuestionBankSet(uid, req.params.id);
  if (!ok) {
    res.status(404).json({ error: 'Koleksi pertanyaan tidak ditemukan.' });
    return;
  }
  res.json({ deleted: true });
}

// ---- Learning Dashboard Statistics ----

export function getLearningStats(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  res.json({ stats: computeLearningDashboardStats(uid) });
}
