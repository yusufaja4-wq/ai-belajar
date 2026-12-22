import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { UPLOAD_ROOT, getUserStorageDir } from './documentStorageService.ts';
import type {
  ArabicAnalysisRecord,
  ArabicVocabItem,
  ReadingPracticeResult,
} from './arabicTypes.ts';

const VALID_ID_RE = /^[a-zA-Z0-9_-]{3,80}$/;

function getArabicBaseDir(uid: string): string {
  const dir = path.resolve(getUserStorageDir(uid), 'arabic_assistant');
  if (!dir.startsWith(UPLOAD_ROOT + path.sep)) {
    throw new Error('Direktori Arabic Assistant tidak valid.');
  }
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

function getAnalysesDir(uid: string): string {
  const dir = path.resolve(getArabicBaseDir(uid), 'analyses');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

function writeJsonAtomic(filePath: string, data: unknown): void {
  const tmp = `${filePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, filePath);
}

// ---- Saved Arabic Text Analyses ----

export function saveArabicAnalysis(record: ArabicAnalysisRecord): void {
  if (!VALID_ID_RE.test(record.id)) throw new Error('ID analisis Arab tidak valid.');
  const dir = getAnalysesDir(record.uid);
  const full = path.resolve(dir, `${record.id}.json`);
  if (!full.startsWith(dir + path.sep)) throw new Error('Path analisis Arab tidak valid.');
  writeJsonAtomic(full, record);
}

export function loadArabicAnalysis(uid: string, id: string): ArabicAnalysisRecord | null {
  if (!VALID_ID_RE.test(id)) return null;
  try {
    const dir = getAnalysesDir(uid);
    const full = path.resolve(dir, `${id}.json`);
    if (!full.startsWith(dir + path.sep) || !fs.existsSync(full)) return null;
    const parsed = JSON.parse(fs.readFileSync(full, 'utf8')) as ArabicAnalysisRecord;
    if (parsed.uid !== uid || parsed.id !== id) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function listArabicAnalyses(uid: string): Array<{
  id: string;
  title: string;
  originalPreview: string;
  sourceTitle: string | null;
  pageNumber: number | null;
  wordCount: number;
  hasOriginalHarakat: boolean;
  createdAt: string;
  updatedAt: string;
}> {
  const dir = getAnalysesDir(uid);
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
  const items = [];
  for (const file of files) {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')) as ArabicAnalysisRecord;
      if (parsed.uid !== uid) continue;
      items.push({
        id: parsed.id,
        title: parsed.title,
        originalPreview: parsed.originalText.slice(0, 120),
        sourceTitle: parsed.sourceRef?.documentTitle ?? null,
        pageNumber: parsed.sourceRef?.pageNumber ?? null,
        wordCount: parsed.words?.length ?? 0,
        hasOriginalHarakat: parsed.hasOriginalHarakat,
        createdAt: parsed.createdAt,
        updatedAt: parsed.updatedAt,
      });
    } catch {
      // Skip corrupt file
    }
  }
  return items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export function deleteArabicAnalysis(uid: string, id: string): boolean {
  if (!VALID_ID_RE.test(id)) return false;
  try {
    const dir = getAnalysesDir(uid);
    const full = path.resolve(dir, `${id}.json`);
    if (!full.startsWith(dir + path.sep) || !fs.existsSync(full)) return false;
    fs.rmSync(full, { force: true });
    return true;
  } catch {
    return false;
  }
}

// ---- Vocabulary Builder ----

function getVocabPath(uid: string): string {
  return path.resolve(getArabicBaseDir(uid), 'vocab.json');
}

export function listArabicVocab(uid: string): ArabicVocabItem[] {
  try {
    const fp = getVocabPath(uid);
    if (!fs.existsSync(fp)) return [];
    const parsed = JSON.parse(fs.readFileSync(fp, 'utf8')) as ArabicVocabItem[];
    return Array.isArray(parsed) ? parsed.filter((v) => v.uid === uid) : [];
  } catch {
    return [];
  }
}

export function upsertArabicVocab(uid: string, item: ArabicVocabItem): ArabicVocabItem[] {
  const list = listArabicVocab(uid);
  const idx = list.findIndex((x) => x.id === item.id || x.word.trim() === item.word.trim());
  if (idx >= 0) {
    list[idx] = { ...list[idx], ...item, uid };
  } else {
    list.unshift({ ...item, uid });
  }
  const capped = list.slice(0, 500);
  writeJsonAtomic(getVocabPath(uid), capped);
  return capped;
}

export function toggleArabicVocabFavorite(uid: string, id: string): ArabicVocabItem | null {
  const list = listArabicVocab(uid);
  const found = list.find((x) => x.id === id);
  if (!found) return null;
  found.favorite = !found.favorite;
  writeJsonAtomic(getVocabPath(uid), list);
  return found;
}

export function deleteArabicVocab(uid: string, id: string): boolean {
  const list = listArabicVocab(uid);
  const next = list.filter((x) => x.id !== id);
  if (next.length === list.length) return false;
  writeJsonAtomic(getVocabPath(uid), next);
  return true;
}

// ---- Reading Practice Logs ----

function getReadingLogPath(uid: string): string {
  return path.resolve(getArabicBaseDir(uid), 'reading_logs.json');
}

export function listReadingPracticeLogs(uid: string): ReadingPracticeResult[] {
  try {
    const fp = getReadingLogPath(uid);
    if (!fs.existsSync(fp)) return [];
    const parsed = JSON.parse(fs.readFileSync(fp, 'utf8')) as ReadingPracticeResult[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function appendReadingPracticeLog(uid: string, entry: ReadingPracticeResult): void {
  const list = listReadingPracticeLogs(uid);
  list.unshift(entry);
  writeJsonAtomic(getReadingLogPath(uid), list.slice(0, 40));
}
