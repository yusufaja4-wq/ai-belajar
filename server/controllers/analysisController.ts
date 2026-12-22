import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { AppError } from '../middleware/errorHandler.ts';
import { loadJob } from '../services/documentStorageService.ts';
import {
  deleteInteraction,
  loadAnalysisRecord,
  loadInteractions,
} from '../services/analysisStorageService.ts';
import { enqueueAnalysisJob, isAnalysisJobRunning } from '../services/analysisJobRunner.ts';
import {
  isGeminiAnalysisAvailable,
  runInteractiveAnalysisAction,
  runPageRangeSummary,
  runTargetedChapterAnalysis,
} from '../services/geminiAnalysisService.ts';

const DOC_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

function assertUidAndDocId(req: Request): { uid: string; docId: string } {
  const uid = req.authUser?.uid;
  if (!uid || !DOC_ID_RE.test(uid)) {
    throw new AppError('Akses ditolak. Silakan login terlebih dahulu.', 401, 'AUTH_REQUIRED');
  }
  const docId = String(req.params.docId ?? '');
  if (!DOC_ID_RE.test(docId)) {
    throw new AppError('ID dokumen tidak valid.', 400, 'INVALID_DOC_ID');
  }
  const job = loadJob(uid, docId);
  if (!job) {
    throw new AppError('Dokumen tidak ditemukan pada akun Anda.', 404, 'DOC_NOT_FOUND');
  }
  return { uid, docId };
}

function toAnalysisAppError(err: unknown): unknown {
  if (err instanceof AppError) return err;
  if (!(err instanceof Error)) return err;
  const msg = err.message || '';
  if (/kuota harian|rate limit|429|RESOURCE_EXHAUSTED/i.test(msg)) {
    return new AppError(msg, 429, 'AI_QUOTA_EXCEEDED');
  }
  if (/belum terkonfigurasi|GEMINI_API_KEY/i.test(msg)) {
    return new AppError(msg, 503, 'AI_UNAVAILABLE');
  }
  if (/tidak ditemukan/i.test(msg)) {
    return new AppError(msg, 404, 'NOT_FOUND');
  }
  if (/belum selesai|maksimal 15 halaman|tidak ada teks/i.test(msg)) {
    return new AppError(msg, 400, 'INVALID_STATE');
  }
  if (/kosong dari layanan AI|Format JSON hasil analisis/i.test(msg)) {
    return new AppError(msg, 502, 'AI_BAD_RESPONSE');
  }
  return err;
}

const StartAnalysisSchema = z.object({
  forceRestart: z.boolean().optional(),
});

const PageSummarySchema = z.object({
  pageStart: z.number().int().min(1).max(5000),
  pageEnd: z.number().int().min(1).max(5000),
  depth: z.enum(['mudah', 'menengah', 'mendalam']).optional(),
});

const ChapterAnalysisSchema = z.object({
  chapterTitle: z.string().trim().min(1).max(220),
  pageStart: z.number().int().min(1).max(5000),
  pageEnd: z.number().int().min(1).max(5000),
  depth: z.enum(['mudah', 'menengah', 'mendalam']).optional(),
});

const InteractSchema = z.object({
  action: z.enum(['reexplain', 'shorter', 'deeper', 'examples', 'compare', 'questions']),
  topic: z.string().trim().max(300).optional(),
  conceptA: z.string().trim().max(180).optional(),
  conceptB: z.string().trim().max(180).optional(),
  depth: z.enum(['mudah', 'menengah', 'mendalam']).optional(),
  pageStart: z.number().int().min(1).max(5000).optional(),
  pageEnd: z.number().int().min(1).max(5000).optional(),
});

export function getDocumentAnalysis(req: Request, res: Response, next: NextFunction) {
  try {
    const { uid, docId } = assertUidAndDocId(req);
    const analysis = loadAnalysisRecord(uid, docId);
    const interactions = loadInteractions(uid, docId);
    res.json({
      analysis,
      interactions,
      running: isAnalysisJobRunning(uid, docId),
      aiAvailable: isGeminiAnalysisAvailable(),
    });
  } catch (err) {
    next(err);
  }
}

export function startDocumentAnalysis(req: Request, res: Response, next: NextFunction) {
  try {
    const { uid, docId } = assertUidAndDocId(req);
    if (!isGeminiAnalysisAvailable()) {
      throw new AppError(
        'Layanan AI belum terkonfigurasi di server. Pastikan GEMINI_API_KEY aktif.',
        503,
        'AI_UNAVAILABLE'
      );
    }
    const parsed = StartAnalysisSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      throw new AppError('Parameter analisis tidak valid.', 400, 'VALIDATION_ERROR');
    }

    const record = enqueueAnalysisJob(uid, docId, {
      forceRestart: Boolean(parsed.data.forceRestart),
    });
    res.status(202).json({
      analysis: record,
      running: true,
      aiAvailable: true,
    });
  } catch (err) {
    next(toAnalysisAppError(err));
  }
}

export async function createPageSummary(req: Request, res: Response, next: NextFunction) {
  try {
    const { uid, docId } = assertUidAndDocId(req);
    if (!isGeminiAnalysisAvailable()) {
      throw new AppError('Layanan AI belum terkonfigurasi di server.', 503, 'AI_UNAVAILABLE');
    }
    const parsed = PageSummarySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      throw new AppError('Rentang halaman tidak valid.', 400, 'VALIDATION_ERROR');
    }
    if (parsed.data.pageEnd < parsed.data.pageStart) {
      throw new AppError('Halaman akhir tidak boleh lebih kecil dari halaman awal.', 400, 'VALIDATION_ERROR');
    }

    const interaction = await runPageRangeSummary(
      uid,
      docId,
      parsed.data.pageStart,
      parsed.data.pageEnd,
      parsed.data.depth ?? 'menengah'
    );
    res.status(201).json({ interaction });
  } catch (err) {
    next(toAnalysisAppError(err));
  }
}

export async function createChapterAnalysis(req: Request, res: Response, next: NextFunction) {
  try {
    const { uid, docId } = assertUidAndDocId(req);
    if (!isGeminiAnalysisAvailable()) {
      throw new AppError('Layanan AI belum terkonfigurasi di server.', 503, 'AI_UNAVAILABLE');
    }
    const parsed = ChapterAnalysisSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      throw new AppError('Parameter analisis bab tidak valid.', 400, 'VALIDATION_ERROR');
    }
    if (parsed.data.pageEnd < parsed.data.pageStart) {
      throw new AppError('Rentang halaman bab tidak valid.', 400, 'VALIDATION_ERROR');
    }

    const interaction = await runTargetedChapterAnalysis(uid, docId, {
      chapterTitle: parsed.data.chapterTitle,
      pageStart: parsed.data.pageStart,
      pageEnd: parsed.data.pageEnd,
      depth: parsed.data.depth ?? 'menengah',
    });
    res.status(201).json({ interaction });
  } catch (err) {
    next(toAnalysisAppError(err));
  }
}

export async function createInteractiveAnalysis(req: Request, res: Response, next: NextFunction) {
  try {
    const { uid, docId } = assertUidAndDocId(req);
    if (!isGeminiAnalysisAvailable()) {
      throw new AppError('Layanan AI belum terkonfigurasi di server.', 503, 'AI_UNAVAILABLE');
    }
    const parsed = InteractSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      throw new AppError('Permintaan analisis interaktif tidak valid.', 400, 'VALIDATION_ERROR');
    }
    if (parsed.data.action === 'compare' && (!parsed.data.conceptA || !parsed.data.conceptB)) {
      throw new AppError('Masukkan kedua konsep yang ingin dibandingkan.', 400, 'VALIDATION_ERROR');
    }

    const interaction = await runInteractiveAnalysisAction(uid, docId, parsed.data);
    res.status(201).json({ interaction });
  } catch (err) {
    next(toAnalysisAppError(err));
  }
}

export function removeAnalysisInteraction(req: Request, res: Response, next: NextFunction) {
  try {
    const { uid, docId } = assertUidAndDocId(req);
    const interactionId = String(req.params.interactionId ?? '');
    if (!DOC_ID_RE.test(interactionId)) {
      throw new AppError('ID riwayat analisis tidak valid.', 400, 'INVALID_ID');
    }
    const interactions = deleteInteraction(uid, docId, interactionId);
    res.json({ interactions });
  } catch (err) {
    next(err);
  }
}
