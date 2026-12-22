import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { UPLOAD_ROOT, getUserStorageDir } from './documentStorageService.ts';
import { isCardDueToday, isCardOverdue } from './sm2Service.ts';
import type {
  ExamAttemptResult,
  ExamDraftSession,
  LearningDashboardStats,
  MindMapCollection,
  MindMapCollectionSummary,
  QuestionBankSet,
  QuestionBankSetSummary,
  QuizCollection,
  QuizCollectionSummary,
  SpacedFlashcard,
} from './learningTypes.ts';

const VALID_ID_RE = /^[a-zA-Z0-9_-]{3,80}$/;

function assertId(id: string, label: string): void {
  if (!VALID_ID_RE.test(id)) throw new Error(`${label} tidak valid.`);
}

function getBaseDir(uid: string): string {
  const dir = path.resolve(getUserStorageDir(uid), 'learning_tools');
  if (!dir.startsWith(UPLOAD_ROOT + path.sep)) {
    throw new Error('Direktori learning tools tidak valid.');
  }
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

function getSubDir(uid: string, name: 'mindmaps' | 'quizzes' | 'attempts' | 'drafts' | 'question_sets'): string {
  const dir = path.resolve(getBaseDir(uid), name);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

function writeJsonAtomic(filePath: string, data: unknown): void {
  const tmp = `${filePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, filePath);
}

function readJsonSafe<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

// ---- Meta Counters (reviews count, extra study seconds) ----
interface LearningMeta {
  totalReviewsCount: number;
  extraStudySeconds: number;
}

function getMetaPath(uid: string): string {
  return path.resolve(getBaseDir(uid), 'meta.json');
}

export function incrementReviewMeta(uid: string, seconds = 15): void {
  const meta = readJsonSafe<LearningMeta>(getMetaPath(uid), {
    totalReviewsCount: 0,
    extraStudySeconds: 0,
  });
  meta.totalReviewsCount += 1;
  meta.extraStudySeconds += Math.max(0, Math.min(seconds, 600));
  writeJsonAtomic(getMetaPath(uid), meta);
}

// ---- Mind Map Collections ----

export function saveMindMapCollection(map: MindMapCollection): void {
  assertId(map.id, 'ID mind map');
  const dir = getSubDir(map.uid, 'mindmaps');
  const fp = path.resolve(dir, `${map.id}.json`);
  if (!fp.startsWith(dir + path.sep)) throw new Error('Path mind map tidak valid.');
  writeJsonAtomic(fp, map);
}

export function loadMindMapCollection(uid: string, id: string): MindMapCollection | null {
  if (!VALID_ID_RE.test(id)) return null;
  const dir = getSubDir(uid, 'mindmaps');
  const fp = path.resolve(dir, `${id}.json`);
  if (!fp.startsWith(dir + path.sep)) return null;
  const parsed = readJsonSafe<MindMapCollection | null>(fp, null);
  if (!parsed || parsed.uid !== uid || parsed.id !== id) return null;
  return parsed;
}

export function listMindMapCollections(uid: string): MindMapCollectionSummary[] {
  const dir = getSubDir(uid, 'mindmaps');
  const items: MindMapCollectionSummary[] = [];
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    const parsed = readJsonSafe<MindMapCollection | null>(path.join(dir, file), null);
    if (!parsed || parsed.uid !== uid) continue;
    items.push({
      id: parsed.id,
      title: parsed.title,
      folder: parsed.folder || 'Umum',
      docId: parsed.docId ?? null,
      documentTitle: parsed.documentTitle ?? null,
      nodeCount: parsed.nodes?.length ?? 0,
      createdAt: parsed.createdAt,
      updatedAt: parsed.updatedAt,
    });
  }
  return items.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
}

export function deleteMindMapCollection(uid: string, id: string): boolean {
  if (!VALID_ID_RE.test(id)) return false;
  const dir = getSubDir(uid, 'mindmaps');
  const fp = path.resolve(dir, `${id}.json`);
  if (!fp.startsWith(dir + path.sep) || !fs.existsSync(fp)) return false;
  fs.rmSync(fp, { force: true });
  return true;
}

// ---- Spaced Repetition Flashcards ----

function getFlashcardsPath(uid: string): string {
  return path.resolve(getBaseDir(uid), 'flashcards.json');
}

export function listSpacedFlashcards(uid: string): SpacedFlashcard[] {
  const parsed = readJsonSafe<SpacedFlashcard[]>(getFlashcardsPath(uid), []);
  return Array.isArray(parsed) ? parsed.filter((c) => c.uid === uid) : [];
}

export function saveSpacedFlashcards(uid: string, cards: SpacedFlashcard[]): void {
  const filtered = cards.filter((c) => c.uid === uid).slice(0, 2000);
  writeJsonAtomic(getFlashcardsPath(uid), filtered);
}

export function upsertSpacedFlashcards(uid: string, newCards: SpacedFlashcard[]): SpacedFlashcard[] {
  const existing = listSpacedFlashcards(uid);
  const byId = new Map<string, SpacedFlashcard>();
  for (const c of existing) byId.set(c.id, c);
  for (const c of newCards) {
    assertId(c.id, 'ID flashcard');
    byId.set(c.id, { ...c, uid });
  }
  const merged = Array.from(byId.values()).sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
  saveSpacedFlashcards(uid, merged);
  return merged;
}

export function deleteSpacedFlashcard(uid: string, id: string): boolean {
  const list = listSpacedFlashcards(uid);
  const next = list.filter((c) => c.id !== id);
  if (next.length === list.length) return false;
  saveSpacedFlashcards(uid, next);
  return true;
}

// ---- Quiz & Exam Collections ----

export function saveQuizCollection(col: QuizCollection): void {
  assertId(col.id, 'ID kuis/ujian');
  const dir = getSubDir(col.uid, 'quizzes');
  const fp = path.resolve(dir, `${col.id}.json`);
  if (!fp.startsWith(dir + path.sep)) throw new Error('Path kuis tidak valid.');
  writeJsonAtomic(fp, col);
}

export function loadQuizCollection(uid: string, id: string): QuizCollection | null {
  if (!VALID_ID_RE.test(id)) return null;
  const dir = getSubDir(uid, 'quizzes');
  const fp = path.resolve(dir, `${id}.json`);
  if (!fp.startsWith(dir + path.sep)) return null;
  const parsed = readJsonSafe<QuizCollection | null>(fp, null);
  if (!parsed || parsed.uid !== uid || parsed.id !== id) return null;
  return parsed;
}

export function listQuizCollections(uid: string): QuizCollectionSummary[] {
  const dir = getSubDir(uid, 'quizzes');
  const items: QuizCollectionSummary[] = [];
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    const parsed = readJsonSafe<QuizCollection | null>(path.join(dir, file), null);
    if (!parsed || parsed.uid !== uid) continue;
    items.push({
      id: parsed.id,
      title: parsed.title,
      folder: parsed.folder || 'Umum',
      kind: parsed.kind,
      documentTitle: parsed.documentTitle ?? null,
      difficulty: parsed.difficulty,
      questionCount: parsed.questions?.length ?? 0,
      durationMinutes: parsed.durationMinutes,
      createdAt: parsed.createdAt,
      updatedAt: parsed.updatedAt,
    });
  }
  return items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export function deleteQuizCollection(uid: string, id: string): boolean {
  if (!VALID_ID_RE.test(id)) return false;
  const dir = getSubDir(uid, 'quizzes');
  const fp = path.resolve(dir, `${id}.json`);
  if (!fp.startsWith(dir + path.sep) || !fs.existsSync(fp)) return false;
  fs.rmSync(fp, { force: true });
  return true;
}

// ---- Exam Attempts & Smart Grading Results ----

export function saveExamAttempt(attempt: ExamAttemptResult): void {
  assertId(attempt.id, 'ID percobaan ujian');
  const dir = getSubDir(attempt.uid, 'attempts');
  const fp = path.resolve(dir, `${attempt.id}.json`);
  if (!fp.startsWith(dir + path.sep)) throw new Error('Path hasil ujian tidak valid.');
  writeJsonAtomic(fp, attempt);
}

export function loadExamAttempt(uid: string, id: string): ExamAttemptResult | null {
  if (!VALID_ID_RE.test(id)) return null;
  const dir = getSubDir(uid, 'attempts');
  const fp = path.resolve(dir, `${id}.json`);
  if (!fp.startsWith(dir + path.sep)) return null;
  const parsed = readJsonSafe<ExamAttemptResult | null>(fp, null);
  if (!parsed || parsed.uid !== uid || parsed.id !== id) return null;
  return parsed;
}

export function listExamAttempts(uid: string): ExamAttemptResult[] {
  const dir = getSubDir(uid, 'attempts');
  const items: ExamAttemptResult[] = [];
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    const parsed = readJsonSafe<ExamAttemptResult | null>(path.join(dir, file), null);
    if (!parsed || parsed.uid !== uid) continue;
    items.push(parsed);
  }
  return items.sort((a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime());
}

// ---- Exam Autosave Drafts ----

export function saveExamDraft(draft: ExamDraftSession): void {
  assertId(draft.collectionId, 'ID koleksi ujian');
  const dir = getSubDir(draft.uid, 'drafts');
  const fp = path.resolve(dir, `${draft.collectionId}.json`);
  if (!fp.startsWith(dir + path.sep)) throw new Error('Path draf ujian tidak valid.');
  writeJsonAtomic(fp, draft);
}

export function loadExamDraft(uid: string, collectionId: string): ExamDraftSession | null {
  if (!VALID_ID_RE.test(collectionId)) return null;
  const dir = getSubDir(uid, 'drafts');
  const fp = path.resolve(dir, `${collectionId}.json`);
  if (!fp.startsWith(dir + path.sep)) return null;
  const parsed = readJsonSafe<ExamDraftSession | null>(fp, null);
  if (!parsed || parsed.uid !== uid) return null;
  return parsed;
}

export function deleteExamDraft(uid: string, collectionId: string): void {
  if (!VALID_ID_RE.test(collectionId)) return;
  const dir = getSubDir(uid, 'drafts');
  const fp = path.resolve(dir, `${collectionId}.json`);
  if (fp.startsWith(dir + path.sep) && fs.existsSync(fp)) fs.rmSync(fp, { force: true });
}

// ---- Question Generator Sets ----

export function saveQuestionBankSet(set: QuestionBankSet): void {
  assertId(set.id, 'ID bank pertanyaan');
  const dir = getSubDir(set.uid, 'question_sets');
  const fp = path.resolve(dir, `${set.id}.json`);
  if (!fp.startsWith(dir + path.sep)) throw new Error('Path bank pertanyaan tidak valid.');
  writeJsonAtomic(fp, set);
}

export function loadQuestionBankSet(uid: string, id: string): QuestionBankSet | null {
  if (!VALID_ID_RE.test(id)) return null;
  const dir = getSubDir(uid, 'question_sets');
  const fp = path.resolve(dir, `${id}.json`);
  if (!fp.startsWith(dir + path.sep)) return null;
  const parsed = readJsonSafe<QuestionBankSet | null>(fp, null);
  if (!parsed || parsed.uid !== uid || parsed.id !== id) return null;
  return parsed;
}

export function listQuestionBankSets(uid: string): QuestionBankSetSummary[] {
  const dir = getSubDir(uid, 'question_sets');
  const items: QuestionBankSetSummary[] = [];
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    const parsed = readJsonSafe<QuestionBankSet | null>(path.join(dir, file), null);
    if (!parsed || parsed.uid !== uid) continue;
    items.push({
      id: parsed.id,
      title: parsed.title,
      folder: parsed.folder || 'Umum',
      documentTitle: parsed.documentTitle ?? null,
      questionCount: parsed.questions?.length ?? 0,
      createdAt: parsed.createdAt,
      updatedAt: parsed.updatedAt,
    });
  }
  return items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export function deleteQuestionBankSet(uid: string, id: string): boolean {
  if (!VALID_ID_RE.test(id)) return false;
  const dir = getSubDir(uid, 'question_sets');
  const fp = path.resolve(dir, `${id}.json`);
  if (!fp.startsWith(dir + path.sep) || !fs.existsSync(fp)) return false;
  fs.rmSync(fp, { force: true });
  return true;
}

// ---- Aggregated Learning Dashboard Statistics ----

export function computeLearningDashboardStats(uid: string): LearningDashboardStats {
  const now = new Date();
  const cards = listSpacedFlashcards(uid);
  const attempts = listExamAttempts(uid);
  const mindMaps = listMindMapCollections(uid);
  const quizzes = listQuizCollections(uid);
  const questionSets = listQuestionBankSets(uid);
  const meta = readJsonSafe<LearningMeta>(getMetaPath(uid), {
    totalReviewsCount: 0,
    extraStudySeconds: 0,
  });

  let masteredCards = 0;
  let dueTodayCards = 0;
  let overdueCards = 0;
  let learningCards = 0;
  let newCards = 0;

  // Upcoming 7-day schedule
  const bucketLabels = ['Hari ini', 'Besok', '+2 hr', '+3 hr', '+4 hr', '+5 hr', '+6 hr'];
  const upcomingCounts = [0, 0, 0, 0, 0, 0, 0];
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);

  for (const c of cards) {
    if (c.sm2.status === 'mastered') masteredCards += 1;
    else if (c.sm2.status === 'new') newCards += 1;
    else if (c.sm2.status === 'learning') learningCards += 1;

    if (isCardOverdue(c.sm2, now)) overdueCards += 1;
    if (isCardDueToday(c.sm2, now)) {
      dueTodayCards += 1;
      upcomingCounts[0] += 1;
    } else {
      const diffDays = Math.floor(
        (new Date(c.sm2.dueDate).getTime() - startOfToday.getTime()) / 86_400_000
      );
      if (diffDays >= 1 && diffDays <= 6) {
        upcomingCounts[diffDays] += 1;
      }
    }
  }

  const totalScoreSum = attempts.reduce((acc, a) => acc + a.finalScorePercent, 0);
  const averageScorePercent =
    attempts.length > 0 ? Math.round(totalScoreSum / attempts.length) : 0;
  const totalAttemptSeconds = attempts.reduce((acc, a) => acc + (a.durationSeconds || 0), 0);

  const weakMap = new Map<string, number>();
  for (const att of attempts.slice(0, 30)) {
    for (const wt of att.weakTopics || []) {
      const key = wt.trim();
      if (!key) continue;
      weakMap.set(key, (weakMap.get(key) ?? 0) + 1);
    }
  }

  const weakTopics = Array.from(weakMap.entries())
    .map(([topic, count]) => ({ topic, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  const scoreHistory = attempts
    .slice(0, 12)
    .reverse()
    .map((a) => ({
      id: a.id,
      title: a.collectionTitle,
      scorePercent: a.finalScorePercent,
      kind: a.kind,
      completedAt: a.completedAt,
    }));

  return {
    totalFlashcards: cards.length,
    masteredCards,
    dueTodayCards,
    overdueCards,
    learningCards,
    newCards,
    totalMindMaps: mindMaps.length,
    totalQuizCollections: quizzes.length,
    totalQuestionSets: questionSets.length,
    totalAttempts: attempts.length,
    averageScorePercent,
    totalStudySeconds: totalAttemptSeconds + meta.extraStudySeconds,
    totalReviewsCount: meta.totalReviewsCount,
    scoreHistory,
    weakTopics,
    upcomingSchedule: bucketLabels.map((label, i) => ({
      label,
      count: upcomingCounts[i],
    })),
  };
}
