import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../middleware/errorHandler.ts';
import { buildAiReadinessStatus, buildSessionPayload } from '../services/authService.ts';
import {
  documentMetadataSchema,
  passwordResetRequestSchema,
  profileUpdateSchema,
  quizAttemptSchema,
  studyNoteSchema,
} from '../services/validationService.ts';

export function getHealth(_req: Request, res: Response) {
  res.json({
    status: 'ok',
    service: 'ai-study-master-api',
    timestamp: new Date().toISOString(),
  });
}

export function getMe(req: Request, res: Response) {
  if (!req.authUser) {
    throw new AppError('Autentikasi diperlukan.', 401, 'AUTH_REQUIRED');
  }
  res.json(buildSessionPayload(req.authUser));
}

export function verifySession(req: Request, res: Response) {
  if (!req.authUser) {
    throw new AppError('Sesi tidak valid.', 401, 'INVALID_SESSION');
  }
  res.json(buildSessionPayload(req.authUser));
}

export function getDashboardReadiness(req: Request, res: Response) {
  if (!req.authUser) {
    throw new AppError('Autentikasi diperlukan.', 401, 'AUTH_REQUIRED');
  }
  res.json({
    uid: req.authUser.uid,
    emailVerified: req.authUser.emailVerified,
    readiness: buildAiReadinessStatus(),
  });
}

export function validateDocumentPayload(req: Request, res: Response, next: NextFunction) {
  const parsed = documentMetadataSchema.safeParse(req.body);
  if (!parsed.success) {
    next(new AppError(parsed.error.issues[0]?.message || 'Metadata dokumen tidak valid.', 400, 'VALIDATION_ERROR'));
    return;
  }
  res.json({
    valid: true,
    ownerUid: req.authUser?.uid,
    sanitized: parsed.data,
  });
}

export function validateQuizResultPayload(req: Request, res: Response, next: NextFunction) {
  const parsed = quizAttemptSchema.safeParse(req.body);
  if (!parsed.success) {
    next(new AppError(parsed.error.issues[0]?.message || 'Data hasil evaluasi tidak valid.', 400, 'VALIDATION_ERROR'));
    return;
  }
  const accuracy = Math.round((parsed.data.score / parsed.data.total) * 100);
  res.json({
    valid: true,
    ownerUid: req.authUser?.uid,
    accuracyPercent: accuracy,
    sanitized: parsed.data,
  });
}

export function validateProfilePayload(req: Request, res: Response, next: NextFunction) {
  const parsed = profileUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    next(new AppError(parsed.error.issues[0]?.message || 'Data profil tidak valid.', 400, 'VALIDATION_ERROR'));
    return;
  }
  res.json({
    valid: true,
    ownerUid: req.authUser?.uid,
    sanitized: parsed.data,
  });
}

export function validateStudyNotePayload(req: Request, res: Response, next: NextFunction) {
  const parsed = studyNoteSchema.safeParse(req.body);
  if (!parsed.success) {
    next(new AppError(parsed.error.issues[0]?.message || 'Catatan ringkasan tidak valid.', 400, 'VALIDATION_ERROR'));
    return;
  }
  res.json({
    valid: true,
    ownerUid: req.authUser?.uid,
    sanitized: parsed.data,
  });
}

export function requestPasswordResetHint(req: Request, res: Response, next: NextFunction) {
  const parsed = passwordResetRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    next(new AppError(parsed.error.issues[0]?.message || 'Alamat email tidak valid.', 400, 'VALIDATION_ERROR'));
    return;
  }
  // Never reveal whether an email exists to prevent user enumeration
  res.json({
    accepted: true,
    message: 'Jika email terdaftar, tautan reset password akan dikirim melalui layanan autentikasi.',
  });
}
