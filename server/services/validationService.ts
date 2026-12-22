import { z } from 'zod';

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]+$/;

export const documentMetadataSchema = z.object({
  title: z.string().trim().min(1, 'Judul dokumen wajib diisi.').max(200),
  fileName: z
    .string()
    .trim()
    .min(1)
    .max(240)
    .refine(
      (name) => !name.includes('..') && !name.includes('/') && !name.includes('\\'),
      'Nama berkas tidak valid.'
    ),
  fileType: z.enum(['PDF', 'DOCX', 'PPTX', 'TXT', 'JPG', 'PNG']),
  fileSizeBytes: z.number().int().min(0).max(15 * 1024 * 1024, 'Ukuran file maksimal 15 MB.'),
  category: z.enum([
    'Kitab Klasik',
    'Tafsir & Hadits',
    'Fiqih & Ushul',
    'Bahasa Arab',
    'Sains & Teknologi',
    'Umum',
  ]),
  folderId: z.string().max(128).regex(SAFE_ID_REGEX).nullable().optional(),
});

export const quizAttemptSchema = z
  .object({
    mode: z.enum(['quiz', 'exam']),
    topic: z.string().trim().min(1).max(160),
    score: z.number().int().min(0).max(500),
    total: z.number().int().min(1).max(500),
    durationSeconds: z.number().int().min(0).max(86400),
  })
  .refine((data) => data.score <= data.total, {
    message: 'Skor tidak boleh melebihi jumlah soal.',
    path: ['score'],
  });

export const profileUpdateSchema = z.object({
  displayName: z.string().trim().min(1, 'Nama wajib diisi.').max(120),
  academicRole: z.string().trim().max(120),
  bio: z.string().trim().max(600),
  dailyGoalMinutes: z.number().int().min(10).max(360),
});

export const studyNoteSchema = z.object({
  title: z.string().trim().min(1).max(200),
  subject: z.string().trim().min(1).max(100),
  content: z.string().max(15000),
  keyTakeaways: z.array(z.string().trim().max(400)).max(40),
  documentId: z.string().max(128).regex(SAFE_ID_REGEX).nullable().optional(),
});

export const passwordResetRequestSchema = z.object({
  email: z.string().trim().email('Format email tidak valid.').max(200),
});
