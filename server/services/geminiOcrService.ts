import { GoogleGenAI } from '@google/genai';
import { ENV } from '../config/env.ts';
import { getOrderedModels, markModelRateLimited } from './aiModelState.ts';
import type { PageHeading } from './documentTypes.ts';
import {
  countUnreadableMarkers,
  detectLanguages,
  hasArabicText,
  normalizeLineWhitespace,
} from './textStructureService.ts';

let cachedAiClient: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'Layanan OCR AI belum terkonfigurasi di server. Pastikan GEMINI_API_KEY tersedia pada pengaturan Secrets server.'
    );
  }
  if (!cachedAiClient) {
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedAiClient;
}

export function isGeminiOcrAvailable(): boolean {
  return ENV.GEMINI_CONFIGURED || Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY');
}

export interface OcrExtractionResult {
  text: string;
  headings: PageHeading[];
  detectedLanguages: string[];
  unreadableCount: number;
  hasArabic: boolean;
}

const OCR_SYSTEM_INSTRUCTION = `Anda adalah mesin OCR akademik presisi tinggi untuk dokumen dan kitab berbahasa Arab, Indonesia, dan Inggris.

ATURAN WAJIB (TIDAK BOLEH DILANGGAR):
1. Transkripsikan teks PERSIS seperti yang tampak pada gambar, sesuai urutan baca asli (kanan ke kiri / RTL untuk Arab, kiri ke kanan / LTR untuk Indonesia/Inggris).
2. Untuk teks Arab, PERTAHANKAN SELURUH harakat/tasykil yang benar-benar tertulis di gambar (fathah, kasrah, dammah, sukun, syaddah, tanwin, maddah, dll.).
3. DILARANG mengarang, menebak, memperbaiki tata bahasa, meringkas, menerjemahkan, atau menambahkan kata/harakat yang tidak tertulis di gambar.
4. Untuk kata, huruf, atau bagian yang buram, terpotong, rusak, atau tidak terbaca dengan yakin, tulis persis: [tidak terbaca]
5. Pertahankan pemisahan paragraf, nomor baris/ayat/hadits bila tampak, dan identifikasi judul bab/subbab pada kolom headings.
6. Jika gambar benar-benar kosong tanpa teks, kembalikan string teks kosong "" dan headings [].
7. Pertahankan pemisahan baris menggunakan \\n sesuai tata letak halaman dan DILARANG mengulang teks/paragraf yang sama jika hanya tertulis satu kali di gambar.
8. Kembalikan hanya JSON sesuai skema.`;

function collapseExactRepeatedBlock(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length < 100) return trimmed;
  // Detect exact k-way repetition of the entire page text (e.g., model loop repeating 2-8x)
  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length >= 20) {
    for (let k = 2; k <= 8; k++) {
      if (parts.length % k !== 0) continue;
      const chunkLen = parts.length / k;
      const first = parts.slice(0, chunkLen).join(' ');
      if (first.length < 50) continue;
      let allMatch = true;
      for (let i = 1; i < k; i++) {
        const seg = parts.slice(i * chunkLen, (i + 1) * chunkLen).join(' ');
        if (seg !== first) {
          allMatch = false;
          break;
        }
      }
      if (allMatch) {
        return first;
      }
    }
  }
  return trimmed;
}

const OCR_MODELS = ['gemini-helium', 'gemini-3.5-flash-lite'] as const;
type OcrModel = (typeof OCR_MODELS)[number];

function isOcrRateLimitError(msg: string): boolean {
  return /\b(429|RESOURCE_EXHAUSTED)\b|requests per day|quota.*day|daily/i.test(msg);
}

async function callWithRetry<T>(fn: () => Promise<T>, attempts = 2): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (isOcrRateLimitError(msg)) {
        throw err;
      }
      const isRetryable = /\b(500|502|503|504|UNAVAILABLE|deadline|timeout)\b/i.test(msg);
      if (!isRetryable || i === attempts - 1) throw err;
      const waitMs = 1200 * Math.pow(2, i);
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
  throw lastErr;
}

function getOrderedOcrModels(): OcrModel[] {
  return getOrderedModels(OCR_MODELS);
}

export async function runImageOcrWithGemini(
  imageBuffer: Buffer,
  mimeType: 'image/png' | 'image/jpeg',
  pageHint = 1
): Promise<OcrExtractionResult> {
  const ai = getAiClient();
  const base64Data = imageBuffer.toString('base64');

  const candidates = getOrderedOcrModels();
  let interaction: Awaited<ReturnType<typeof ai.interactions.create>> | null = null;
  let lastErr: unknown;

  for (let idx = 0; idx < candidates.length; idx++) {
    const model = candidates[idx];
    try {
      interaction = await callWithRetry(() =>
        ai.interactions.create({
          model,
          system_instruction: OCR_SYSTEM_INSTRUCTION,
          input: [
            {
              type: 'image',
              mime_type: mimeType,
              data: base64Data,
            },
            {
              type: 'text',
              text: `Ekstrak seluruh teks yang tampak pada halaman ${pageHint} ini secara verbatim. Pertahankan harakat Arab yang tertulis dan tandai bagian yang tidak terbaca dengan [tidak terbaca].`,
            },
          ],
          generation_config: {
            thinking_level: 'low',
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                text: {
                  type: 'string',
                  description: 'Transkripsi lengkap verbatim dari gambar sesuai urutan baca asli.',
                },
                headings: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      title: { type: 'string' },
                      level: { type: 'integer' },
                    },
                    required: ['title', 'level'],
                  },
                  description: 'Judul bab/subbab yang terlihat pada halaman ini.',
                },
                detectedLanguages: {
                  type: 'array',
                  items: { type: 'string' },
                  description: 'Kode bahasa yang terdeteksi (misal ar, id, en).',
                },
                unreadableCount: {
                  type: 'integer',
                  description: 'Jumlah penanda [tidak terbaca] dalam transkripsi.',
                },
              },
              required: ['text', 'headings', 'detectedLanguages', 'unreadableCount'],
            },
          },
          store: false,
        })
      );
      break;
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (isOcrRateLimitError(msg)) {
        markModelRateLimited(model, err);
        if (idx < candidates.length - 1) {
          continue;
        }
        throw new Error(
          'Kuota harian OCR AI sementara telah tercapai pada semua model gratis. Silakan coba lagi setelah kuota reset atau tingkatkan tier API.'
        );
      }
      throw err;
    }
  }

  if (!interaction) {
    throw lastErr instanceof Error ? lastErr : new Error('Gagal menjalankan OCR AI.');
  }

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error('Respons OCR kosong dari layanan AI.');
  }

  let parsed: {
    text?: string;
    headings?: Array<{ title?: string; level?: number }>;
    detectedLanguages?: string[];
    unreadableCount?: number;
  };
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Respons OCR tidak dalam format JSON yang valid.');
  }

  const rawNormalized = normalizeLineWhitespace(String(parsed.text ?? ''));
  const normalized = collapseExactRepeatedBlock(rawNormalized);
  const headings: PageHeading[] = Array.isArray(parsed.headings)
    ? parsed.headings
        .map((h) => ({
          title: String(h?.title ?? '').trim().slice(0, 180),
          level: (Math.min(4, Math.max(1, Number(h?.level ?? 1))) as 1 | 2 | 3 | 4),
        }))
        .filter((h) => h.title.length >= 2)
        .slice(0, 30)
    : [];

  const detected =
    Array.isArray(parsed.detectedLanguages) && parsed.detectedLanguages.length > 0
      ? parsed.detectedLanguages.map((l) => String(l).toLowerCase().slice(0, 10))
      : detectLanguages(normalized);

  const markerCount = countUnreadableMarkers(normalized);
  const unreadableCount = Math.max(markerCount, Number(parsed.unreadableCount ?? 0) || 0);

  return {
    text: normalized,
    headings,
    detectedLanguages: Array.from(new Set(detected)),
    unreadableCount,
    hasArabic: hasArabicText(normalized),
  };
}
