import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { UPLOAD_ROOT, getUserStorageDir } from './documentStorageService.ts';
import type {
  TutorLanguage,
  TutorSessionRecord,
  TutorSessionSummary,
  TutorTeachingMode,
  TutorTranscriptTurn,
  TutorVoiceName,
} from './tutorTypes.ts';
import type { ChatSourceCitation } from './chatTypes.ts';

const VALID_ID_RE = /^[a-zA-Z0-9_-]{3,80}$/;

function getTutorSessionsDir(uid: string): string {
  const dir = path.resolve(getUserStorageDir(uid), 'tutor_sessions');
  if (!dir.startsWith(UPLOAD_ROOT + path.sep)) {
    throw new Error('Akses direktori sesi tutor tidak valid.');
  }
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

function getSessionPath(uid: string, sessionId: string): string {
  if (!VALID_ID_RE.test(sessionId)) {
    throw new Error('ID sesi tutor tidak valid.');
  }
  const dir = getTutorSessionsDir(uid);
  const full = path.resolve(dir, `${sessionId}.json`);
  if (!full.startsWith(dir + path.sep)) {
    throw new Error('Path sesi tutor tidak valid.');
  }
  return full;
}

function writeJsonAtomic(filePath: string, data: unknown): void {
  const tmp = `${filePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, filePath);
}

export function createTutorSession(
  uid: string,
  params: {
    title?: string;
    topic?: string;
    mode: TutorTeachingMode;
    language: TutorLanguage;
    voiceName: TutorVoiceName;
    documentIds: string[];
    documentTitles: string[];
    focusChapter?: string | null;
    focusPage?: number | null;
  }
): TutorSessionRecord {
  const id = `lts-${crypto.randomBytes(6).toString('hex')}`;
  const now = new Date().toISOString();
  const defaultTitle =
    params.topic?.trim() ||
    (params.documentTitles.length > 0
      ? `Tutor: ${params.documentTitles[0].slice(0, 60)}`
      : params.language === 'ar'
      ? 'Sesi Arabic Live Tutor'
      : 'Sesi Live AI Tutor');

  const record: TutorSessionRecord = {
    id,
    uid,
    title: (params.title?.trim() || defaultTitle).slice(0, 140),
    topic: (params.topic?.trim() || defaultTitle).slice(0, 200),
    mode: params.mode,
    language: params.language,
    voiceName: params.voiceName,
    documentIds: Array.from(new Set(params.documentIds)).slice(0, 8),
    documentTitles: params.documentTitles.slice(0, 8),
    focusChapter: params.focusChapter?.trim() || null,
    focusPage: typeof params.focusPage === 'number' && params.focusPage > 0 ? params.focusPage : null,
    status: 'active',
    startedAt: now,
    endedAt: null,
    durationSeconds: 0,
    interruptionCount: 0,
    turns: [],
    citations: [],
    evaluation: null,
    updatedAt: now,
  };

  saveTutorSession(record);
  return record;
}

export function saveTutorSession(session: TutorSessionRecord): void {
  const filePath = getSessionPath(session.uid, session.id);
  writeJsonAtomic(filePath, session);
}

export function loadTutorSession(uid: string, sessionId: string): TutorSessionRecord | null {
  try {
    const filePath = getSessionPath(uid, sessionId);
    if (!fs.existsSync(filePath)) return null;
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as TutorSessionRecord;
    if (parsed.uid !== uid || parsed.id !== sessionId || !Array.isArray(parsed.turns)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function deleteTutorSessionStorage(uid: string, sessionId: string): boolean {
  try {
    const filePath = getSessionPath(uid, sessionId);
    if (!fs.existsSync(filePath)) return false;
    fs.rmSync(filePath, { force: true });
    return true;
  } catch {
    return false;
  }
}

export function listTutorSessions(uid: string, searchQuery = ''): TutorSessionSummary[] {
  const dir = getTutorSessionsDir(uid);
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
  const q = searchQuery.trim().toLowerCase();
  const list: TutorSessionSummary[] = [];

  for (const file of files) {
    try {
      const full = path.join(dir, file);
      const parsed = JSON.parse(fs.readFileSync(full, 'utf8')) as TutorSessionRecord;
      if (parsed.uid !== uid || !Array.isArray(parsed.turns)) continue;

      if (q) {
        const hitTitle = parsed.title.toLowerCase().includes(q);
        const hitTopic = parsed.topic.toLowerCase().includes(q);
        const hitDocs = parsed.documentTitles.some((t) => t.toLowerCase().includes(q));
        const hitTurn = parsed.turns.some((t) => t.text.toLowerCase().includes(q));
        if (!hitTitle && !hitTopic && !hitDocs && !hitTurn) continue;
      }

      list.push({
        id: parsed.id,
        title: parsed.title,
        topic: parsed.topic,
        mode: parsed.mode,
        language: parsed.language,
        voiceName: parsed.voiceName,
        documentIds: parsed.documentIds,
        documentTitles: parsed.documentTitles,
        status: parsed.status,
        startedAt: parsed.startedAt,
        endedAt: parsed.endedAt,
        durationSeconds: parsed.durationSeconds,
        turnCount: parsed.turns.length,
        masteryScore: parsed.evaluation?.masteryScore ?? null,
        understandingLevel: parsed.evaluation?.understandingLevel ?? null,
        updatedAt: parsed.updatedAt,
      });
    } catch {
      // Skip malformed file gracefully
    }
  }

  return list.sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());
}

export function appendTutorTurn(
  session: TutorSessionRecord,
  turn: Omit<TutorTranscriptTurn, 'id' | 'timestamp'> & { id?: string; timestamp?: string }
): TutorTranscriptTurn {
  const cleanText = turn.text.trim();
  const record: TutorTranscriptTurn = {
    id: turn.id && VALID_ID_RE.test(turn.id) ? turn.id : `trn-${crypto.randomBytes(5).toString('hex')}`,
    role: turn.role,
    text: cleanText.slice(0, 6000),
    timestamp: turn.timestamp || new Date().toISOString(),
    ...(turn.interrupted ? { interrupted: true } : {}),
    ...(turn.citations && turn.citations.length > 0 ? { citations: turn.citations } : {}),
  };

  session.turns.push(record);
  if (session.turns.length > 250) {
    session.turns = session.turns.slice(-250);
  }
  session.updatedAt = new Date().toISOString();
  saveTutorSession(session);
  return record;
}

export function addSessionCitations(
  session: TutorSessionRecord,
  newCitations: ChatSourceCitation[]
): void {
  if (newCitations.length === 0) return;
  const existingKeys = new Set(session.citations.map((c) => `${c.docId}:${c.chunkId}`));
  for (const c of newCitations) {
    const key = `${c.docId}:${c.chunkId}`;
    if (!existingKeys.has(key)) {
      session.citations.push(c);
      existingKeys.add(key);
    }
  }
  if (session.citations.length > 40) {
    session.citations = session.citations.slice(-40);
  }
  session.updatedAt = new Date().toISOString();
  saveTutorSession(session);
}

export function finalizeTutorSession(
  session: TutorSessionRecord,
  durationSeconds?: number
): TutorSessionRecord {
  const now = new Date();
  session.endedAt = session.endedAt || now.toISOString();
  if (typeof durationSeconds === 'number' && Number.isFinite(durationSeconds) && durationSeconds >= 0) {
    session.durationSeconds = Math.max(session.durationSeconds, Math.round(durationSeconds));
  } else {
    const computed = Math.max(
      0,
      Math.round((now.getTime() - new Date(session.startedAt).getTime()) / 1000)
    );
    session.durationSeconds = Math.max(session.durationSeconds, computed);
  }
  if (session.status === 'active') {
    session.status = 'ended';
  }
  session.updatedAt = now.toISOString();
  saveTutorSession(session);
  return session;
}
