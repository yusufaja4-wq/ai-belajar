import { auth } from './firebase';
import { loadDocumentStructureFromFirestore } from './firestoreService';
import {
  deleteLocalDocument,
  getLocalDocumentJob,
  getLocalDocumentStructure,
  getLocalOriginalFileBlobUrl,
  isServerlessDocumentMode,
  listLocalDocuments,
  patchLocalDocument,
  retryLocalDocument,
  uploadDocumentsLocally,
} from './localDocStore';
import type {
  AnalysisInteractionItem,
  ArabicAnalysisRecord,
  ArabicAnalysisSummary,
  ArabicSourceRef,
  ArabicVocabItem,
  ArabicLearningFocus,
  ArabicWordDeepDive,
  ChatDocScope,
  ChatResponseMode,
  ChatSourceCitation,
  ChatThreadSummary,
  ExamAttemptResult,
  ExamDraftSession,
  ExamMode,
  ExplanationDepth,
  FlashcardType,
  FullAiAnalysis,
  HarakatResult,
  InteractiveActionType,
  KitabSyarahResult,
  LearningDashboardStats,
  MindMapCollection,
  MindMapCollectionSummary,
  QuestionBankSet,
  QuestionBankSetSummary,
  QuizCollection,
  QuizCollectionSummary,
  QuizDifficulty,
  QuizQuestionType,
  ReadingPracticeResult,
  SharafAnalysisResult,
  Sm2Rating,
  SmartChatTool,
  SpacedFlashcard,
  StudyQuestionCategory,
  SyarahLevel,
  TutorEvaluationResult,
  TutorMetaResponse,
  TutorSessionRecord,
  TutorSessionSummary,
  CalendarEventType,
  DailyAssistantBrief,
  EventPriority,
  HabitSummary,
  LearningPathResult,
  PersonalLearningProfile,
  PersonalOverviewResponse,
  StudyCalendarEvent,
  StudyGoal,
  StudyPlanResult,
  StudySessionLog,
  UserQuestionAnswer,
  VectorDocStatus,
  WeaknessReport,
} from '../types';

interface ApiOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  requireAuth?: boolean;
}

export async function apiRequest<T>(
  path: string,
  options: ApiOptions = {}
): Promise<T> {
  const { method = 'GET', body, requireAuth = true } = options;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (requireAuth) {
    const user = auth.currentUser;
    if (!user) {
      throw new Error('Silakan login terlebih dahulu.');
    }
    const token = await user.getIdToken();
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const msg =
      typeof payload?.error === 'string'
        ? payload.error
        : `Permintaan gagal (${response.status})`;
    throw new Error(msg);
  }

  return payload as T;
}

export interface SessionVerifyResponse {
  authenticated: boolean;
  user: {
    uid: string;
    email: string | null;
    emailVerified: boolean;
    name: string | null;
    authTime: string;
  };
  capabilities: {
    databaseConnected: boolean;
    authEnforced: boolean;
    aiStageReady: boolean;
    stage: number;
  };
}

export function verifyBackendSession() {
  return apiRequest<SessionVerifyResponse>('/api/auth/session-verify', {
    method: 'POST',
    requireAuth: true,
  });
}

export function validateDocumentOnServer(payload: {
  title: string;
  fileName: string;
  fileType: string;
  fileSizeBytes: number;
  category: string;
  folderId?: string | null;
}) {
  return apiRequest<{ valid: boolean }>('/api/validation/document', {
    method: 'POST',
    body: payload,
  });
}

export function validateQuizResultOnServer(payload: {
  mode: 'quiz' | 'exam';
  topic: string;
  score: number;
  total: number;
  durationSeconds: number;
}) {
  return apiRequest<{ valid: boolean; accuracyPercent: number }>(
    '/api/validation/quiz-result',
    { method: 'POST', body: payload }
  );
}

export function validateProfileOnServer(payload: {
  displayName: string;
  academicRole: string;
  bio: string;
  dailyGoalMinutes: number;
}) {
  return apiRequest<{ valid: boolean }>('/api/validation/profile', {
    method: 'POST',
    body: payload,
  });
}

export function requestPasswordResetValidation(email: string) {
  return apiRequest<{ accepted: boolean; message: string }>(
    '/api/auth/password-reset-request',
    {
      method: 'POST',
      body: { email },
      requireAuth: false,
    }
  );
}

// ---- Stage 3 Document Upload & Reading Engine API Client ----

export interface ServerDocumentJob {
  docId: string;
  uid: string;
  title: string;
  fileName: string;
  fileType: 'PDF' | 'DOCX' | 'PPTX' | 'TXT' | 'JPG' | 'PNG';
  mimeType: string;
  fileSizeBytes: number;
  sha256: string;
  category: string;
  folderId: string | null;
  storageKey: string;
  processingStatus:
    | 'waiting'
    | 'uploading'
    | 'processing'
    | 'extracting'
    | 'ocr_processing'
    | 'completed'
    | 'failed';
  ocrStatus: 'not_needed' | 'pending' | 'processing' | 'completed' | 'partial' | 'failed';
  totalPages: number;
  processedPages: number;
  lastProcessedPage: number;
  progressPercent: number;
  ocrPagesCount: number;
  failedPages: number[];
  totalChunks: number;
  chapterCount: number;
  hasArabic: boolean;
  detectedLanguages: string[];
  forceOcr: boolean;
  errorMessage: string | null;
  previewText: string;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export async function uploadDocumentsWithProgress(
  files: File[],
  options: {
    category: string;
    folderId: string | null;
    titles: string[];
    forceOcr?: boolean;
    onProgress?: (percent: number) => void;
  }
): Promise<{
  documents: ServerDocumentJob[];
  rejected: Array<{ fileName: string; reason: string }>;
  ocrAvailable: boolean;
}> {
  const user = auth.currentUser;
  if (!user) throw new Error('Silakan login terlebih dahulu.');

  // On Vercel / serverless mode, process and store files directly in browser IndexedDB
  // to avoid 4.5 MB body limits, read-only filesystem errors, and ephemeral /tmp 404s.
  if (isServerlessDocumentMode()) {
    return uploadDocumentsLocally(user.uid, files, options);
  }

  const token = await user.getIdToken();

  const formData = new FormData();
  for (const file of files) {
    formData.append('files', file);
  }
  formData.append('category', options.category);
  if (options.folderId) formData.append('folderId', options.folderId);
  formData.append('titles', JSON.stringify(options.titles));
  if (options.forceOcr) formData.append('forceOcr', 'true');

  try {
    return await new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/documents/upload', true);
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);

      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && options.onProgress) {
          options.onProgress(Math.round((ev.loaded / ev.total) * 100));
        }
      };

      xhr.onload = () => {
        let data: Record<string, unknown> = {};
        try {
          data = JSON.parse(xhr.responseText || '{}');
        } catch {
          data = {};
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(
            data as {
              documents: ServerDocumentJob[];
              rejected: Array<{ fileName: string; reason: string }>;
              ocrAvailable: boolean;
            }
          );
        } else {
          const err = new Error(
            typeof data.error === 'string' ? data.error : `Upload gagal (${xhr.status})`
          ) as Error & { status?: number };
          err.status = xhr.status;
          reject(err);
        }
      };

      xhr.onerror = () => reject(new Error('Koneksi jaringan terputus saat mengunggah dokumen.'));
      xhr.send(formData);
    });
  } catch (err) {
    const status = (err as { status?: number } | null)?.status;
    // Graceful fallback if deployed on a custom domain backed by serverless functions
    if (status === 404 || status === 413 || status === 502 || status === 503 || status === 504) {
      return uploadDocumentsLocally(user.uid, files, options);
    }
    throw err;
  }
}

export async function fetchServerDocuments(): Promise<{
  documents: ServerDocumentJob[];
  ocrAvailable: boolean;
}> {
  const user = auth.currentUser;
  const localDocs = user ? await listLocalDocuments(user.uid) : [];

  if (isServerlessDocumentMode()) {
    return { documents: localDocs, ocrAvailable: false };
  }

  try {
    const srv = await apiRequest<{ documents: ServerDocumentJob[]; ocrAvailable: boolean }>(
      '/api/documents'
    );
    if (localDocs.length === 0) return srv;
    const merged = new Map<string, ServerDocumentJob>();
    for (const d of srv.documents) merged.set(d.docId, d);
    for (const d of localDocs) merged.set(d.docId, d);
    return {
      documents: Array.from(merged.values()).sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      ),
      ocrAvailable: srv.ocrAvailable,
    };
  } catch {
    return { documents: localDocs, ocrAvailable: false };
  }
}

export async function fetchDocumentStatus(docId: string): Promise<{
  document: ServerDocumentJob;
  ocrAvailable: boolean;
}> {
  const user = auth.currentUser;
  if (user) {
    const localJob = await getLocalDocumentJob(user.uid, docId);
    if (localJob) return { document: localJob, ocrAvailable: false };
  }
  return apiRequest<{ document: ServerDocumentJob; ocrAvailable: boolean }>(
    `/api/documents/${encodeURIComponent(docId)}/status`
  );
}

export async function fetchDocumentPages(docId: string, from = 1, to = 50) {
  const user = auth.currentUser;
  if (user) {
    const local = await getLocalDocumentStructure(user.uid, docId);
    if (local) {
      const localJob = await getLocalDocumentJob(user.uid, docId);
      const filtered = local.pages.filter((p) => p.pageNumber >= from && p.pageNumber <= to);
      return {
        docId,
        totalPages: localJob?.totalPages || local.pages.length,
        extractedPages: local.pages.length,
        pages: filtered,
      };
    }
  }
  return apiRequest<{
    docId: string;
    totalPages: number;
    extractedPages: number;
    pages: Array<{
      pageNumber: number;
      contentText: string;
      ocrUsed: boolean;
      ocrStatus: 'not_needed' | 'pending' | 'processing' | 'completed' | 'partial' | 'failed';
      hasArabic: boolean;
      direction: 'ltr' | 'rtl';
      unreadableCount: number;
      extractionMethod: 'pdf_text' | 'ocr_gemini' | 'docx' | 'pptx' | 'txt' | 'manual';
      sectionTitle?: string;
      headings: Array<{ title: string; level: 1 | 2 | 3 | 4 }>;
      charCount: number;
      detectedLanguages?: string[];
    }>;
  }>(`/api/documents/${encodeURIComponent(docId)}/pages?from=${from}&to=${to}`);
}

export async function searchDocumentText(docId: string, q: string) {
  const user = auth.currentUser;
  if (user) {
    const local = await getLocalDocumentStructure(user.uid, docId);
    if (local) {
      const cleanQ = q.trim().toLowerCase();
      const matches: Array<{
        pageNumber: number;
        sectionTitle: string | null;
        direction: 'ltr' | 'rtl';
        snippet: string;
        matchCount: number;
      }> = [];
      let totalMatches = 0;
      if (cleanQ) {
        for (const page of local.pages) {
          const hay = page.contentText.toLowerCase();
          let idx = hay.indexOf(cleanQ);
          if (idx === -1) continue;
          let count = 0;
          const firstIdx = idx;
          while (idx !== -1) {
            count++;
            idx = hay.indexOf(cleanQ, idx + cleanQ.length);
          }
          totalMatches += count;
          const start = Math.max(0, firstIdx - 60);
          const end = Math.min(page.contentText.length, firstIdx + cleanQ.length + 120);
          matches.push({
            pageNumber: page.pageNumber,
            sectionTitle: page.sectionTitle ?? null,
            direction: page.direction,
            snippet:
              (start > 0 ? '…' : '') +
              page.contentText.slice(start, end).replace(/\s+/g, ' ') +
              (end < page.contentText.length ? '…' : ''),
            matchCount: count,
          });
        }
      }
      return {
        docId,
        query: q,
        totalMatches,
        totalPages: local.pages.length,
        matches,
      };
    }
  }
  return apiRequest<{
    docId: string;
    query: string;
    totalMatches: number;
    totalPages: number;
    matches: Array<{
      pageNumber: number;
      sectionTitle: string | null;
      direction: 'ltr' | 'rtl';
      snippet: string;
      matchCount: number;
    }>;
  }>(`/api/documents/${encodeURIComponent(docId)}/pages?q=${encodeURIComponent(q)}`);
}

export async function fetchDocumentChapters(docId: string) {
  const user = auth.currentUser;
  if (user) {
    const local = await getLocalDocumentStructure(user.uid, docId);
    if (local) {
      return { docId, chapters: local.chapters };
    }
  }
  return apiRequest<{
    docId: string;
    chapters: Array<{
      id: string;
      title: string;
      level: 1 | 2 | 3 | 4;
      pageNumber: number;
      orderIndex: number;
    }>;
  }>(`/api/documents/${encodeURIComponent(docId)}/chapters`);
}

export async function fetchDocumentChunks(docId: string, from = 0, limit = 40, q = '') {
  const user = auth.currentUser;
  if (user) {
    const local = await getLocalDocumentStructure(user.uid, docId);
    if (local) {
      const cleanQ = q.trim().toLowerCase();
      const filtered = cleanQ
        ? local.chunks.filter((c) => c.contentText.toLowerCase().includes(cleanQ))
        : local.chunks;
      return {
        docId,
        totalChunks: filtered.length,
        chunks: filtered.slice(from, from + limit),
      };
    }
  }
  const qs = q
    ? `?from=${from}&limit=${limit}&q=${encodeURIComponent(q)}`
    : `?from=${from}&limit=${limit}`;
  return apiRequest<{
    docId: string;
    totalChunks: number;
    chunks: Array<{
      id: string;
      documentId: string;
      documentTitle: string;
      chunkIndex: number;
      pageStart: number;
      pageEnd: number;
      chapterTitle?: string;
      contentText: string;
      hasArabic: boolean;
      charCount: number;
    }>;
  }>(`/api/documents/${encodeURIComponent(docId)}/chunks${qs}`);
}

export async function patchServerDocument(
  docId: string,
  patch: { title?: string; category?: string; folderId?: string | null }
) {
  const user = auth.currentUser;
  if (user) {
    const updated = await patchLocalDocument(user.uid, docId, patch);
    if (updated) return { document: updated };
  }
  if (isServerlessDocumentMode()) {
    throw new Error('Dokumen lokal tidak ditemukan di browser ini.');
  }
  return apiRequest<{ document: ServerDocumentJob }>(
    `/api/documents/${encodeURIComponent(docId)}`,
    { method: 'PATCH', body: patch }
  );
}

export async function retryServerDocument(docId: string, forceOcr = false) {
  const user = auth.currentUser;
  if (user) {
    const retried = await retryLocalDocument(user.uid, docId);
    if (retried) return { document: retried, resumed: true };
  }
  if (isServerlessDocumentMode()) {
    throw new Error('Berkas asli dokumen tidak tersedia di browser ini untuk diproses ulang.');
  }
  return apiRequest<{ document: ServerDocumentJob; resumed: boolean }>(
    `/api/documents/${encodeURIComponent(docId)}/retry`,
    { method: 'POST', body: { forceOcr } }
  );
}

export async function deleteServerDocument(docId: string) {
  const user = auth.currentUser;
  const deletedLocal = user ? await deleteLocalDocument(user.uid, docId) : false;
  if (isServerlessDocumentMode()) {
    return { deleted: deletedLocal };
  }
  try {
    return await apiRequest<{ deleted: boolean }>(
      `/api/documents/${encodeURIComponent(docId)}`,
      { method: 'DELETE' }
    );
  } catch (err) {
    if (deletedLocal) return { deleted: true };
    throw err;
  }
}

export async function fetchOriginalFileBlobUrl(docId: string): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('Silakan login terlebih dahulu.');
  const localUrl = await getLocalOriginalFileBlobUrl(user.uid, docId);
  if (localUrl) return localUrl;

  if (isServerlessDocumentMode()) {
    throw new Error(
      'Berkas asli tidak tersimpan di browser ini (mungkin diunggah dari perangkat lain). Teks yang telah disinkronkan tetap dapat dibaca di tab "Teks Hasil Ekstraksi".'
    );
  }

  const token = await user.getIdToken();
  const res = await fetch(`/api/documents/${encodeURIComponent(docId)}/file`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error('Berkas asli dokumen tidak dapat dimuat.');
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

// ---- Stage 4 AI Material Analyzer & Smart Summary Engine API Client ----

export interface ClientDocumentContextMeta {
  title?: string;
  fileName?: string;
  fileType?: 'PDF' | 'DOCX' | 'PPTX' | 'TXT' | 'JPG' | 'PNG';
  category?: string;
  totalPages?: number;
  hasArabic?: boolean;
  detectedLanguages?: string[];
  previewText?: string;
}

interface ClientDocumentContextPayload {
  title: string;
  fileName?: string;
  fileType?: 'PDF' | 'DOCX' | 'PPTX' | 'TXT' | 'JPG' | 'PNG';
  category?: string;
  totalPages?: number;
  hasArabic?: boolean;
  detectedLanguages?: string[];
  pages: Array<{
    pageNumber: number;
    contentText: string;
    sectionTitle?: string;
    hasArabic?: boolean;
  }>;
  chapters?: Array<{
    id?: string;
    title: string;
    level?: number;
    pageNumber: number;
  }>;
}

async function buildClientDocumentContext(
  docId: string,
  options: {
    meta?: ClientDocumentContextMeta;
    pageStart?: number;
    pageEnd?: number;
    maxTotalChars?: number;
  } = {}
): Promise<ClientDocumentContextPayload | undefined> {
  const user = auth.currentUser;
  if (!user) return undefined;

  const localJob = await getLocalDocumentJob(user.uid, docId);
  const needsInline = isServerlessDocumentMode() || Boolean(localJob);
  if (!needsInline && !options.meta) return undefined;

  let rawPages: Array<{
    pageNumber: number;
    contentText: string;
    sectionTitle?: string;
    hasArabic?: boolean;
  }> = [];
  let rawChapters: Array<{
    id?: string;
    title: string;
    level?: number;
    pageNumber: number;
  }> = [];

  const localStruct = await getLocalDocumentStructure(user.uid, docId);
  if (localStruct && localStruct.pages.length > 0) {
    rawPages = localStruct.pages;
    rawChapters = localStruct.chapters;
  } else {
    const fb = await loadDocumentStructureFromFirestore(user.uid, docId).catch(() => null);
    if (fb && fb.pages.length > 0) {
      rawPages = fb.pages;
      rawChapters = fb.chapters;
    }
  }

  // Last-resort fallback to document previewText if neither IndexedDB nor subcollection has pages
  if (rawPages.length === 0 && (localJob?.previewText || options.meta?.previewText)) {
    const preview = (localJob?.previewText || options.meta?.previewText || '').trim();
    if (preview) {
      rawPages = [{ pageNumber: 1, contentText: preview, hasArabic: options.meta?.hasArabic }];
    }
  }

  if (rawPages.length === 0) return undefined;

  let selectedPages = rawPages;
  if (options.pageStart && options.pageEnd) {
    const sliced = rawPages.filter(
      (p) => p.pageNumber >= options.pageStart! && p.pageNumber <= options.pageEnd!
    );
    if (sliced.length > 0) selectedPages = sliced;
  }

  // Cap payload safely below Express 1 MB JSON limit & Vercel 4.5 MB body limit
  const maxChars = options.maxTotalChars ?? 300_000;
  let usedChars = 0;
  const boundedPages: ClientDocumentContextPayload['pages'] = [];
  for (const p of selectedPages) {
    const text = (p.contentText || '').trim();
    if (!text) continue;
    const remaining = maxChars - usedChars;
    if (remaining <= 0) break;
    const clipped = text.slice(0, Math.min(28000, remaining));
    boundedPages.push({
      pageNumber: p.pageNumber,
      contentText: clipped,
      sectionTitle: p.sectionTitle,
      hasArabic: p.hasArabic,
    });
    usedChars += clipped.length;
  }

  if (boundedPages.length === 0) return undefined;

  return {
    title: (localJob?.title || options.meta?.title || 'Dokumen').slice(0, 200),
    fileName: (localJob?.fileName || options.meta?.fileName)?.slice(0, 240),
    fileType: localJob?.fileType || options.meta?.fileType,
    category: (localJob?.category || options.meta?.category)?.slice(0, 100),
    totalPages: Math.max(localJob?.totalPages || 0, options.meta?.totalPages || 0, rawPages.length),
    hasArabic: Boolean(localJob?.hasArabic ?? options.meta?.hasArabic ?? boundedPages.some((p) => p.hasArabic)),
    detectedLanguages: localJob?.detectedLanguages || options.meta?.detectedLanguages,
    pages: boundedPages,
    chapters: rawChapters.slice(0, 100).map((c) => ({
      id: c.id,
      title: (c.title || '').slice(0, 220),
      level: c.level,
      pageNumber: c.pageNumber,
    })),
  };
}

export function fetchDocumentAiAnalysis(docId: string) {
  return apiRequest<{
    analysis: FullAiAnalysis | null;
    interactions: AnalysisInteractionItem[];
    running: boolean;
    aiAvailable: boolean;
  }>(`/api/analysis/${encodeURIComponent(docId)}`);
}

export async function startDocumentAiAnalysis(
  docId: string,
  forceRestart = false,
  meta?: ClientDocumentContextMeta
) {
  const documentContext = await buildClientDocumentContext(docId, {
    meta,
    maxTotalChars: 280_000,
  });
  return apiRequest<{
    analysis: FullAiAnalysis;
    running: boolean;
    aiAvailable: boolean;
  }>(`/api/analysis/${encodeURIComponent(docId)}/start`, {
    method: 'POST',
    body: { forceRestart, ...(documentContext ? { documentContext } : {}) },
  });
}

export async function requestPageRangeSummary(
  docId: string,
  pageStart: number,
  pageEnd: number,
  depth: ExplanationDepth,
  meta?: ClientDocumentContextMeta
) {
  const documentContext = await buildClientDocumentContext(docId, {
    meta,
    pageStart,
    pageEnd,
    maxTotalChars: 120_000,
  });
  return apiRequest<{ interaction: AnalysisInteractionItem }>(
    `/api/analysis/${encodeURIComponent(docId)}/page-summary`,
    { method: 'POST', body: { pageStart, pageEnd, depth, ...(documentContext ? { documentContext } : {}) } }
  );
}

export async function requestChapterAnalysis(
  docId: string,
  chapterTitle: string,
  pageStart: number,
  pageEnd: number,
  depth: ExplanationDepth,
  meta?: ClientDocumentContextMeta
) {
  const documentContext = await buildClientDocumentContext(docId, {
    meta,
    pageStart,
    pageEnd,
    maxTotalChars: 140_000,
  });
  return apiRequest<{ interaction: AnalysisInteractionItem }>(
    `/api/analysis/${encodeURIComponent(docId)}/chapter`,
    {
      method: 'POST',
      body: {
        chapterTitle,
        pageStart,
        pageEnd,
        depth,
        ...(documentContext ? { documentContext } : {}),
      },
    }
  );
}

export async function requestInteractiveAnalysis(
  docId: string,
  payload: {
    action: InteractiveActionType;
    topic?: string;
    conceptA?: string;
    conceptB?: string;
    depth?: ExplanationDepth;
    pageStart?: number;
    pageEnd?: number;
  },
  meta?: ClientDocumentContextMeta
) {
  const documentContext = await buildClientDocumentContext(docId, {
    meta,
    pageStart: payload.pageStart,
    pageEnd: payload.pageEnd,
    maxTotalChars: 180_000,
  });
  return apiRequest<{ interaction: AnalysisInteractionItem }>(
    `/api/analysis/${encodeURIComponent(docId)}/interact`,
    { method: 'POST', body: { ...payload, ...(documentContext ? { documentContext } : {}) } }
  );
}

export function deleteAnalysisInteractionItem(docId: string, interactionId: string) {
  return apiRequest<{ interactions: AnalysisInteractionItem[] }>(
    `/api/analysis/${encodeURIComponent(docId)}/interactions/${encodeURIComponent(interactionId)}`,
    { method: 'DELETE' }
  );
}

// ---- Stage 5 AI Study Chat & Hybrid RAG Vector Engine API Client ----

export interface ServerChatMessage {
  id: string;
  threadId: string;
  role: 'user' | 'assistant' | 'system_notice';
  content: string;
  mode?: ChatResponseMode;
  smartTool?: SmartChatTool | null;
  documentScope?: ChatDocScope;
  documentIds?: string[];
  sources?: ChatSourceCitation[];
  notFoundInSource?: boolean;
  retrievalMethod?: 'hybrid_vector' | 'lexical_fallback' | 'none';
  model?: string;
  createdAt: string;
}

export interface ServerChatThread {
  id: string;
  uid: string;
  title: string;
  scope: ChatDocScope;
  documentIds: string[];
  responseMode: ChatResponseMode;
  messages: ServerChatMessage[];
  createdAt: string;
  updatedAt: string;
}

export function fetchChatThreads(q = '') {
  const qs = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : '';
  return apiRequest<{ threads: ChatThreadSummary[]; aiAvailable: boolean }>(
    `/api/chat/threads${qs}`
  );
}

export function createServerChatThread(payload: {
  id?: string;
  title?: string;
  scope?: ChatDocScope;
  documentIds?: string[];
  responseMode?: ChatResponseMode;
}) {
  return apiRequest<{ thread: ServerChatThread }>('/api/chat/threads', {
    method: 'POST',
    body: payload,
  });
}

export function fetchChatThreadDetail(threadId: string) {
  return apiRequest<{ thread: ServerChatThread }>(
    `/api/chat/threads/${encodeURIComponent(threadId)}`
  );
}

export function updateServerChatThread(
  threadId: string,
  patch: {
    title?: string;
    scope?: ChatDocScope;
    documentIds?: string[];
    responseMode?: ChatResponseMode;
  }
) {
  return apiRequest<{ thread: ServerChatThread }>(
    `/api/chat/threads/${encodeURIComponent(threadId)}`,
    { method: 'PATCH', body: patch }
  );
}

export function deleteServerChatThread(threadId: string) {
  return apiRequest<{ deleted: boolean }>(
    `/api/chat/threads/${encodeURIComponent(threadId)}`,
    { method: 'DELETE' }
  );
}

export function fetchChatVectorStatus() {
  return apiRequest<{ documents: VectorDocStatus[] }>('/api/chat/vector-status');
}

export function triggerDocumentVectorIndex(docId: string) {
  return apiRequest<{
    docId: string;
    model: string;
    dimensions: number;
    totalChunks: number;
    indexedChunks: number;
    updatedAt: string;
  }>(`/api/chat/documents/${encodeURIComponent(docId)}/index`, {
    method: 'POST',
  });
}

export async function streamChatMessage(
  threadId: string,
  payload: {
    message?: string;
    scope: ChatDocScope;
    documentIds: string[];
    responseMode: ChatResponseMode;
    smartTool?: SmartChatTool | null;
    regenerate?: boolean;
  },
  callbacks: {
    onUserMessage?: (msg: ServerChatMessage, threadTitle: string) => void;
    onMeta?: (meta: {
      retrievalMethod: 'hybrid_vector' | 'lexical_fallback' | 'none';
      searchedDocTitles: string[];
      totalChunksScanned: number;
      candidateSources: ChatSourceCitation[];
    }) => void;
    onDelta: (text: string) => void;
    onDone: (msg: ServerChatMessage, thread: Pick<ServerChatThread, 'id' | 'title' | 'scope' | 'documentIds' | 'responseMode' | 'updatedAt'>) => void;
    onError: (errMsg: string) => void;
  },
  signal?: AbortSignal
): Promise<void> {
  const user = auth.currentUser;
  if (!user) {
    callbacks.onError('Silakan login terlebih dahulu.');
    return;
  }
  const token = await user.getIdToken();

  const res = await fetch(`/api/chat/threads/${encodeURIComponent(threadId)}/stream`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
    signal,
  });

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    callbacks.onError(
      typeof data?.error === 'string' ? data.error : `Gagal memproses chat (${res.status}).`
    );
    return;
  }

  if (!res.body) {
    callbacks.onError('Browser tidak mendukung streaming respons.');
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let currentEvent = 'message';

  const processBlock = (rawBlock: string) => {
    const lines = rawBlock.split('\n');
    let evt = currentEvent;
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith('event:')) {
        evt = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length === 0) return;
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(dataLines.join('\n')) as Record<string, unknown>;
    } catch {
      return;
    }

    if (evt === 'user_message' && parsed.message) {
      callbacks.onUserMessage?.(
        parsed.message as ServerChatMessage,
        String(parsed.threadTitle ?? '')
      );
    } else if (evt === 'meta') {
      callbacks.onMeta?.(
        parsed as {
          retrievalMethod: 'hybrid_vector' | 'lexical_fallback' | 'none';
          searchedDocTitles: string[];
          totalChunksScanned: number;
          candidateSources: ChatSourceCitation[];
        }
      );
    } else if (evt === 'delta' && typeof parsed.text === 'string') {
      callbacks.onDelta(parsed.text);
    } else if (evt === 'done' && parsed.message && parsed.thread) {
      callbacks.onDone(
        parsed.message as ServerChatMessage,
        parsed.thread as Pick<ServerChatThread, 'id' | 'title' | 'scope' | 'documentIds' | 'responseMode' | 'updatedAt'>
      );
    } else if (evt === 'error') {
      callbacks.onError(String(parsed.error ?? 'Terjadi kesalahan streaming.'));
    }
    currentEvent = 'message';
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let sepIdx = buffer.indexOf('\n\n');
      while (sepIdx !== -1) {
        const block = buffer.slice(0, sepIdx).trim();
        buffer = buffer.slice(sepIdx + 2);
        if (block) processBlock(block);
        sepIdx = buffer.indexOf('\n\n');
      }
    }
    if (buffer.trim()) {
      processBlock(buffer.trim());
    }
  } catch (err) {
    if (signal?.aborted) return;
    callbacks.onError(
      err instanceof Error ? err.message : 'Koneksi streaming terputus.'
    );
  }
}

// ---- Stage 6 Live AI Tutor API Client ----

export function fetchTutorMeta() {
  return apiRequest<TutorMetaResponse>('/api/tutor/meta');
}

export function fetchTutorSessions(search = '') {
  const qs = search.trim() ? `?q=${encodeURIComponent(search.trim())}` : '';
  return apiRequest<{ sessions: TutorSessionSummary[] }>(`/api/tutor/sessions${qs}`);
}

export function fetchTutorSessionDetail(sessionId: string) {
  return apiRequest<{ session: TutorSessionRecord }>(
    `/api/tutor/sessions/${encodeURIComponent(sessionId)}`
  );
}

export function updateTutorSession(
  sessionId: string,
  patch: { title?: string; topic?: string; durationSeconds?: number }
) {
  return apiRequest<{ session: TutorSessionRecord }>(
    `/api/tutor/sessions/${encodeURIComponent(sessionId)}`,
    { method: 'PATCH', body: patch }
  );
}

export function deleteTutorSessionApi(sessionId: string) {
  return apiRequest<{ deleted: boolean; sessionId: string }>(
    `/api/tutor/sessions/${encodeURIComponent(sessionId)}`,
    { method: 'DELETE' }
  );
}

export function evaluateTutorSessionApi(sessionId: string) {
  return apiRequest<{ session: TutorSessionRecord; evaluation: TutorEvaluationResult }>(
    `/api/tutor/sessions/${encodeURIComponent(sessionId)}/evaluate`,
    { method: 'POST' }
  );
}

// ---- Stage 7 Arabic Academic Assistant API Client ----

export function fetchArabicAnalyses() {
  return apiRequest<{ analyses: ArabicAnalysisSummary[] }>('/api/arabic/analyses');
}

export function fetchArabicAnalysisDetail(id: string) {
  return apiRequest<{ analysis: ArabicAnalysisRecord }>(
    `/api/arabic/analyses/${encodeURIComponent(id)}`
  );
}

export function deleteArabicAnalysisApi(id: string) {
  return apiRequest<{ deleted: boolean }>(
    `/api/arabic/analyses/${encodeURIComponent(id)}`,
    { method: 'DELETE' }
  );
}

export function updateArabicAnalysisHarakatApi(id: string, vocalizedText: string) {
  return apiRequest<{ analysis: ArabicAnalysisRecord }>(
    `/api/arabic/analyses/${encodeURIComponent(id)}/harakat`,
    { method: 'PATCH', body: { vocalizedText } }
  );
}

export function analyzeArabicTextApi(payload: {
  title?: string;
  text: string;
  sourceRef?: Partial<ArabicSourceRef>;
}) {
  return apiRequest<{ analysis: ArabicAnalysisRecord }>('/api/arabic/analyze', {
    method: 'POST',
    body: payload,
  });
}

export function explainArabicWordApi(word: string, sentenceContext: string) {
  return apiRequest<{ wordDetail: ArabicWordDeepDive }>('/api/arabic/word-detail', {
    method: 'POST',
    body: { word, sentenceContext },
  });
}

export function analyzeArabicSharafApi(word: string, context = '') {
  return apiRequest<{ sharaf: SharafAnalysisResult }>('/api/arabic/sharaf', {
    method: 'POST',
    body: { word, context },
  });
}

export function generateArabicHarakatApi(text: string) {
  return apiRequest<{ harakat: HarakatResult }>('/api/arabic/harakat', {
    method: 'POST',
    body: { text },
  });
}

export function generateKitabSyarahApi(payload: {
  text: string;
  level: SyarahLevel;
  sourceRef?: Partial<ArabicSourceRef>;
}) {
  return apiRequest<{ syarah: KitabSyarahResult }>('/api/arabic/syarah', {
    method: 'POST',
    body: payload,
  });
}

export function fetchArabicVocabApi() {
  return apiRequest<{ vocab: ArabicVocabItem[] }>('/api/arabic/vocab');
}

export function addArabicVocabApi(payload: {
  word: string;
  context?: string;
  sourceTitle?: string;
  enrichWithAi?: boolean;
  manualMeaning?: string;
}) {
  return apiRequest<{ item: ArabicVocabItem; vocab: ArabicVocabItem[] }>('/api/arabic/vocab', {
    method: 'POST',
    body: payload,
  });
}

export function toggleArabicVocabFavoriteApi(id: string) {
  return apiRequest<{ item: ArabicVocabItem }>(
    `/api/arabic/vocab/${encodeURIComponent(id)}/favorite`,
    { method: 'PATCH' }
  );
}

export function deleteArabicVocabApi(id: string) {
  return apiRequest<{ deleted: boolean }>(
    `/api/arabic/vocab/${encodeURIComponent(id)}`,
    { method: 'DELETE' }
  );
}

export function fetchReadingPracticeLogsApi() {
  return apiRequest<{ logs: ReadingPracticeResult[] }>('/api/arabic/reading-logs');
}

export async function evaluateReadingPracticeApi(
  targetText: string,
  audioBlob: Blob
): Promise<{ result: ReadingPracticeResult }> {
  const user = auth.currentUser;
  if (!user) throw new Error('Silakan login terlebih dahulu.');
  const token = await user.getIdToken();

  const form = new FormData();
  form.append('targetText', targetText);
  const ext = audioBlob.type.includes('wav') ? 'wav' : audioBlob.type.includes('ogg') ? 'ogg' : 'webm';
  form.append('audio', audioBlob, `reading.${ext}`);

  const response = await fetch('/api/arabic/reading-practice', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(typeof payload?.error === 'string' ? payload.error : `Gagal evaluasi (${response.status})`);
  }
  return payload as { result: ReadingPracticeResult };
}

// ---- Stage 8 AI Learning Tools API ----

export function fetchLearningStats() {
  return apiRequest<{ stats: LearningDashboardStats }>('/api/learning/stats');
}

export function fetchMindMaps() {
  return apiRequest<{ items: MindMapCollectionSummary[] }>('/api/learning/mindmaps');
}

export function fetchMindMapDetail(id: string) {
  return apiRequest<{ item: MindMapCollection }>(`/api/learning/mindmaps/${encodeURIComponent(id)}`);
}

export function generateMindMapApi(payload: {
  docId?: string | null;
  chapterFilter?: string | null;
  customText?: string | null;
  folder?: string;
}) {
  return apiRequest<{ item: MindMapCollection }>('/api/learning/mindmaps/generate', {
    method: 'POST',
    body: payload,
  });
}

export function updateMindMapApi(id: string, patch: Partial<MindMapCollection>) {
  return apiRequest<{ item: MindMapCollection }>(`/api/learning/mindmaps/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: patch,
  });
}

export function deleteMindMapApi(id: string) {
  return apiRequest<{ deleted: boolean }>(`/api/learning/mindmaps/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function fetchSpacedFlashcards() {
  return apiRequest<{ items: SpacedFlashcard[] }>('/api/learning/flashcards');
}

export function createSpacedFlashcardApi(payload: {
  deck: string;
  folder?: string;
  cardType?: FlashcardType;
  front: string;
  back: string;
  explanation?: string;
  arabicText?: string;
  docId?: string | null;
  documentTitle?: string | null;
  pageRef?: number | null;
}) {
  return apiRequest<{ item: SpacedFlashcard }>('/api/learning/flashcards', {
    method: 'POST',
    body: payload,
  });
}

export function generateFlashcardsApi(payload: {
  docId?: string | null;
  chapterFilter?: string | null;
  customText?: string | null;
  count?: number;
  deckName?: string;
  folder?: string;
  focusMode?: 'general' | 'arabic_vocab' | 'mufradat' | 'nahwu' | 'sharaf' | 'definition' | 'figure_event';
}) {
  return apiRequest<{ deckName: string; addedCount: number; items: SpacedFlashcard[]; model: string }>(
    '/api/learning/flashcards/generate',
    { method: 'POST', body: payload }
  );
}

export function updateSpacedFlashcardApi(id: string, patch: Partial<SpacedFlashcard>) {
  return apiRequest<{ item: SpacedFlashcard }>(`/api/learning/flashcards/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: patch,
  });
}

export function reviewSpacedFlashcardApi(id: string, rating: Sm2Rating, studySeconds = 15) {
  return apiRequest<{ item: SpacedFlashcard }>(`/api/learning/flashcards/${encodeURIComponent(id)}/review`, {
    method: 'POST',
    body: { rating, studySeconds },
  });
}

export function deleteSpacedFlashcardApi(id: string) {
  return apiRequest<{ deleted: boolean }>(`/api/learning/flashcards/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function fetchQuizCollections() {
  return apiRequest<{ items: QuizCollectionSummary[] }>('/api/learning/quizzes');
}

export function fetchQuizDetail(id: string) {
  return apiRequest<{ item: QuizCollection; draft: ExamDraftSession | null }>(
    `/api/learning/quizzes/${encodeURIComponent(id)}`
  );
}

export function generateQuizApi(payload: {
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
}) {
  return apiRequest<{ item: QuizCollection }>('/api/learning/quizzes/generate', {
    method: 'POST',
    body: payload,
  });
}

export function deleteQuizApi(id: string) {
  return apiRequest<{ deleted: boolean }>(`/api/learning/quizzes/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function saveExamDraftApi(
  id: string,
  draft: Omit<ExamDraftSession, 'collectionId' | 'updatedAt'>
) {
  return apiRequest<{ saved: boolean }>(`/api/learning/quizzes/${encodeURIComponent(id)}/draft`, {
    method: 'PUT',
    body: draft,
  });
}

export function submitQuizAttemptApi(
  id: string,
  payload: {
    examMode: ExamMode;
    durationSeconds: number;
    answers: Record<string, UserQuestionAnswer>;
  }
) {
  return apiRequest<{ attempt: ExamAttemptResult }>(
    `/api/learning/quizzes/${encodeURIComponent(id)}/submit`,
    { method: 'POST', body: payload }
  );
}

export function fetchExamAttempts() {
  return apiRequest<{ items: ExamAttemptResult[] }>('/api/learning/attempts');
}

export function fetchQuestionSets() {
  return apiRequest<{ items: QuestionBankSetSummary[] }>('/api/learning/questions');
}

export function fetchQuestionSetDetail(id: string) {
  return apiRequest<{ item: QuestionBankSet }>(`/api/learning/questions/${encodeURIComponent(id)}`);
}

export function generateQuestionSetApi(payload: {
  docId?: string | null;
  chapterFilter?: string | null;
  customText?: string | null;
  categories: StudyQuestionCategory[];
  count?: number;
  folder?: string;
}) {
  return apiRequest<{ item: QuestionBankSet }>('/api/learning/questions/generate', {
    method: 'POST',
    body: payload,
  });
}

export function deleteQuestionSetApi(id: string) {
  return apiRequest<{ deleted: boolean }>(`/api/learning/questions/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

// ---- Stage 9 Personal Learning System API ----

export function fetchPersonalOverview() {
  return apiRequest<PersonalOverviewResponse>('/api/personal/overview');
}

export function updatePersonalProfileApi(patch: Partial<PersonalLearningProfile>) {
  return apiRequest<{ profile: PersonalLearningProfile }>('/api/personal/profile', {
    method: 'PUT',
    body: patch,
  });
}

export function createGoalApi(payload: {
  title: string;
  subject: string;
  description?: string;
  targetValue: number;
  currentValue?: number;
  unit: string;
  deadline: string;
}) {
  return apiRequest<{ item: StudyGoal }>('/api/personal/goals', { method: 'POST', body: payload });
}

export function updateGoalApi(id: string, patch: Partial<StudyGoal>) {
  return apiRequest<{ item: StudyGoal }>(`/api/personal/goals/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: patch,
  });
}

export function deleteGoalApi(id: string) {
  return apiRequest<{ deleted: boolean }>(`/api/personal/goals/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function createCalendarEventApi(payload: {
  title: string;
  subject?: string;
  type: CalendarEventType;
  date: string;
  startTime?: string;
  durationMinutes?: number;
  priority?: EventPriority;
  reminderMinutes?: number;
  notes?: string;
}) {
  return apiRequest<{ item: StudyCalendarEvent }>('/api/personal/events', {
    method: 'POST',
    body: payload,
  });
}

export function updateCalendarEventApi(id: string, patch: Partial<StudyCalendarEvent>) {
  return apiRequest<{ item: StudyCalendarEvent }>(`/api/personal/events/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: patch,
  });
}

export function deleteCalendarEventApi(id: string) {
  return apiRequest<{ deleted: boolean }>(`/api/personal/events/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function logStudySessionApi(payload: {
  subject: string;
  topic: string;
  durationMinutes: number;
  date?: string;
}) {
  return apiRequest<{ item: StudySessionLog; habits: HabitSummary }>('/api/personal/sessions', {
    method: 'POST',
    body: payload,
  });
}

export function generateStudyPlanApi(focusNotes?: string) {
  return apiRequest<{ plan: StudyPlanResult }>('/api/personal/planner/generate', {
    method: 'POST',
    body: { focusNotes },
  });
}

export function applyStudyPlanTodayApi() {
  return apiRequest<{ addedCount: number; items: StudyCalendarEvent[] }>(
    '/api/personal/planner/apply-today',
    { method: 'POST' }
  );
}

export function generateLearningPathApi(payload: {
  subject: string;
  targetLevel: string;
  docId?: string | null;
}) {
  return apiRequest<{ item: LearningPathResult }>('/api/personal/paths/generate', {
    method: 'POST',
    body: payload,
  });
}

export function toggleLearningPathStageApi(pathId: string, order: number, completed: boolean) {
  return apiRequest<{ item: LearningPathResult }>(
    `/api/personal/paths/${encodeURIComponent(pathId)}/stages/${order}`,
    { method: 'PATCH', body: { completed } }
  );
}

export function deleteLearningPathApi(pathId: string) {
  return apiRequest<{ deleted: boolean }>(`/api/personal/paths/${encodeURIComponent(pathId)}`, {
    method: 'DELETE',
  });
}

export function runWeaknessDetectorApi() {
  return apiRequest<{ report: WeaknessReport }>('/api/personal/weakness/analyze', {
    method: 'POST',
  });
}

export function refreshDailyBriefApi() {
  return apiRequest<{ brief: DailyAssistantBrief }>('/api/personal/daily-brief', {
    method: 'POST',
  });
}







