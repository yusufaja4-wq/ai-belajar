import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { AppError } from '../middleware/errorHandler.ts';
import { IS_SERVERLESS, loadJob } from '../services/documentStorageService.ts';
import {
  deleteInteraction,
  loadAnalysisRecord,
  loadInteractions,
} from '../services/analysisStorageService.ts';
import { enqueueAnalysisJob, isAnalysisJobRunning } from '../services/analysisJobRunner.ts';
import {
  isGeminiAnalysisAvailable,
  runFullDocumentAnalysis,
  runInteractiveAnalysisAction,
  runPageRangeSummary,
  runTargetedChapterAnalysis,
  type InlineDocumentArtifacts,
} from '../services/geminiAnalysisService.ts';
import { buildChunksFromPages, hasArabicText } from '../services/textStructureService.ts';
import type { FullAnalysisRecord } from '../services/analysisTypes.ts';
import type { ChapterItem, DocumentJobRecord, ExtractedPageRecord } from '../services/documentTypes.ts';

const DOC_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

function assertUidAndDocId(
  req: Request,
  options: { requireDiskJob?: boolean } = { requireDiskJob: true }
): { uid: string; docId: string; diskJob: DocumentJobRecord | null } {
  const uid = req.authUser?.uid;
  if (!uid || !DOC_ID_RE.test(uid)) {
    throw new AppError('Akses ditolak. Silakan login terlebih dahulu.', 401, 'AUTH_REQUIRED');
  }
  const docId = String(req.params.docId ?? '');
  if (!DOC_ID_RE.test(docId)) {
    throw new AppError('ID dokumen tidak valid.', 400, 'INVALID_DOC_ID');
  }
  const diskJob = loadJob(uid, docId);
  if (options.requireDiskJob && !diskJob) {
    throw new AppError('Dokumen tidak ditemukan pada akun Anda.', 404, 'DOC_NOT_FOUND');
  }
  return { uid, docId, diskJob };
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

const ClientDocumentContextSchema = z.object({
  title: z.string().trim().min(1).max(200),
  fileName: z.string().trim().min(1).max(240).optional(),
  fileType: z.enum(['PDF', 'DOCX', 'PPTX', 'TXT', 'JPG', 'PNG']).optional(),
  category: z.string().trim().max(100).optional(),
  totalPages: z.number().int().min(1).max(5000).optional(),
  hasArabic: z.boolean().optional(),
  detectedLanguages: z.array(z.string().max(16)).max(10).optional(),
  pages: z
    .array(
      z.object({
        pageNumber: z.number().int().min(1).max(5000),
        contentText: z.string().max(30000),
        sectionTitle: z.string().max(240).optional(),
        hasArabic: z.boolean().optional(),
      })
    )
    .min(1)
    .max(500),
  chapters: z
    .array(
      z.object({
        id: z.string().max(128).optional(),
        title: z.string().max(240),
        level: z.number().int().min(1).max(4).optional(),
        pageNumber: z.number().int().min(1).max(5000),
      })
    )
    .max(120)
    .optional(),
});

type ClientDocumentContext = z.infer<typeof ClientDocumentContextSchema>;

function buildInlineArtifacts(
  uid: string,
  docId: string,
  ctx: ClientDocumentContext
): InlineDocumentArtifacts {
  const nowIso = new Date().toISOString();
  const pages: ExtractedPageRecord[] = ctx.pages
    .map((p) => {
      const contentText = p.contentText.trim();
      const pageArabic = Boolean(p.hasArabic || hasArabicText(contentText));
      return {
        pageNumber: p.pageNumber,
        contentText,
        ocrUsed: false,
        ocrStatus: 'not_needed' as const,
        hasArabic: pageArabic,
        direction: (pageArabic ? 'rtl' : 'ltr') as 'rtl' | 'ltr',
        unreadableCount: 0,
        extractionMethod: (ctx.fileType === 'TXT' ? 'txt' : ctx.fileType === 'DOCX' ? 'docx' : ctx.fileType === 'PPTX' ? 'pptx' : 'pdf_text') as ExtractedPageRecord['extractionMethod'],
        sectionTitle: p.sectionTitle,
        headings: [],
        charCount: contentText.length,
        detectedLanguages: pageArabic ? ['ar'] : ['id'],
        extractedAt: nowIso,
      };
    })
    .filter((p) => p.contentText.length > 0)
    .sort((a, b) => a.pageNumber - b.pageNumber);

  const chapters: ChapterItem[] = (ctx.chapters || []).map((c, idx) => ({
    id: c.id || `ch-${idx + 1}`,
    title: c.title,
    level: (c.level && c.level >= 1 && c.level <= 4 ? c.level : 1) as 1 | 2 | 3 | 4,
    pageNumber: c.pageNumber,
    orderIndex: idx,
  }));

  const hasArabic = Boolean(ctx.hasArabic || pages.some((p) => p.hasArabic));
  const totalPages = Math.max(ctx.totalPages || 0, pages.length || 1);
  const chunks = buildChunksFromPages(docId, ctx.title, pages, chapters);

  const job: DocumentJobRecord = {
    docId,
    uid,
    title: ctx.title,
    fileName: ctx.fileName || `${ctx.title}.pdf`,
    fileType: ctx.fileType || 'PDF',
    mimeType: 'application/pdf',
    fileSizeBytes: 0,
    sha256: `inline-${docId}`,
    category: ctx.category || 'Umum',
    folderId: null,
    storageKey: `local:${docId}`,
    processingStatus: 'completed',
    ocrStatus: 'not_needed',
    totalPages,
    processedPages: pages.length,
    lastProcessedPage: pages.length,
    progressPercent: 100,
    ocrPagesCount: 0,
    failedPages: [],
    totalChunks: chunks.length,
    chapterCount: chapters.length,
    hasArabic,
    detectedLanguages: ctx.detectedLanguages?.length
      ? ctx.detectedLanguages
      : hasArabic
      ? ['ar', 'id']
      : ['id'],
    forceOcr: false,
    errorMessage: null,
    previewText: pages.slice(0, 2).map((p) => p.contentText).join('\n\n').slice(0, 4000),
    createdAt: nowIso,
    updatedAt: nowIso,
    completedAt: nowIso,
  };

  return { job, pages, chapters, chunks };
}

const StartAnalysisSchema = z.object({
  forceRestart: z.boolean().optional(),
  documentContext: ClientDocumentContextSchema.optional(),
});

const PageSummarySchema = z.object({
  pageStart: z.number().int().min(1).max(5000),
  pageEnd: z.number().int().min(1).max(5000),
  depth: z.enum(['mudah', 'menengah', 'mendalam']).optional(),
  documentContext: ClientDocumentContextSchema.optional(),
});

const ChapterAnalysisSchema = z.object({
  chapterTitle: z.string().trim().min(1).max(220),
  pageStart: z.number().int().min(1).max(5000),
  pageEnd: z.number().int().min(1).max(5000),
  depth: z.enum(['mudah', 'menengah', 'mendalam']).optional(),
  documentContext: ClientDocumentContextSchema.optional(),
});

const InteractSchema = z.object({
  action: z.enum(['reexplain', 'shorter', 'deeper', 'examples', 'compare', 'questions']),
  topic: z.string().trim().max(300).optional(),
  conceptA: z.string().trim().max(180).optional(),
  conceptB: z.string().trim().max(180).optional(),
  depth: z.enum(['mudah', 'menengah', 'mendalam']).optional(),
  pageStart: z.number().int().min(1).max(5000).optional(),
  pageEnd: z.number().int().min(1).max(5000).optional(),
  documentContext: ClientDocumentContextSchema.optional(),
});

export function getDocumentAnalysis(req: Request, res: Response, next: NextFunction) {
  try {
    const { uid, docId, diskJob } = assertUidAndDocId(req, { requireDiskJob: false });
    if (!diskJob) {
      res.json({
        analysis: null,
        interactions: [],
        running: false,
        aiAvailable: isGeminiAnalysisAvailable(),
      });
      return;
    }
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

export async function startDocumentAnalysis(req: Request, res: Response, next: NextFunction) {
  try {
    const { uid, docId, diskJob } = assertUidAndDocId(req, { requireDiskJob: false });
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

    // Inline client-extracted text path (Vercel / browser IndexedDB / Firestore Starter Tier)
    if (parsed.data.documentContext || !diskJob) {
      if (!parsed.data.documentContext) {
        throw new AppError(
          'Teks hasil ekstraksi dokumen belum dikirim dari browser. Buka ulang dokumen lalu coba kembali.',
          400,
          'DOCUMENT_CONTEXT_REQUIRED'
        );
      }

      const inlineArtifacts = buildInlineArtifacts(uid, docId, parsed.data.documentContext);
      const now = new Date().toISOString();
      const initialRecord: FullAnalysisRecord = {
        uid,
        docId,
        documentTitle: inlineArtifacts.job.title,
        status: 'waiting',
        progressPercent: 5,
        currentStep: 'Menjalankan analisis AI langsung dari teks dokumen...',
        errorMessage: null,
        batchesCompleted: 0,
        totalBatches: 0,
        pagesCovered: 0,
        totalPages: inlineArtifacts.job.totalPages,
        source: 'ai_gemini',
        model: 'gemini-helium',
        bookSummary: null,
        chapterSummaries: [],
        keyPointExtractor: null,
        deepExplanation: null,
        arabicAnalysis: null,
        studyReport: null,
        externalKnowledgeNote: '',
        createdAt: now,
        updatedAt: now,
        completedAt: null,
      };

      const completed = await runFullDocumentAnalysis(initialRecord, {
        forceRestart: true,
        inlineArtifacts,
        skipPersistence: true,
      });

      res.status(200).json({
        analysis: completed,
        running: false,
        aiAvailable: true,
      });
      return;
    }

    // Stateful server disk path (local dev / Cloud Run)
    if (IS_SERVERLESS) {
      const now = new Date().toISOString();
      const initialRecord: FullAnalysisRecord = {
        uid,
        docId,
        documentTitle: diskJob.title,
        status: 'waiting',
        progressPercent: 5,
        currentStep: 'Menjalankan analisis AI...',
        errorMessage: null,
        batchesCompleted: 0,
        totalBatches: 0,
        pagesCovered: 0,
        totalPages: diskJob.totalPages,
        source: 'ai_gemini',
        model: 'gemini-helium',
        bookSummary: null,
        chapterSummaries: [],
        keyPointExtractor: null,
        deepExplanation: null,
        arabicAnalysis: null,
        studyReport: null,
        externalKnowledgeNote: '',
        createdAt: now,
        updatedAt: now,
        completedAt: null,
      };
      const completed = await runFullDocumentAnalysis(initialRecord, {
        forceRestart: Boolean(parsed.data.forceRestart),
        skipPersistence: true,
      });
      res.status(200).json({
        analysis: completed,
        running: false,
        aiAvailable: true,
      });
      return;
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
    const { uid, docId, diskJob } = assertUidAndDocId(req, { requireDiskJob: false });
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

    const useInline = Boolean(parsed.data.documentContext || !diskJob);
    if (useInline && !parsed.data.documentContext) {
      throw new AppError('Teks halaman tidak tersedia untuk diringkas.', 400, 'DOCUMENT_CONTEXT_REQUIRED');
    }

    const inlineArtifacts = parsed.data.documentContext
      ? buildInlineArtifacts(uid, docId, parsed.data.documentContext)
      : undefined;

    const interaction = await runPageRangeSummary(
      uid,
      docId,
      parsed.data.pageStart,
      parsed.data.pageEnd,
      parsed.data.depth ?? 'menengah',
      inlineArtifacts,
      useInline || IS_SERVERLESS
    );
    res.status(201).json({ interaction });
  } catch (err) {
    next(toAnalysisAppError(err));
  }
}

export async function createChapterAnalysis(req: Request, res: Response, next: NextFunction) {
  try {
    const { uid, docId, diskJob } = assertUidAndDocId(req, { requireDiskJob: false });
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

    const useInline = Boolean(parsed.data.documentContext || !diskJob);
    if (useInline && !parsed.data.documentContext) {
      throw new AppError('Teks bab tidak tersedia untuk dianalisis.', 400, 'DOCUMENT_CONTEXT_REQUIRED');
    }

    const inlineArtifacts = parsed.data.documentContext
      ? buildInlineArtifacts(uid, docId, parsed.data.documentContext)
      : undefined;

    const interaction = await runTargetedChapterAnalysis(
      uid,
      docId,
      {
        chapterTitle: parsed.data.chapterTitle,
        pageStart: parsed.data.pageStart,
        pageEnd: parsed.data.pageEnd,
        depth: parsed.data.depth ?? 'menengah',
      },
      inlineArtifacts,
      useInline || IS_SERVERLESS
    );
    res.status(201).json({ interaction });
  } catch (err) {
    next(toAnalysisAppError(err));
  }
}

export async function createInteractiveAnalysis(req: Request, res: Response, next: NextFunction) {
  try {
    const { uid, docId, diskJob } = assertUidAndDocId(req, { requireDiskJob: false });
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

    const useInline = Boolean(parsed.data.documentContext || !diskJob);
    if (useInline && !parsed.data.documentContext) {
      throw new AppError('Teks dokumen tidak tersedia untuk dianalisis.', 400, 'DOCUMENT_CONTEXT_REQUIRED');
    }

    const inlineArtifacts = parsed.data.documentContext
      ? buildInlineArtifacts(uid, docId, parsed.data.documentContext)
      : undefined;

    const interaction = await runInteractiveAnalysisAction(
      uid,
      docId,
      parsed.data,
      inlineArtifacts,
      useInline || IS_SERVERLESS
    );
    res.status(201).json({ interaction });
  } catch (err) {
    next(toAnalysisAppError(err));
  }
}

export function removeAnalysisInteraction(req: Request, res: Response, next: NextFunction) {
  try {
    const { uid, docId, diskJob } = assertUidAndDocId(req, { requireDiskJob: false });
    if (!diskJob) {
      res.json({ interactions: [] });
      return;
    }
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
