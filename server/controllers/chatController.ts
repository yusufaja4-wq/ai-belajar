import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { AppError } from '../middleware/errorHandler.ts';
import { listUserJobs, loadJob } from '../services/documentStorageService.ts';
import {
  appendThreadMessage,
  createChatThread,
  deleteChatThreadStorage,
  listChatThreads,
  loadChatThread,
  saveChatThread,
} from '../services/chatStorageService.ts';
import { getVectorStatusForUser, indexDocumentVectors } from '../services/vectorStoreService.ts';
import { isGeminiChatAvailable, runStreamingStudyChat } from '../services/geminiChatService.ts';

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

function requireUid(req: Request): string {
  const uid = req.authUser?.uid;
  if (!uid || !VALID_ID_RE.test(uid)) {
    throw new AppError('Akses ditolak. Silakan login terlebih dahulu.', 401, 'AUTH_REQUIRED');
  }
  return uid;
}

function assertIdParam(raw: unknown, label: string): string {
  const val = String(raw ?? '');
  if (!VALID_ID_RE.test(val)) {
    throw new AppError(`${label} tidak valid.`, 400, 'INVALID_ID');
  }
  return val;
}

function toChatAppError(err: unknown): unknown {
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
  if (/belum selesai/i.test(msg)) {
    return new AppError(msg, 400, 'INVALID_STATE');
  }
  return err;
}

const ScopeEnum = z.enum(['single', 'multi', 'library', 'general']);
const ModeEnum = z.enum(['simple', 'academic', 'detailed', 'teacher', 'exam']);
const ToolEnum = z.enum([
  'explain',
  'summarize',
  'examples',
  'simpler',
  'deeper',
  'compare',
  'questions',
  'references',
]);

const CreateThreadSchema = z.object({
  id: z.string().regex(VALID_ID_RE).optional(),
  title: z.string().trim().min(1).max(160).optional(),
  scope: ScopeEnum.optional(),
  documentIds: z.array(z.string().regex(VALID_ID_RE)).max(12).optional(),
  responseMode: ModeEnum.optional(),
});

const PatchThreadSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  scope: ScopeEnum.optional(),
  documentIds: z.array(z.string().regex(VALID_ID_RE)).max(12).optional(),
  responseMode: ModeEnum.optional(),
});

const StreamChatSchema = z.object({
  message: z.string().trim().min(1).max(4000).optional(),
  scope: ScopeEnum.optional(),
  documentIds: z.array(z.string().regex(VALID_ID_RE)).max(12).optional(),
  responseMode: ModeEnum.optional(),
  smartTool: ToolEnum.nullable().optional(),
  regenerate: z.boolean().optional(),
});

export function getChatThreads(req: Request, res: Response, next: NextFunction) {
  try {
    const uid = requireUid(req);
    const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 120) : '';
    const threads = listChatThreads(uid, q);
    res.json({
      threads,
      aiAvailable: isGeminiChatAvailable(),
    });
  } catch (err) {
    next(toChatAppError(err));
  }
}

export function postCreateChatThread(req: Request, res: Response, next: NextFunction) {
  try {
    const uid = requireUid(req);
    const parsed = CreateThreadSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      throw new AppError('Data percakapan tidak valid.', 400, 'VALIDATION_ERROR');
    }

    const thread = createChatThread(uid, parsed.data);
    res.status(201).json({ thread });
  } catch (err) {
    next(toChatAppError(err));
  }
}

export function getChatThreadDetail(req: Request, res: Response, next: NextFunction) {
  try {
    const uid = requireUid(req);
    const threadId = assertIdParam(req.params.threadId, 'ID percakapan');
    const thread = loadChatThread(uid, threadId);
    if (!thread) {
      throw new AppError('Percakapan tidak ditemukan.', 404, 'THREAD_NOT_FOUND');
    }
    res.json({ thread });
  } catch (err) {
    next(toChatAppError(err));
  }
}

export function patchChatThread(req: Request, res: Response, next: NextFunction) {
  try {
    const uid = requireUid(req);
    const threadId = assertIdParam(req.params.threadId, 'ID percakapan');
    const thread = loadChatThread(uid, threadId);
    if (!thread) {
      throw new AppError('Percakapan tidak ditemukan.', 404, 'THREAD_NOT_FOUND');
    }
    const parsed = PatchThreadSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      throw new AppError('Perubahan percakapan tidak valid.', 400, 'VALIDATION_ERROR');
    }

    if (parsed.data.title !== undefined) thread.title = parsed.data.title;
    if (parsed.data.scope !== undefined) thread.scope = parsed.data.scope;
    if (parsed.data.documentIds !== undefined) {
      thread.documentIds = Array.from(new Set(parsed.data.documentIds)).slice(0, 12);
    }
    if (parsed.data.responseMode !== undefined) thread.responseMode = parsed.data.responseMode;
    thread.updatedAt = new Date().toISOString();
    saveChatThread(thread);

    res.json({ thread });
  } catch (err) {
    next(toChatAppError(err));
  }
}

export function deleteChatThread(req: Request, res: Response, next: NextFunction) {
  try {
    const uid = requireUid(req);
    const threadId = assertIdParam(req.params.threadId, 'ID percakapan');
    const deleted = deleteChatThreadStorage(uid, threadId);
    if (!deleted) {
      throw new AppError('Percakapan tidak ditemukan.', 404, 'THREAD_NOT_FOUND');
    }
    res.json({ deleted: true });
  } catch (err) {
    next(toChatAppError(err));
  }
}

export function getChatVectorStatus(req: Request, res: Response, next: NextFunction) {
  try {
    const uid = requireUid(req);
    const jobs = listUserJobs(uid).filter((j) => j.processingStatus === 'completed');
    const statuses = getVectorStatusForUser(
      uid,
      jobs.map((j) => j.docId)
    );
    res.json({ documents: statuses });
  } catch (err) {
    next(toChatAppError(err));
  }
}

export async function postIndexDocumentVectors(req: Request, res: Response, next: NextFunction) {
  try {
    const uid = requireUid(req);
    const docId = assertIdParam(req.params.docId, 'ID dokumen');
    const job = loadJob(uid, docId);
    if (!job) {
      throw new AppError('Dokumen tidak ditemukan pada akun Anda.', 404, 'DOC_NOT_FOUND');
    }
    const index = await indexDocumentVectors(uid, docId, { maxNewChunks: 60 });
    res.json({
      docId: index.docId,
      model: index.model,
      dimensions: index.dimensions,
      totalChunks: index.totalChunks,
      indexedChunks: index.indexedChunks,
      updatedAt: index.updatedAt,
    });
  } catch (err) {
    next(toChatAppError(err));
  }
}

export async function postStreamChatMessage(req: Request, res: Response, next: NextFunction) {
  let sseStarted = false;
  const abortController = new AbortController();
  req.on('close', () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  });

  try {
    const uid = requireUid(req);
    const threadId = assertIdParam(req.params.threadId, 'ID percakapan');
    let thread = loadChatThread(uid, threadId);
    if (!thread) {
      throw new AppError('Percakapan tidak ditemukan.', 404, 'THREAD_NOT_FOUND');
    }

    const parsed = StreamChatSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      throw new AppError('Format pesan tidak valid.', 400, 'VALIDATION_ERROR');
    }

    const effectiveScope = parsed.data.scope ?? thread.scope;
    const effectiveDocIds =
      parsed.data.documentIds !== undefined ? parsed.data.documentIds : thread.documentIds;
    const effectiveMode = parsed.data.responseMode ?? thread.responseMode;
    const smartTool = parsed.data.smartTool ?? null;

    // Persist active settings on the thread
    thread.scope = effectiveScope;
    thread.documentIds = Array.from(new Set(effectiveDocIds)).slice(0, 12);
    thread.responseMode = effectiveMode;

    let userPromptText = parsed.data.message ?? '';
    let userMsgRecord = null;
    let historyBeforeTurn = [...thread.messages];

    if (parsed.data.regenerate) {
      // Remove trailing assistant message and re-answer the last user message
      while (
        thread.messages.length > 0 &&
        thread.messages[thread.messages.length - 1].role === 'assistant'
      ) {
        thread.messages.pop();
      }
      const lastUser = [...thread.messages].reverse().find((m) => m.role === 'user');
      if (!lastUser) {
        throw new AppError('Tidak ada pesan pengguna sebelumnya untuk diulang.', 400, 'NO_USER_MSG');
      }
      userPromptText = lastUser.content;
      historyBeforeTurn = thread.messages.slice(0, thread.messages.lastIndexOf(lastUser));
      saveChatThread(thread);
    } else {
      if (!userPromptText.trim()) {
        throw new AppError('Tulis pertanyaan terlebih dahulu.', 400, 'EMPTY_MESSAGE');
      }
      if (thread.messages.filter((m) => m.role === 'user').length === 0 && thread.title === 'Diskusi Baru') {
        thread.title = userPromptText.trim().slice(0, 56);
      }
      userMsgRecord = appendThreadMessage(thread, {
        role: 'user',
        content: userPromptText.trim(),
        mode: effectiveMode,
        smartTool,
        documentScope: effectiveScope,
        documentIds: thread.documentIds,
      });
    }

    // Start Server-Sent Events (SSE) stream
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    sseStarted = true;

    const sendEvent = (event: string, data: unknown) => {
      if (res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    if (userMsgRecord) {
      sendEvent('user_message', { message: userMsgRecord, threadTitle: thread.title });
    }

    const result = await runStreamingStudyChat({
      uid,
      scope: effectiveScope,
      documentIds: thread.documentIds,
      mode: effectiveMode,
      smartTool,
      userMessage: userPromptText,
      history: historyBeforeTurn,
      signal: abortController.signal,
      onMeta: (meta) => {
        sendEvent('meta', meta);
      },
      onDelta: (text) => {
        sendEvent('delta', { text });
      },
    });

    const assistantMsg = appendThreadMessage(thread, {
      role: 'assistant',
      content: result.content,
      mode: effectiveMode,
      smartTool,
      documentScope: effectiveScope,
      documentIds: thread.documentIds,
      sources: result.sources,
      notFoundInSource: result.notFoundInSource,
      retrievalMethod: result.retrievalMethod,
      model: result.model,
    });

    sendEvent('done', {
      message: assistantMsg,
      thread: {
        id: thread.id,
        title: thread.title,
        scope: thread.scope,
        documentIds: thread.documentIds,
        responseMode: thread.responseMode,
        updatedAt: thread.updatedAt,
      },
    });
    res.end();
  } catch (err) {
    const mapped = toChatAppError(err);
    const message =
      mapped instanceof Error ? mapped.message : 'Terjadi kesalahan saat memproses AI Study Chat.';
    if (sseStarted) {
      if (!res.writableEnded) {
        res.write(`event: error\ndata: ${JSON.stringify({ error: message })}\n\n`);
        res.end();
      }
      return;
    }
    next(mapped);
  }
}
