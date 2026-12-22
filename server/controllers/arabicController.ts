import type { Request, Response } from 'express';
import { z } from 'zod';
import { loadJob } from '../services/documentStorageService.ts';
import {
  appendReadingPracticeLog,
  deleteArabicAnalysis,
  deleteArabicVocab,
  listArabicAnalyses,
  listArabicVocab,
  listReadingPracticeLogs,
  loadArabicAnalysis,
  saveArabicAnalysis,
  toggleArabicVocabFavorite,
  upsertArabicVocab,
} from '../services/arabicStorageService.ts';
import {
  analyzeArabicSharaf,
  analyzeArabicText,
  enrichArabicVocabulary,
  evaluateArabicReading,
  explainArabicWord,
  generateArabicHarakat,
  generateKitabSyarah,
  stripArabicHarakat,
} from '../services/geminiArabicService.ts';
import type { ArabicSourceRef } from '../services/arabicTypes.ts';

function requireUid(req: Request, res: Response): string | null {
  const uid = req.authUser?.uid;
  if (!uid) {
    res.status(401).json({ error: 'Akses ditolak. Silakan login terlebih dahulu.', code: 'AUTH_REQUIRED' });
    return null;
  }
  return uid;
}

function mapArabicError(res: Response, err: unknown, fallbackMsg: string): void {
  const msg = err instanceof Error ? err.message : String(err);
  if (/429|RESOURCE_EXHAUSTED|quota|rate limit|Kuota/i.test(msg)) {
    res.status(429).json({ error: 'Kuota AI Bahasa Arab sedang penuh sementara. Coba lagi beberapa saat lagi.' });
    return;
  }
  if (/belum terkonfigurasi|GEMINI_API_KEY|API_KEY/i.test(msg)) {
    res.status(503).json({ error: 'Layanan AI Bahasa Arab belum terkonfigurasi di server.' });
    return;
  }
  if (/tidak ditemukan/i.test(msg)) {
    res.status(404).json({ error: msg });
    return;
  }
  res.status(502).json({ error: fallbackMsg });
}

function resolveSourceRef(
  uid: string,
  input?: {
    docId?: string | null;
    documentTitle?: string | null;
    pageNumber?: number | null;
    chapterTitle?: string | null;
  }
): ArabicSourceRef {
  if (input?.docId) {
    const job = loadJob(uid, input.docId);
    if (job && job.uid === uid) {
      return {
        docId: job.docId,
        documentTitle: job.title,
        pageNumber: input.pageNumber ?? null,
        chapterTitle: input.chapterTitle ?? null,
        isFromDocument: true,
      };
    }
  }
  return {
    docId: null,
    documentTitle: input?.documentTitle?.trim() || null,
    pageNumber: input?.pageNumber ?? null,
    chapterTitle: input?.chapterTitle ?? null,
    isFromDocument: false,
  };
}

const sourceRefSchema = z
  .object({
    docId: z.string().max(80).optional().nullable(),
    documentTitle: z.string().max(200).optional().nullable(),
    pageNumber: z.number().int().min(1).max(10000).optional().nullable(),
    chapterTitle: z.string().max(200).optional().nullable(),
  })
  .optional();

const analyzeSchema = z.object({
  title: z.string().max(160).optional(),
  text: z.string().trim().min(2).max(8000),
  sourceRef: sourceRefSchema,
});

const wordSchema = z.object({
  word: z.string().trim().min(1).max(100),
  sentenceContext: z.string().max(1500).default(''),
});

const sharafSchema = z.object({
  word: z.string().trim().min(1).max(200),
  context: z.string().max(800).default(''),
});

const harakatSchema = z.object({
  text: z.string().trim().min(2).max(5000),
});

const updateHarakatSchema = z.object({
  vocalizedText: z.string().trim().min(1).max(8000),
});

const syarahSchema = z.object({
  text: z.string().trim().min(3).max(6000),
  level: z.enum(['sederhana', 'menengah', 'mendalam', 'akademik']).default('menengah'),
  sourceRef: sourceRefSchema,
});

const vocabAddSchema = z.object({
  word: z.string().trim().min(1).max(100),
  context: z.string().max(500).default(''),
  sourceTitle: z.string().max(200).optional(),
  enrichWithAi: z.boolean().default(true),
  manualMeaning: z.string().max(300).optional(),
});

// ---- Handlers ----

export function getArabicAnalyses(req: Request, res: Response) {
  const uid = requireUid(req, res);
  if (!uid) return;
  res.json({ analyses: listArabicAnalyses(uid) });
}

export function getArabicAnalysisDetail(req: Request, res: Response) {
  const uid = requireUid(req, res);
  if (!uid) return;
  const item = loadArabicAnalysis(uid, String(req.params.id || ''));
  if (!item) {
    res.status(404).json({ error: 'Riwayat analisis Arab tidak ditemukan.' });
    return;
  }
  res.json({ analysis: item });
}

export function removeArabicAnalysis(req: Request, res: Response) {
  const uid = requireUid(req, res);
  if (!uid) return;
  const ok = deleteArabicAnalysis(uid, String(req.params.id || ''));
  if (!ok) {
    res.status(404).json({ error: 'Riwayat analisis Arab tidak ditemukan.' });
    return;
  }
  res.json({ deleted: true });
}

export async function postAnalyzeArabicText(req: Request, res: Response) {
  const uid = requireUid(req, res);
  if (!uid) return;
  const parsed = analyzeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Teks Arab minimal 2 karakter dan maksimal 8000 karakter.' });
    return;
  }
  try {
    const sourceRef = resolveSourceRef(uid, parsed.data.sourceRef);
    const analysis = await analyzeArabicText({
      uid,
      title: parsed.data.title,
      text: parsed.data.text,
      sourceRef,
    });
    saveArabicAnalysis(analysis);
    res.json({ analysis });
  } catch (err) {
    mapArabicError(res, err, 'Gagal menganalisis teks Arab. Silakan coba lagi.');
  }
}

export async function postExplainArabicWord(req: Request, res: Response) {
  const uid = requireUid(req, res);
  if (!uid) return;
  const parsed = wordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Kata target tidak valid.' });
    return;
  }
  try {
    const result = await explainArabicWord(parsed.data.word, parsed.data.sentenceContext);
    res.json({ wordDetail: result });
  } catch (err) {
    mapArabicError(res, err, 'Gagal menjelaskan kata Arab tersebut.');
  }
}

export async function postAnalyzeArabicSharaf(req: Request, res: Response) {
  const uid = requireUid(req, res);
  if (!uid) return;
  const parsed = sharafSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Kata atau frasa untuk analisis sharaf tidak valid.' });
    return;
  }
  try {
    const sharaf = await analyzeArabicSharaf(parsed.data.word, parsed.data.context);
    res.json({ sharaf });
  } catch (err) {
    mapArabicError(res, err, 'Gagal melakukan analisis sharaf.');
  }
}

export async function postGenerateArabicHarakat(req: Request, res: Response) {
  const uid = requireUid(req, res);
  if (!uid) return;
  const parsed = harakatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Teks Arab untuk harakat tidak valid.' });
    return;
  }
  try {
    const harakat = await generateArabicHarakat(parsed.data.text);
    res.json({ harakat });
  } catch (err) {
    mapArabicError(res, err, 'Gagal menghasilkan harakat otomatis.');
  }
}

export function patchArabicAnalysisHarakat(req: Request, res: Response) {
  const uid = requireUid(req, res);
  if (!uid) return;
  const item = loadArabicAnalysis(uid, String(req.params.id || ''));
  if (!item) {
    res.status(404).json({ error: 'Riwayat analisis Arab tidak ditemukan.' });
    return;
  }
  const parsed = updateHarakatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Teks berharakat tidak valid.' });
    return;
  }
  item.vocalizedText = parsed.data.vocalizedText;
  item.plainText = stripArabicHarakat(parsed.data.vocalizedText);
  item.updatedAt = new Date().toISOString();
  saveArabicAnalysis(item);
  res.json({ analysis: item });
}

export async function postKitabSyarah(req: Request, res: Response) {
  const uid = requireUid(req, res);
  if (!uid) return;
  const parsed = syarahSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Input syarah kitab tidak valid.' });
    return;
  }
  try {
    const sourceRef = resolveSourceRef(uid, parsed.data.sourceRef);
    const syarah = await generateKitabSyarah({
      text: parsed.data.text,
      level: parsed.data.level,
      sourceRef,
    });
    res.json({ syarah });
  } catch (err) {
    mapArabicError(res, err, 'Gagal menyusun syarah kitab.');
  }
}

export function getArabicVocabList(req: Request, res: Response) {
  const uid = requireUid(req, res);
  if (!uid) return;
  res.json({ vocab: listArabicVocab(uid) });
}

export async function postAddArabicVocab(req: Request, res: Response) {
  const uid = requireUid(req, res);
  if (!uid) return;
  const parsed = vocabAddSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Kosakata tidak valid.' });
    return;
  }
  try {
    let entry;
    if (parsed.data.enrichWithAi) {
      entry = await enrichArabicVocabulary(
        uid,
        parsed.data.word,
        parsed.data.context,
        parsed.data.sourceTitle
      );
    } else {
      entry = {
        id: `voc-${Date.now().toString(36)}`,
        uid,
        word: parsed.data.word,
        vocalized: parsed.data.word,
        transliteration: '',
        meaning: parsed.data.manualMeaning || '',
        wordType: '',
        root: '—',
        exampleArabic: '',
        exampleMeaning: '',
        synonyms: [],
        antonyms: [],
        derivatives: [],
        sourceTitle: parsed.data.sourceTitle,
        favorite: false,
        createdAt: new Date().toISOString(),
      };
    }
    const list = upsertArabicVocab(uid, entry);
    res.json({ item: entry, vocab: list });
  } catch (err) {
    mapArabicError(res, err, 'Gagal menyimpan kosakata Arab.');
  }
}

export function patchArabicVocabFavorite(req: Request, res: Response) {
  const uid = requireUid(req, res);
  if (!uid) return;
  const updated = toggleArabicVocabFavorite(uid, String(req.params.id || ''));
  if (!updated) {
    res.status(404).json({ error: 'Kosakata tidak ditemukan.' });
    return;
  }
  res.json({ item: updated });
}

export function removeArabicVocab(req: Request, res: Response) {
  const uid = requireUid(req, res);
  if (!uid) return;
  const ok = deleteArabicVocab(uid, String(req.params.id || ''));
  if (!ok) {
    res.status(404).json({ error: 'Kosakata tidak ditemukan.' });
    return;
  }
  res.json({ deleted: true });
}

export function getReadingPracticeLogs(req: Request, res: Response) {
  const uid = requireUid(req, res);
  if (!uid) return;
  res.json({ logs: listReadingPracticeLogs(uid) });
}

export async function postEvaluateReadingPractice(req: Request, res: Response) {
  const uid = requireUid(req, res);
  if (!uid) return;
  const file = req.file;
  const targetText = typeof req.body?.targetText === 'string' ? req.body.targetText.trim() : '';

  if (!targetText || targetText.length < 2) {
    res.status(400).json({ error: 'Teks Arab target untuk latihan membaca wajib diisi.' });
    return;
  }
  if (!file || !file.buffer || file.buffer.length < 100) {
    res.status(400).json({ error: 'Rekaman suara tidak ditemukan atau terlalu pendek.' });
    return;
  }

  try {
    const result = await evaluateArabicReading({
      targetText,
      audioBase64: file.buffer.toString('base64'),
      mimeType: file.mimetype || 'audio/webm',
    });
    appendReadingPracticeLog(uid, result);
    res.json({ result });
  } catch (err) {
    mapArabicError(res, err, 'Gagal mengevaluasi bacaan suara Arab.');
  }
}
