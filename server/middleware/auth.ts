import type { NextFunction, Request, Response } from 'express';
import { adminAuth } from '../config/firebaseAdmin.ts';

export interface VerifiedUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
  authTime: number;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: VerifiedUser;
    }
  }
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      error: 'Akses ditolak. Silakan login terlebih dahulu.',
      code: 'AUTH_REQUIRED',
    });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token || token.length > 4096) {
    res.status(401).json({
      error: 'Token autentikasi tidak valid.',
      code: 'INVALID_TOKEN',
    });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.authUser = {
      uid: decoded.uid,
      email: decoded.email ?? null,
      emailVerified: Boolean(decoded.email_verified),
      name: typeof decoded.name === 'string' ? decoded.name : null,
      authTime: decoded.auth_time,
    };
    next();
  } catch {
    res.status(401).json({
      error: 'Sesi Anda telah berakhir atau tidak valid. Silakan login kembali.',
      code: 'TOKEN_VERIFICATION_FAILED',
    });
  }
}
