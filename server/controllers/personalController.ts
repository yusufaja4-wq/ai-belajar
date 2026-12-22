import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  generateAdaptiveWeaknessReport,
  generateAiLearningPath,
  generateAiStudyPlan,
  generateDailyAssistantBrief,
} from '../services/geminiPersonalService.ts';
import {
  appendStudySessionLog,
  computeHabitSummary,
  computePersonalAnalytics,
  listCalendarEvents,
  listLearningPaths,
  listStudyGoals,
  listStudySessionLogs,
  loadDailyBrief,
  loadPersonalProfile,
  loadStudyPlan,
  loadWeaknessReport,
  saveCalendarEvents,
  saveDailyBrief,
  saveLearningPaths,
  savePersonalProfile,
  saveStudyGoals,
  saveStudyPlan,
  saveWeaknessReport,
  todayDateStr,
} from '../services/personalStorageService.ts';
import type { CalendarEventType, EventPriority, StudyCalendarEvent, StudyGoal } from '../services/personalTypes.ts';

function getUid(req: Request, res: Response): string | null {
  const uid = req.authUser?.uid;
  if (!uid) {
    res.status(401).json({ error: 'Autentikasi diperlukan.' });
    return null;
  }
  return uid;
}

function handleErr(res: Response, err: unknown, fallback: string) {
  const msg = err instanceof Error ? err.message : fallback;
  if (/429|quota|RESOURCE_EXHAUSTED|rate limit/i.test(msg)) {
    res.status(429).json({ error: 'Kuota AI sedang sibuk. Coba beberapa saat lagi.' });
    return;
  }
  if (/belum terkonfigurasi/i.test(msg)) {
    res.status(503).json({ error: msg });
    return;
  }
  console.error('[Stage9 Personal]', msg);
  res.status(502).json({ error: fallback });
}

// ---- Overview Dashboard ----

export function getPersonalOverview(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  res.json({
    profile: loadPersonalProfile(uid),
    goals: listStudyGoals(uid),
    events: listCalendarEvents(uid),
    plan: loadStudyPlan(uid),
    learningPaths: listLearningPaths(uid),
    weaknessReport: loadWeaknessReport(uid),
    dailyBrief: loadDailyBrief(uid),
    habits: computeHabitSummary(uid),
    analytics: computePersonalAnalytics(uid),
    recentLogs: listStudySessionLogs(uid).slice(0, 15),
  });
}

// ---- Profile ----

const profileSchema = z.object({
  subjects: z.array(z.string().min(1).max(60)).max(20).optional(),
  targetGoals: z.string().max(1000).optional(),
  skillLevel: z.enum(['beginner', 'intermediate', 'advanced']).optional(),
  dailyStudyMinutes: z.number().int().min(10).max(600).optional(),
  weeklyTargetSessions: z.number().int().min(1).max(30).optional(),
  preferredTime: z.enum(['morning', 'afternoon', 'evening', 'night']).optional(),
  learningStyle: z.enum(['visual', 'reading', 'auditory', 'practice', 'mixed']).optional(),
  weakFocusNotes: z.string().max(1000).optional(),
});

export function putPersonalProfile(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  const parsed = profileSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Data profil belajar tidak valid.' });
    return;
  }
  const existing = loadPersonalProfile(uid);
  const updated = {
    ...existing,
    ...parsed.data,
    uid,
    updatedAt: new Date().toISOString(),
  };
  savePersonalProfile(updated);
  res.json({ profile: updated });
}

// ---- Goals ----

const goalCreateSchema = z.object({
  title: z.string().min(1).max(160),
  subject: z.string().min(1).max(80),
  description: z.string().max(600).optional(),
  targetValue: z.number().min(1).max(10000),
  currentValue: z.number().min(0).max(10000).optional(),
  unit: z.string().min(1).max(40),
  deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

const goalPatchSchema = goalCreateSchema.partial().extend({
  status: z.enum(['active', 'completed']).optional(),
});

export function getGoals(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  res.json({ items: listStudyGoals(uid) });
}

export function postGoal(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  const parsed = goalCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Data target belajar tidak valid.' });
    return;
  }
  const now = new Date().toISOString();
  const goal: StudyGoal = {
    id: `goal_${crypto.randomBytes(4).toString('hex')}`,
    uid,
    title: parsed.data.title.trim(),
    subject: parsed.data.subject.trim(),
    description: parsed.data.description?.trim() || '',
    targetValue: parsed.data.targetValue,
    currentValue: Math.min(parsed.data.currentValue ?? 0, parsed.data.targetValue),
    unit: parsed.data.unit.trim(),
    deadline: parsed.data.deadline,
    status: (parsed.data.currentValue ?? 0) >= parsed.data.targetValue ? 'completed' : 'active',
    completedAt: (parsed.data.currentValue ?? 0) >= parsed.data.targetValue ? now : null,
    createdAt: now,
    updatedAt: now,
  };
  const list = listStudyGoals(uid);
  list.unshift(goal);
  saveStudyGoals(uid, list);
  res.status(201).json({ item: goal });
}

export function patchGoal(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  const parsed = goalPatchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Perubahan target tidak valid.' });
    return;
  }
  const list = listStudyGoals(uid);
  const idx = list.findIndex((g) => g.id === req.params.id);
  if (idx < 0) {
    res.status(404).json({ error: 'Target tidak ditemukan.' });
    return;
  }
  const now = new Date().toISOString();
  const next = { ...list[idx], ...parsed.data, updatedAt: now };
  if (parsed.data.status === 'completed') {
    next.currentValue = next.targetValue;
    next.completedAt = now;
  } else if (parsed.data.status === 'active') {
    next.completedAt = null;
  } else if (next.currentValue >= next.targetValue) {
    next.status = 'completed';
    next.completedAt = next.completedAt || now;
  }
  list[idx] = next;
  saveStudyGoals(uid, list);
  res.json({ item: next });
}

export function deleteGoal(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  const list = listStudyGoals(uid);
  const next = list.filter((g) => g.id !== req.params.id);
  if (next.length === list.length) {
    res.status(404).json({ error: 'Target tidak ditemukan.' });
    return;
  }
  saveStudyGoals(uid, next);
  res.json({ deleted: true });
}

// ---- Calendar Events ----

const eventCreateSchema = z.object({
  title: z.string().min(1).max(160),
  subject: z.string().max(80).optional(),
  type: z.enum(['study', 'review', 'quiz', 'exam', 'deadline', 'reading']),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  durationMinutes: z.number().int().min(5).max(480).optional(),
  priority: z.enum(['low', 'medium', 'high']).optional(),
  reminderMinutes: z.number().int().min(0).max(1440).optional(),
  docId: z.string().max(128).nullable().optional(),
  notes: z.string().max(600).optional(),
});

const eventPatchSchema = eventCreateSchema.partial().extend({
  completed: z.boolean().optional(),
});

export function getCalendarEvents(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  res.json({ items: listCalendarEvents(uid) });
}

export function postCalendarEvent(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  const parsed = eventCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Data kegiatan kalender tidak valid.' });
    return;
  }
  const now = new Date().toISOString();
  const ev: StudyCalendarEvent = {
    id: `ev_${crypto.randomBytes(4).toString('hex')}`,
    uid,
    title: parsed.data.title.trim(),
    subject: parsed.data.subject?.trim() || 'Umum',
    type: parsed.data.type as CalendarEventType,
    date: parsed.data.date,
    startTime: parsed.data.startTime || '19:00',
    durationMinutes: parsed.data.durationMinutes ?? 45,
    priority: (parsed.data.priority ?? 'medium') as EventPriority,
    completed: false,
    reminderMinutes: parsed.data.reminderMinutes ?? 15,
    docId: parsed.data.docId ?? null,
    notes: parsed.data.notes?.trim() || '',
    createdAt: now,
    updatedAt: now,
  };
  const list = listCalendarEvents(uid);
  list.push(ev);
  saveCalendarEvents(uid, list);
  res.status(201).json({ item: ev });
}

export function patchCalendarEvent(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  const parsed = eventPatchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Perubahan kegiatan kalender tidak valid.' });
    return;
  }
  const list = listCalendarEvents(uid);
  const idx = list.findIndex((e) => e.id === req.params.id);
  if (idx < 0) {
    res.status(404).json({ error: 'Kegiatan tidak ditemukan.' });
    return;
  }
  list[idx] = { ...list[idx], ...parsed.data, updatedAt: new Date().toISOString() };
  saveCalendarEvents(uid, list);
  res.json({ item: list[idx] });
}

export function deleteCalendarEvent(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  const list = listCalendarEvents(uid);
  const next = list.filter((e) => e.id !== req.params.id);
  if (next.length === list.length) {
    res.status(404).json({ error: 'Kegiatan tidak ditemukan.' });
    return;
  }
  saveCalendarEvents(uid, next);
  res.json({ deleted: true });
}

// ---- Manual Study Session Log ----

const sessionLogSchema = z.object({
  subject: z.string().min(1).max(80),
  topic: z.string().min(1).max(160),
  durationMinutes: z.number().int().min(1).max(480),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export function postStudySessionLog(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  const parsed = sessionLogSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Catatan sesi belajar tidak valid.' });
    return;
  }
  const log = {
    id: `slog_${crypto.randomBytes(4).toString('hex')}`,
    uid,
    subject: parsed.data.subject.trim(),
    topic: parsed.data.topic.trim(),
    durationMinutes: parsed.data.durationMinutes,
    source: 'manual' as const,
    date: parsed.data.date || todayDateStr(),
    createdAt: new Date().toISOString(),
  };
  appendStudySessionLog(uid, log);
  res.status(201).json({ item: log, habits: computeHabitSummary(uid) });
}

// ---- AI Study Planner ----

export async function postGenerateStudyPlan(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  const focusNotes = typeof req.body?.focusNotes === 'string' ? req.body.focusNotes.slice(0, 600) : undefined;
  try {
    const plan = await generateAiStudyPlan({ uid, focusNotes });
    saveStudyPlan(plan);
    res.status(201).json({ plan });
  } catch (err) {
    handleErr(res, err, 'Gagal membuat jadwal belajar AI.');
  }
}

export function postApplyPlanToCalendar(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  const plan = loadStudyPlan(uid);
  if (!plan) {
    res.status(404).json({ error: 'Belum ada rencana belajar AI yang tersimpan.' });
    return;
  }
  const today = todayDateStr();
  const existing = listCalendarEvents(uid);
  const now = new Date().toISOString();
  const added: StudyCalendarEvent[] = plan.dailyPlan.map((b, i) => ({
    id: `ev_${crypto.randomBytes(4).toString('hex')}`,
    uid,
    title: b.topic,
    subject: b.subject,
    type: b.activityType,
    date: today,
    startTime: /^\d{2}:\d{2}/.test(b.timeSlot) ? b.timeSlot.slice(0, 5) : `${String(8 + i * 2).padStart(2, '0')}:00`,
    durationMinutes: b.durationMinutes,
    priority: b.priority,
    completed: false,
    reminderMinutes: 15,
    docId: null,
    notes: b.notes,
    createdAt: now,
    updatedAt: now,
  }));
  saveCalendarEvents(uid, [...existing, ...added]);
  res.status(201).json({ addedCount: added.length, items: listCalendarEvents(uid) });
}

// ---- AI Learning Path ----

const genPathSchema = z.object({
  subject: z.string().min(1).max(120),
  targetLevel: z.string().min(1).max(200),
  docId: z.string().max(128).nullable().optional(),
});

export async function postGenerateLearningPath(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  const parsed = genPathSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Input jalur belajar tidak valid.' });
    return;
  }
  try {
    const pathItem = await generateAiLearningPath({
      uid,
      subject: parsed.data.subject,
      targetLevel: parsed.data.targetLevel,
      docId: parsed.data.docId,
    });
    const list = listLearningPaths(uid);
    list.unshift(pathItem);
    saveLearningPaths(uid, list);
    res.status(201).json({ item: pathItem });
  } catch (err) {
    handleErr(res, err, 'Gagal membuat jalur belajar AI.');
  }
}

export function patchLearningPathStage(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  const stageOrder = Number(req.params.order);
  const completed = Boolean(req.body?.completed);
  const list = listLearningPaths(uid);
  const idx = list.findIndex((p) => p.id === req.params.id);
  if (idx < 0) {
    res.status(404).json({ error: 'Jalur belajar tidak ditemukan.' });
    return;
  }
  list[idx].stages = list[idx].stages.map((s) =>
    s.order === stageOrder ? { ...s, completed } : s
  );
  list[idx].updatedAt = new Date().toISOString();
  saveLearningPaths(uid, list);
  res.json({ item: list[idx] });
}

export function deleteLearningPath(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  const list = listLearningPaths(uid);
  const next = list.filter((p) => p.id !== req.params.id);
  if (next.length === list.length) {
    res.status(404).json({ error: 'Jalur belajar tidak ditemukan.' });
    return;
  }
  saveLearningPaths(uid, next);
  res.json({ deleted: true });
}

// ---- AI Weakness Detector & Adaptive Learning ----

export async function postRunWeaknessDetector(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  try {
    const report = await generateAdaptiveWeaknessReport(uid);
    saveWeaknessReport(report);
    res.json({ report });
  } catch (err) {
    handleErr(res, err, 'Gagal menganalisis kelemahan belajar.');
  }
}

// ---- AI Daily Study Assistant ----

export async function postRefreshDailyBrief(req: Request, res: Response) {
  const uid = getUid(req, res);
  if (!uid) return;
  try {
    const brief = await generateDailyAssistantBrief(uid);
    saveDailyBrief(brief);
    res.json({ brief });
  } catch (err) {
    handleErr(res, err, 'Gagal membuat ringkasan asisten harian.');
  }
}
