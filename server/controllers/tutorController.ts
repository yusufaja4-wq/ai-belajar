import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  deleteTutorSessionStorage,
  finalizeTutorSession,
  listTutorSessions,
  loadTutorSession,
  saveTutorSession,
} from '../services/tutorStorageService.ts';
import { generateTutorSessionEvaluation } from '../services/tutorEvaluationService.ts';
import { TUTOR_MODE_LABELS, TUTOR_VOICES } from '../services/tutorTypes.ts';
import { ENV } from '../config/env.ts';

const patchSessionSchema = z.object({
  title: z.string().trim().min(1).max(140).optional(),
  topic: z.string().trim().min(1).max(200).optional(),
  durationSeconds: z.number().int().min(0).max(86400).optional(),
});

function requireUid(req: Request, res: Response): string | null {
  const uid = req.authUser?.uid;
  if (!uid) {
    res.status(401).json({ error: 'Akses ditolak. Silakan login terlebih dahulu.', code: 'AUTH_REQUIRED' });
    return null;
  }
  return uid;
}

export function getTutorMeta(_req: Request, res: Response) {
  res.json({
    liveConfigured: ENV.GEMINI_CONFIGURED,
    model: 'gemini-4-live',
    transport: 'websocket_pcm',
    inputSampleRate: 16000,
    outputSampleRate: 24000,
    modes: TUTOR_MODE_LABELS,
    voices: TUTOR_VOICES,
  });
}

export function getTutorSessions(req: Request, res: Response) {
  const uid = requireUid(req, res);
  if (!uid) return;
  const q = typeof req.query.q === 'string' ? req.query.q : '';
  const sessions = listTutorSessions(uid, q);
  res.json({ sessions });
}

export function getTutorSessionDetail(req: Request, res: Response) {
  const uid = requireUid(req, res);
  if (!uid) return;
  const sessionId = String(req.params.sessionId || '');
  const session = loadTutorSession(uid, sessionId);
  if (!session) {
    res.status(404).json({ error: 'Sesi Live AI Tutor tidak ditemukan.' });
    return;
  }
  res.json({ session });
}

export function patchTutorSession(req: Request, res: Response) {
  const uid = requireUid(req, res);
  if (!uid) return;
  const sessionId = String(req.params.sessionId || '');
  const session = loadTutorSession(uid, sessionId);
  if (!session) {
    res.status(404).json({ error: 'Sesi Live AI Tutor tidak ditemukan.' });
    return;
  }

  const parsed = patchSessionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Data pembaruan sesi tidak valid.' });
    return;
  }

  if (parsed.data.title) session.title = parsed.data.title;
  if (parsed.data.topic) session.topic = parsed.data.topic;
  if (typeof parsed.data.durationSeconds === 'number') {
    session.durationSeconds = Math.max(session.durationSeconds, parsed.data.durationSeconds);
  }
  session.updatedAt = new Date().toISOString();
  saveTutorSession(session);
  res.json({ session });
}

export function deleteTutorSession(req: Request, res: Response) {
  const uid = requireUid(req, res);
  if (!uid) return;
  const sessionId = String(req.params.sessionId || '');
  const deleted = deleteTutorSessionStorage(uid, sessionId);
  if (!deleted) {
    res.status(404).json({ error: 'Sesi Live AI Tutor tidak ditemukan.' });
    return;
  }
  res.json({ deleted: true, sessionId });
}

export async function postEvaluateTutorSession(req: Request, res: Response) {
  const uid = requireUid(req, res);
  if (!uid) return;
  const sessionId = String(req.params.sessionId || '');
  const session = loadTutorSession(uid, sessionId);
  if (!session) {
    res.status(404).json({ error: 'Sesi Live AI Tutor tidak ditemukan.' });
    return;
  }

  finalizeTutorSession(session);

  try {
    const evaluation = await generateTutorSessionEvaluation(session);
    session.evaluation = evaluation;
    session.status = evaluation.hasSufficientData ? 'evaluated' : 'ended';
    session.updatedAt = new Date().toISOString();
    saveTutorSession(session);
    res.json({ session, evaluation });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const status = /429|RESOURCE_EXHAUSTED|quota/i.test(msg) ? 429 : /belum terkonfigurasi/i.test(msg) ? 503 : 502;
    res.status(status).json({
      error:
        status === 429
          ? 'Kuota AI evaluasi sedang penuh sementara. Coba beberapa saat lagi.'
          : 'Gagal menghasilkan evaluasi sesi AI. Silakan coba lagi.',
    });
  }
}
