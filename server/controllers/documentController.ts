import crypto from 'crypto';
import fs from 'fs';
import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { AppError } from '../middleware/errorHandler.ts';
import {
  deleteDocumentStorage,
  getOriginalFilePath,
  listUserJobs,
  loadJob,
  mimeForFileType,
  readAllPages,
  readChapters,
  readChunks,
  sanitizeDisplayFileName,
  saveJob,
  saveOriginalFile,
  validateMagicBytes,
} from '../services/documentStorageService.ts';
import { enqueueDocumentJob } from '../services/documentJobRunner.ts';
import type { DocumentFileType, DocumentJobRecord } from '../services/documentTypes.ts';
import { isGeminiOcrAvailable } from '../services/geminiOcrService.ts';

const ALLOWED_EXT_MAP: Record<string, DocumentFileType> = {
  pdf: 'PDF',
  docx: 'DOCX',
  pptx: 'PPTX',
  txt: 'TXT',
  jpg: 'JPG',
  jpeg: 'JPG',
  png: 'PNG',
};

const VALID_ID = /^[a-zA-Z0-9_-]{1,128}$/;

const patchDocSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  category: z
    .enum([
      'Kitab Klasik',
      'Tafsir & Hadits',
      'Fiqih & Ushul',
      'Bahasa Arab',
      'Sains & Teknologi',
      'Umum',
    ])
    .optional(),
  folderId: z.string().max(128).nullable().optional(),
});

function requireOwnerUid(req: Request): string {
  const uid = req.authUser?.uid;
  if (!uid || !VALID_ID.test(uid)) {
    throw new AppError('Akses ditolak. Silakan login terlebih dahulu.', 401, 'AUTH_REQUIRED');
  }
  return uid;
}

function assertDocIdParam(raw: string): string {
  if (!raw || !VALID_ID.test(raw)) {
    throw new AppError('ID dokumen tidak valid.', 400, 'INVALID_DOC_ID');
  }
  return raw;
}

function escapeSnippet(text: string, query: string): string {
  const idx = text.toLowerCase().indexOf(query.toLowerCase());
  if (idx === -1) return text.slice(0, 180);
  const start = Math.max(0, idx - 60);
  const end = Math.min(text.length, idx + query.length + 120);
  return `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`;
}

export async function uploadDocuments(req: Request, res: Response, next: NextFunction) {
  try {
    const uid = requireOwnerUid(req);
    const files = Array.isArray(req.files) ? (req.files as Express.Multer.File[]) : [];
    if (files.length === 0) {
      throw new AppError('Tidak ada berkas yang diunggah.', 400, 'NO_FILES');
    }

    const defaultCategory =
      typeof req.body?.category === 'string' && req.body.category.trim()
        ? req.body.category.trim().slice(0, 60)
        : 'Kitab Klasik';
    const defaultFolderId =
      typeof req.body?.folderId === 'string' && req.body.folderId.trim()
        ? req.body.folderId.trim().slice(0, 128)
        : null;
    const forceOcr = req.body?.forceOcr === 'true' || req.body?.forceOcr === true;

    let customTitles: string[] = [];
    if (typeof req.body?.titles === 'string') {
      try {
        const parsed = JSON.parse(req.body.titles);
        if (Array.isArray(parsed)) customTitles = parsed.map((t) => String(t).trim().slice(0, 200));
      } catch {
        // Ignore malformed optional titles array
      }
    }

    const created: DocumentJobRecord[] = [];
    const rejected: Array<{ fileName: string; reason: string }> = [];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const safeName = sanitizeDisplayFileName(file.originalname);
      const ext = safeName.split('.').pop()?.toLowerCase() ?? '';
      const fileType = ALLOWED_EXT_MAP[ext];

      if (!fileType) {
        rejected.push({
          fileName: safeName,
          reason: 'Format tidak didukung. Gunakan PDF, DOCX, PPTX, TXT, JPG, atau PNG.',
        });
        continue;
      }

      if (!validateMagicBytes(file.buffer, fileType)) {
        rejected.push({
          fileName: safeName,
          reason: `Isi berkas tidak sesuai dengan format ${fileType}.`,
        });
        continue;
      }

      const docId = `doc-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
      const { storageKey, sha256 } = saveOriginalFile(uid, docId, fileType, file.buffer);
      const title =
        customTitles[i] ||
        safeName
          .replace(/\.[^.]+$/, '')
          .replace(/[-_]+/g, ' ')
          .trim()
          .slice(0, 200) ||
        safeName;

      const now = new Date().toISOString();
      const job: DocumentJobRecord = {
        docId,
        uid,
        title,
        fileName: safeName,
        fileType,
        mimeType: mimeForFileType(fileType),
        fileSizeBytes: file.size,
        sha256,
        category: defaultCategory,
        folderId: defaultFolderId,
        storageKey,
        processingStatus: 'waiting',
        ocrStatus: fileType === 'JPG' || fileType === 'PNG' ? 'pending' : 'not_needed',
        totalPages: fileType === 'JPG' || fileType === 'PNG' ? 1 : 0,
        processedPages: 0,
        lastProcessedPage: 0,
        progressPercent: 0,
        ocrPagesCount: 0,
        failedPages: [],
        totalChunks: 0,
        chapterCount: 0,
        hasArabic: false,
        detectedLanguages: [],
        forceOcr,
        errorMessage: null,
        previewText: '',
        createdAt: now,
        updatedAt: now,
        completedAt: null,
      };

      saveJob(job);
      enqueueDocumentJob(uid, docId, { forceOcr });
      created.push(job);
    }

    if (created.length === 0 && rejected.length > 0) {
      res.status(400).json({
        error: rejected.map((r) => `${r.fileName}: ${r.reason}`).join(' | '),
        code: 'UPLOAD_REJECTED',
        rejected,
      });
      return;
    }

    res.status(201).json({
      documents: created,
      rejected,
      ocrAvailable: isGeminiOcrAvailable(),
    });
  } catch (err) {
    next(err);
  }
}

export function listDocuments(req: Request, res: Response, next: NextFunction) {
  try {
    const uid = requireOwnerUid(req);
    const jobs = listUserJobs(uid);
    res.json({ documents: jobs, ocrAvailable: isGeminiOcrAvailable() });
  } catch (err) {
    next(err);
  }
}

export function getDocumentStatus(req: Request, res: Response, next: NextFunction) {
  try {
    const uid = requireOwnerUid(req);
    const docId = assertDocIdParam(req.params.docId);
    const job = loadJob(uid, docId);
    if (!job) {
      throw new AppError('Dokumen tidak ditemukan.', 404, 'NOT_FOUND');
    }
    res.json({ document: job, ocrAvailable: isGeminiOcrAvailable() });
  } catch (err) {
    next(err);
  }
}

export function getDocumentPages(req: Request, res: Response, next: NextFunction) {
  try {
    const uid = requireOwnerUid(req);
    const docId = assertDocIdParam(req.params.docId);
    const job = loadJob(uid, docId);
    if (!job) {
      throw new AppError('Dokumen tidak ditemukan.', 404, 'NOT_FOUND');
    }

    const allPages = readAllPages(uid, docId);
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';

    if (q) {
      const lowerQ = q.toLowerCase();
      const matches = allPages
        .filter((p) => p.contentText.toLowerCase().includes(lowerQ))
        .map((p) => ({
          pageNumber: p.pageNumber,
          sectionTitle: p.sectionTitle ?? null,
          direction: p.direction,
          snippet: escapeSnippet(p.contentText, q),
          matchCount: p.contentText.toLowerCase().split(lowerQ).length - 1,
        }));
      res.json({
        docId,
        query: q,
        totalMatches: matches.length,
        matches,
        totalPages: job.totalPages || allPages.length,
      });
      return;
    }

    const from = Math.max(1, Number(req.query.from) || 1);
    const to = Math.min(from + 199, Math.max(from, Number(req.query.to) || from + 49));
    const sliced = allPages.filter((p) => p.pageNumber >= from && p.pageNumber <= to);

    res.json({
      docId,
      totalPages: job.totalPages || allPages.length,
      extractedPages: allPages.length,
      pages: sliced,
    });
  } catch (err) {
    next(err);
  }
}

export function getDocumentChapters(req: Request, res: Response, next: NextFunction) {
  try {
    const uid = requireOwnerUid(req);
    const docId = assertDocIdParam(req.params.docId);
    const job = loadJob(uid, docId);
    if (!job) {
      throw new AppError('Dokumen tidak ditemukan.', 404, 'NOT_FOUND');
    }
    const chapters = readChapters(uid, docId);
    res.json({ docId, chapters });
  } catch (err) {
    next(err);
  }
}

export function getDocumentChunks(req: Request, res: Response, next: NextFunction) {
  try {
    const uid = requireOwnerUid(req);
    const docId = assertDocIdParam(req.params.docId);
    const job = loadJob(uid, docId);
    if (!job) {
      throw new AppError('Dokumen tidak ditemukan.', 404, 'NOT_FOUND');
    }
    const allChunks = readChunks(uid, docId);
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const filtered = q
      ? allChunks.filter((c) => c.contentText.toLowerCase().includes(q))
      : allChunks;
    const from = Math.max(0, Number(req.query.from) || 0);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 40));

    res.json({
      docId,
      totalChunks: filtered.length,
      chunks: filtered.slice(from, from + limit),
    });
  } catch (err) {
    next(err);
  }
}

export function streamOriginalFile(req: Request, res: Response, next: NextFunction) {
  try {
    const uid = requireOwnerUid(req);
    const docId = assertDocIdParam(req.params.docId);
    const job = loadJob(uid, docId);
    if (!job) {
      throw new AppError('Dokumen tidak ditemukan.', 404, 'NOT_FOUND');
    }
    const filePath = getOriginalFilePath(uid, job);
    if (!filePath || !fs.existsSync(filePath)) {
      throw new AppError('Berkas asli dokumen tidak tersedia di server.', 404, 'FILE_MISSING');
    }
    res.setHeader('Content-Type', job.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${job.fileName.replace(/["\\\r\n]/g, '_')}"`
    );
    fs.createReadStream(filePath).pipe(res);
  } catch (err) {
    next(err);
  }
}

export function patchDocumentMeta(req: Request, res: Response, next: NextFunction) {
  try {
    const uid = requireOwnerUid(req);
    const docId = assertDocIdParam(req.params.docId);
    const job = loadJob(uid, docId);
    if (!job) {
      throw new AppError('Dokumen tidak ditemukan.', 404, 'NOT_FOUND');
    }
    const parsed = patchDocSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(parsed.error.issues[0]?.message || 'Input tidak valid.', 400, 'VALIDATION_ERROR');
    }
    if (parsed.data.title !== undefined) job.title = parsed.data.title;
    if (parsed.data.category !== undefined) job.category = parsed.data.category;
    if (parsed.data.folderId !== undefined) job.folderId = parsed.data.folderId;
    job.updatedAt = new Date().toISOString();
    saveJob(job);
    res.json({ document: job });
  } catch (err) {
    next(err);
  }
}

export function retryDocumentJob(req: Request, res: Response, next: NextFunction) {
  try {
    const uid = requireOwnerUid(req);
    const docId = assertDocIdParam(req.params.docId);
    const job = loadJob(uid, docId);
    if (!job) {
      throw new AppError('Dokumen tidak ditemukan.', 404, 'NOT_FOUND');
    }
    const forceOcr = Boolean(req.body?.forceOcr);
    enqueueDocumentJob(uid, docId, { forceOcr });
    const fresh = loadJob(uid, docId);
    res.json({ document: fresh, resumed: true });
  } catch (err) {
    next(err);
  }
}

export function deleteDocument(req: Request, res: Response, next: NextFunction) {
  try {
    const uid = requireOwnerUid(req);
    const docId = assertDocIdParam(req.params.docId);
    const job = loadJob(uid, docId);
    if (!job) {
      // Idempotent delete
      res.json({ deleted: true });
      return;
    }
    deleteDocumentStorage(uid, docId);
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
}
