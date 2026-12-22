import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { UPLOAD_ROOT, getUserStorageDir, listUserJobs } from './documentStorageService.ts';
import { listArabicVocab, listReadingPracticeLogs } from './arabicStorageService.ts';
import {
  computeLearningDashboardStats,
  listExamAttempts,
  listSpacedFlashcards,
} from './learningStorageService.ts';
import { listTutorSessions, loadTutorSession } from './tutorStorageService.ts';
import type {
  AchievementItem,
  DailyAssistantBrief,
  HabitSummary,
  LearningPathResult,
  PersonalAnalytics,
  PersonalLearningProfile,
  StudyCalendarEvent,
  StudyGoal,
  StudyPlanResult,
  StudySessionLog,
  WeaknessReport,
} from './personalTypes.ts';

function getBaseDir(uid: string): string {
  const dir = path.resolve(getUserStorageDir(uid), 'personal_learning');
  if (!dir.startsWith(UPLOAD_ROOT + path.sep)) {
    throw new Error('Direktori Personal Learning tidak valid.');
  }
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

export function todayDateStr(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

// ---- Profile ----

export function loadPersonalProfile(uid: string): PersonalLearningProfile {
  const fp = path.resolve(getBaseDir(uid), 'profile.json');
  const fallback: PersonalLearningProfile = {
    uid,
    subjects: ['Nahwu', 'Ushul Fiqih'],
    targetGoals: '',
    skillLevel: 'intermediate',
    dailyStudyMinutes: 45,
    weeklyTargetSessions: 5,
    preferredTime: 'evening',
    learningStyle: 'mixed',
    weakFocusNotes: '',
    updatedAt: new Date().toISOString(),
  };
  const loaded = readJsonSafe<PersonalLearningProfile | null>(fp, null);
  if (!loaded || loaded.uid !== uid) return fallback;
  return loaded;
}

export function savePersonalProfile(profile: PersonalLearningProfile): void {
  const fp = path.resolve(getBaseDir(profile.uid), 'profile.json');
  writeJsonAtomic(fp, profile);
}

// ---- Goals ----

export function listStudyGoals(uid: string): StudyGoal[] {
  const fp = path.resolve(getBaseDir(uid), 'goals.json');
  const list = readJsonSafe<StudyGoal[]>(fp, []);
  return Array.isArray(list) ? list.filter((g) => g.uid === uid) : [];
}

export function saveStudyGoals(uid: string, goals: StudyGoal[]): void {
  const fp = path.resolve(getBaseDir(uid), 'goals.json');
  writeJsonAtomic(fp, goals.filter((g) => g.uid === uid).slice(0, 200));
}

// ---- Calendar Events ----

export function listCalendarEvents(uid: string): StudyCalendarEvent[] {
  const fp = path.resolve(getBaseDir(uid), 'events.json');
  const list = readJsonSafe<StudyCalendarEvent[]>(fp, []);
  return Array.isArray(list)
    ? list.filter((e) => e.uid === uid).sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`))
    : [];
}

export function saveCalendarEvents(uid: string, events: StudyCalendarEvent[]): void {
  const fp = path.resolve(getBaseDir(uid), 'events.json');
  writeJsonAtomic(fp, events.filter((e) => e.uid === uid).slice(0, 500));
}

// ---- Study Session Logs ----

export function listStudySessionLogs(uid: string): StudySessionLog[] {
  const fp = path.resolve(getBaseDir(uid), 'sessions.json');
  const list = readJsonSafe<StudySessionLog[]>(fp, []);
  return Array.isArray(list) ? list.filter((s) => s.uid === uid) : [];
}

export function appendStudySessionLog(uid: string, log: StudySessionLog): StudySessionLog[] {
  const list = listStudySessionLogs(uid);
  list.unshift({ ...log, uid });
  const capped = list.slice(0, 1000);
  const fp = path.resolve(getBaseDir(uid), 'sessions.json');
  writeJsonAtomic(fp, capped);
  return capped;
}

// ---- Latest AI Study Plan ----

export function loadStudyPlan(uid: string): StudyPlanResult | null {
  const fp = path.resolve(getBaseDir(uid), 'plan.json');
  const loaded = readJsonSafe<StudyPlanResult | null>(fp, null);
  return loaded && loaded.uid === uid ? loaded : null;
}

export function saveStudyPlan(plan: StudyPlanResult): void {
  const fp = path.resolve(getBaseDir(plan.uid), 'plan.json');
  writeJsonAtomic(fp, plan);
}

// ---- AI Learning Paths ----

export function listLearningPaths(uid: string): LearningPathResult[] {
  const fp = path.resolve(getBaseDir(uid), 'learning_paths.json');
  const list = readJsonSafe<LearningPathResult[]>(fp, []);
  return Array.isArray(list)
    ? list.filter((p) => p.uid === uid).sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
    : [];
}

export function saveLearningPaths(uid: string, paths: LearningPathResult[]): void {
  const fp = path.resolve(getBaseDir(uid), 'learning_paths.json');
  writeJsonAtomic(fp, paths.filter((p) => p.uid === uid).slice(0, 40));
}

// ---- Weakness Report ----

export function loadWeaknessReport(uid: string): WeaknessReport | null {
  const fp = path.resolve(getBaseDir(uid), 'weakness_report.json');
  const loaded = readJsonSafe<WeaknessReport | null>(fp, null);
  return loaded && loaded.uid === uid ? loaded : null;
}

export function saveWeaknessReport(report: WeaknessReport): void {
  const fp = path.resolve(getBaseDir(report.uid), 'weakness_report.json');
  writeJsonAtomic(fp, report);
}

// ---- Daily Assistant Brief ----

export function loadDailyBrief(uid: string, date = todayDateStr()): DailyAssistantBrief | null {
  const fp = path.resolve(getBaseDir(uid), 'daily_brief.json');
  const loaded = readJsonSafe<DailyAssistantBrief | null>(fp, null);
  if (!loaded || loaded.uid !== uid || loaded.date !== date) return null;
  return loaded;
}

export function saveDailyBrief(brief: DailyAssistantBrief): void {
  const fp = path.resolve(getBaseDir(brief.uid), 'daily_brief.json');
  writeJsonAtomic(fp, brief);
}

// ---- REAL Cross-Stage Signals for Weakness Detector ----

export function collectRealLearningSignals(uid: string) {
  const cards = listSpacedFlashcards(uid);
  const attempts = listExamAttempts(uid);
  const tutorSummaries = listTutorSessions(uid);
  const docs = listUserJobs(uid);

  const weakMap = new Map<string, { topic: string; reason: string; count: number }>();
  const masteredMap = new Map<string, { topic: string; reason: string }>();

  const bumpWeak = (topic: string, reason: string) => {
    const key = topic.trim().toLowerCase();
    if (!key) return;
    const prev = weakMap.get(key);
    if (prev) {
      prev.count += 1;
      if (!prev.reason.includes(reason)) prev.reason += `; ${reason}`;
    } else {
      weakMap.set(key, { topic: topic.trim(), reason, count: 1 });
    }
  };

  // From Stage 8 Quiz/Exam attempts
  for (const att of attempts.slice(0, 30)) {
    for (const wt of att.weakTopics || []) {
      bumpWeak(wt, `Kuis/Ujian "${att.collectionTitle}" (${att.finalScorePercent}%)`);
    }
    for (const mc of att.unmasteredConcepts || []) {
      bumpWeak(mc, 'Belum dikuasai pada evaluasi rubrik');
    }
    if (att.finalScorePercent >= 85 && (att.weakTopics?.length ?? 0) === 0) {
      masteredMap.set(att.collectionTitle.toLowerCase(), {
        topic: att.collectionTitle,
        reason: `Nilai ${att.finalScorePercent}% pada evaluasi ${att.kind}`,
      });
    }
  }

  // From Stage 8 SM-2 Flashcards (lapses & mastered decks)
  const deckMasteredCounts = new Map<string, { mastered: number; total: number }>();
  for (const c of cards) {
    if (c.sm2.lapses >= 1 || c.sm2.status === 'learning') {
      bumpWeak(c.deck, `Flashcard sering lupa (${c.sm2.lapses}x lapse)`);
    }
    const stat = deckMasteredCounts.get(c.deck) ?? { mastered: 0, total: 0 };
    stat.total += 1;
    if (c.sm2.status === 'mastered') stat.mastered += 1;
    deckMasteredCounts.set(c.deck, stat);
  }
  deckMasteredCounts.forEach((stat, deck) => {
    if (stat.total >= 2 && stat.mastered / stat.total >= 0.7) {
      masteredMap.set(deck.toLowerCase(), {
        topic: deck,
        reason: `${stat.mastered}/${stat.total} kartu dikuasai`,
      });
    }
  });

  // From Stage 6 Live AI Tutor Evaluations
  for (const ts of tutorSummaries.slice(0, 15)) {
    const full = loadTutorSession(uid, ts.id);
    if (!full?.evaluation) continue;
    for (const m of full.evaluation.misconceptions || []) {
      bumpWeak(m, `Sesi Tutor "${full.title}"`);
    }
    for (const r of full.evaluation.conceptsToReview || []) {
      bumpWeak(r, `Perlu review dari Tutor "${full.title}"`);
    }
    if ((full.evaluation.masteryScore ?? 0) >= 85) {
      masteredMap.set(full.topic.toLowerCase(), {
        topic: full.topic,
        reason: `Penguasaan Tutor ${full.evaluation.masteryScore}/100`,
      });
    }
  }

  const rawWeakTopics = Array.from(weakMap.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);
  const rawMasteredTopics = Array.from(masteredMap.values()).slice(0, 10);

  return {
    cards,
    attempts,
    tutorSummaries,
    docs,
    rawWeakTopics,
    rawMasteredTopics,
    sourceSignalsCount: attempts.length + cards.length + tutorSummaries.length,
  };
}

// ---- REAL Habit Tracker & Streaks ----

export function computeHabitSummary(uid: string): HabitSummary {
  const profile = loadPersonalProfile(uid);
  const manualLogs = listStudySessionLogs(uid);
  const attempts = listExamAttempts(uid);
  const tutorSessions = listTutorSessions(uid);
  const events = listCalendarEvents(uid);
  const cards = listSpacedFlashcards(uid);
  const goals = listStudyGoals(uid);
  const readingLogs = listReadingPracticeLogs(uid);

  const dayMap = new Map<string, { minutes: number; count: number }>();
  const addActivity = (isoDate: string, minutes: number) => {
    const d = (isoDate || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
    const prev = dayMap.get(d) ?? { minutes: 0, count: 0 };
    prev.minutes += Math.max(1, Math.round(minutes));
    prev.count += 1;
    dayMap.set(d, prev);
  };

  for (const s of manualLogs) addActivity(s.date, s.durationMinutes);
  for (const a of attempts) addActivity(a.completedAt, Math.max(2, Math.round(a.durationSeconds / 60)));
  for (const t of tutorSessions) addActivity(t.startedAt, Math.max(2, Math.round((t.durationSeconds || 120) / 60)));
  for (const e of events) if (e.completed) addActivity(e.date, e.durationMinutes);
  for (const c of cards) if (c.sm2.lastReviewedAt) addActivity(c.sm2.lastReviewedAt, 1);
  for (const r of readingLogs) addActivity(r.createdAt, 3);

  const now = new Date();
  const todayStr = todayDateStr(now);

  // Build last 30 days array
  const last30Days: Array<{ date: string; minutes: number; count: number }> = [];
  let activeDays30 = 0;
  let weekSessions = 0;

  for (let i = 29; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    const key = todayDateStr(d);
    const entry = dayMap.get(key) ?? { minutes: 0, count: 0 };
    last30Days.push({ date: key, minutes: entry.minutes, count: entry.count });
    if (entry.count > 0) activeDays30 += 1;
    if (i < 7) weekSessions += entry.count;
  }

  // Current streak (counting back from today or yesterday)
  let currentStreakDays = 0;
  let cursor = new Date(now);
  if (!dayMap.has(todayDateStr(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (dayMap.has(todayDateStr(cursor))) {
    currentStreakDays += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  // Longest streak across all recorded dates
  const sortedDates = Array.from(dayMap.keys()).sort();
  let longestStreakDays = 0;
  let run = 0;
  let prevMs = 0;
  for (const ds of sortedDates) {
    const ms = new Date(`${ds}T00:00:00Z`).getTime();
    if (prevMs && ms - prevMs === 86_400_000) run += 1;
    else run = 1;
    if (run > longestStreakDays) longestStreakDays = run;
    prevMs = ms;
  }

  let totalStudyMinutes = 0;
  let totalSessions = 0;
  dayMap.forEach((v) => {
    totalStudyMinutes += v.minutes;
    totalSessions += v.count;
  });

  const todayStudyMinutes = dayMap.get(todayStr)?.minutes ?? 0;
  const completedGoals = goals.filter((g) => g.status === 'completed').length;
  const masteredCards = cards.filter((c) => c.sm2.status === 'mastered').length;

  const achievements: AchievementItem[] = [
    {
      id: 'first_session',
      title: 'Langkah Pertama',
      description: 'Menyelesaikan 1 sesi belajar tercatat.',
      unlocked: totalSessions >= 1,
      progressLabel: `${Math.min(1, totalSessions)}/1`,
    },
    {
      id: 'streak_3',
      title: 'Konsisten 3 Hari',
      description: 'Belajar berturut-turut selama 3 hari.',
      unlocked: longestStreakDays >= 3,
      progressLabel: `${Math.min(3, longestStreakDays)}/3 hr`,
    },
    {
      id: 'streak_7',
      title: 'Pejuang Ilmu 7 Hari',
      description: 'Menjaga streak belajar 7 hari berturut-turut.',
      unlocked: longestStreakDays >= 7,
      progressLabel: `${Math.min(7, longestStreakDays)}/7 hr`,
    },
    {
      id: 'master_10_cards',
      title: 'Penghafal Tangguh',
      description: 'Menguasai minimal 10 flashcard di SM-2.',
      unlocked: masteredCards >= 10,
      progressLabel: `${Math.min(10, masteredCards)}/10`,
    },
    {
      id: 'quiz_5',
      title: 'Uji Diri Aktif',
      description: 'Menyelesaikan 5 sesi kuis atau ujian.',
      unlocked: attempts.length >= 5,
      progressLabel: `${Math.min(5, attempts.length)}/5`,
    },
    {
      id: 'goal_done',
      title: 'Target Tercapai',
      description: 'Menyelesaikan minimal 1 target belajar.',
      unlocked: completedGoals >= 1,
      progressLabel: `${Math.min(1, completedGoals)}/1`,
    },
  ];

  return {
    currentStreakDays,
    longestStreakDays,
    totalStudyMinutes,
    totalSessions,
    todayStudyMinutes,
    dailyTargetMinutes: profile.dailyStudyMinutes,
    weekSessions,
    weeklyTargetSessions: profile.weeklyTargetSessions,
    consistencyPercent: Math.round((activeDays30 / 30) * 100),
    last30Days,
    achievements,
  };
}

// ---- REAL Cross-Stage Personal Progress Analytics ----

export function computePersonalAnalytics(uid: string): PersonalAnalytics {
  const s8 = computeLearningDashboardStats(uid);
  const docs = listUserJobs(uid);
  const vocab = listArabicVocab(uid);
  const tutorSessions = listTutorSessions(uid);
  const goals = listStudyGoals(uid);
  const manualLogs = listStudySessionLogs(uid);
  const signals = collectRealLearningSignals(uid);

  const manualMin = manualLogs.reduce((acc, s) => acc + s.durationMinutes, 0);
  const quizMin = Math.round(
    signals.attempts.reduce((acc, a) => acc + (a.durationSeconds || 0), 0) / 60
  );
  const tutorMin = Math.round(
    tutorSessions.reduce((acc, t) => acc + (t.durationSeconds || 0), 0) / 60
  );
  const reviewMin = Math.round((s8.totalReviewsCount * 15) / 60);
  const totalMin = manualMin + quizMin + tutorMin + reviewMin;

  const goalsCompleted = goals.filter((g) => g.status === 'completed').length;
  const goalsProgressPercent =
    goals.length > 0
      ? Math.round(
          goals.reduce((acc, g) => {
            if (g.status === 'completed') return acc + 100;
            const pct = g.targetValue > 0 ? Math.min(100, Math.round((g.currentValue / g.targetValue) * 100)) : 0;
            return acc + pct;
          }, 0) / goals.length
        )
      : 0;

  const skillTimeline = s8.scoreHistory.map((h) => ({
    label: new Date(h.completedAt).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }),
    scorePercent: h.scorePercent,
    kind: h.kind,
  }));

  return {
    totalStudyHours: Number((totalMin / 60).toFixed(1)),
    totalDocuments: docs.length,
    totalFlashcards: s8.totalFlashcards,
    masteredFlashcards: s8.masteredCards,
    dueFlashcards: s8.dueTodayCards,
    totalAttempts: s8.totalAttempts,
    averageScorePercent: s8.averageScorePercent,
    goalsTotal: goals.length,
    goalsCompleted,
    goalsProgressPercent,
    arabicVocabCount: vocab.length,
    tutorSessionsCount: tutorSessions.length,
    skillTimeline,
    studyBySource: [
      { source: 'Kuis & Ujian', minutes: quizMin },
      { source: 'Live AI Tutor', minutes: tutorMin },
      { source: 'Review SM-2', minutes: reviewMin },
      { source: 'Sesi Mandiri', minutes: manualMin },
    ],
    masteredTopics: signals.rawMasteredTopics.map((m) => m.topic),
    weakTopics: signals.rawWeakTopics.map((w) => ({ topic: w.topic, count: w.count })),
  };
}
