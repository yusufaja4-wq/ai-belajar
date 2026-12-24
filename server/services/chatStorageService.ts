import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  ChatDocScope,
  ChatMessageRecord,
  ChatResponseMode,
  ChatThreadRecord,
  ChatThreadSummary,
} from './chatTypes.ts';

import { UPLOAD_ROOT } from './documentStorageService.ts';

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const BASE_DATA_DIR = UPLOAD_ROOT;

function getChatThreadsDir(uid: string): string {
  if (!VALID_ID_RE.test(uid)) {
    throw new Error('UID pengguna tidak valid.');
  }
  const dir = path.join(BASE_DATA_DIR, uid, 'chat_threads');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

function getThreadPath(uid: string, threadId: string): string {
  if (!VALID_ID_RE.test(threadId)) {
    throw new Error('ID percakapan tidak valid.');
  }
  const dir = getChatThreadsDir(uid);
  const full = path.resolve(dir, `${threadId}.json`);
  if (!full.startsWith(dir + path.sep)) {
    throw new Error('Akses jalur percakapan ditolak.');
  }
  return full;
}

function writeJsonAtomic(filePath: string, data: unknown): void {
  const tmpPath = `${filePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

export function createChatThread(
  uid: string,
  params: {
    id?: string;
    title?: string;
    scope?: ChatDocScope;
    documentIds?: string[];
    responseMode?: ChatResponseMode;
  } = {}
): ChatThreadRecord {
  const id = params.id && VALID_ID_RE.test(params.id)
    ? params.id
    : `thr-${crypto.randomBytes(6).toString('hex')}`;
  const now = new Date().toISOString();
  const thread: ChatThreadRecord = {
    id,
    uid,
    title: (params.title?.trim() || 'Diskusi Baru').slice(0, 160),
    scope: params.scope ?? 'general',
    documentIds: Array.from(new Set(params.documentIds ?? [])).slice(0, 12),
    responseMode: params.responseMode ?? 'teacher',
    messages: [],
    createdAt: now,
    updatedAt: now,
  };
  saveChatThread(thread);
  return thread;
}

export function saveChatThread(thread: ChatThreadRecord): void {
  const filePath = getThreadPath(thread.uid, thread.id);
  writeJsonAtomic(filePath, thread);
}

export function loadChatThread(uid: string, threadId: string): ChatThreadRecord | null {
  try {
    const filePath = getThreadPath(uid, threadId);
    if (!fs.existsSync(filePath)) return null;
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as ChatThreadRecord;
    if (parsed.uid !== uid || parsed.id !== threadId || !Array.isArray(parsed.messages)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function deleteChatThreadStorage(uid: string, threadId: string): boolean {
  try {
    const filePath = getThreadPath(uid, threadId);
    if (!fs.existsSync(filePath)) return false;
    fs.rmSync(filePath, { force: true });
    return true;
  } catch {
    return false;
  }
}

export function listChatThreads(uid: string, searchQuery = ''): ChatThreadSummary[] {
  const dir = getChatThreadsDir(uid);
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
  const q = searchQuery.trim().toLowerCase();
  const results: ChatThreadSummary[] = [];

  for (const file of files) {
    try {
      const full = path.join(dir, file);
      const parsed = JSON.parse(fs.readFileSync(full, 'utf8')) as ChatThreadRecord;
      if (parsed.uid !== uid || !Array.isArray(parsed.messages)) continue;

      if (q) {
        const titleHit = parsed.title.toLowerCase().includes(q);
        const msgHit = parsed.messages.some((m) => m.content.toLowerCase().includes(q));
        if (!titleHit && !msgHit) continue;
      }

      const lastMsg = [...parsed.messages].reverse().find((m) => m.role !== 'system_notice');
      results.push({
        id: parsed.id,
        title: parsed.title,
        scope: parsed.scope,
        documentIds: parsed.documentIds,
        responseMode: parsed.responseMode,
        messageCount: parsed.messages.length,
        userMessageCount: parsed.messages.filter((m) => m.role === 'user').length,
        lastMessagePreview: lastMsg ? lastMsg.content.replace(/\s+/g, ' ').slice(0, 120) : '',
        createdAt: parsed.createdAt,
        updatedAt: parsed.updatedAt,
      });
    } catch {
      // Skip corrupted file gracefully
    }
  }

  return results.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
}

export function appendThreadMessage(
  thread: ChatThreadRecord,
  msg: Omit<ChatMessageRecord, 'id' | 'threadId' | 'createdAt'> & { id?: string }
): ChatMessageRecord {
  const record: ChatMessageRecord = {
    ...msg,
    id: msg.id && VALID_ID_RE.test(msg.id) ? msg.id : `msg-${crypto.randomBytes(6).toString('hex')}`,
    threadId: thread.id,
    createdAt: new Date().toISOString(),
  };
  thread.messages.push(record);
  if (thread.messages.length > 200) {
    thread.messages = thread.messages.slice(-200);
  }
  thread.updatedAt = record.createdAt;
  saveChatThread(thread);
  return record;
}
