import type { NextFunction, Request, Response } from 'express';
import { ENV } from '../config/env.ts';

export class AppError extends Error {
  statusCode: number;
  code: string;

  constructor(message: string, statusCode = 400, code = 'BAD_REQUEST') {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function apiNotFoundHandler(_req: Request, res: Response) {
  res.status(404).json({
    error: 'Endpoint API tidak ditemukan.',
    code: 'NOT_FOUND',
  });
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
) {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
    });
    return;
  }

  if (err && typeof err === 'object' && 'name' in err && err.name === 'MulterError') {
    const code = 'code' in err ? String(err.code) : 'UPLOAD_ERROR';
    const status = code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    const message =
      code === 'LIMIT_FILE_SIZE'
        ? 'Ukuran berkas melebihi batas maksimal 50 MB per berkas.'
        : code === 'LIMIT_FILE_COUNT'
        ? 'Maksimal 10 berkas dapat diunggah dalam satu antrean.'
        : 'Unggahan berkas tidak valid.';
    res.status(status).json({ error: message, code });
    return;
  }

  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({
      error: 'Format JSON permintaan tidak valid.',
      code: 'INVALID_JSON',
    });
    return;
  }

  if (!ENV.IS_PROD) {
    console.error('[API Error]', err);
  }

  res.status(500).json({
    error: 'Terjadi kesalahan internal pada server.',
    code: 'INTERNAL_ERROR',
  });
}
