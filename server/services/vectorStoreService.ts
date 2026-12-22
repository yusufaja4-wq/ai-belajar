import crypto from 'crypto';
import fs from 'fs';
import { GoogleGenAI } from '@google/genai';
import { ENV } from '../config/env.ts';
import {
  loadJob,
  readAllPages,
  readChapters,
  readChunks,
  resolveSafeFileInDocDir,
} from './documentStorageService.ts';
import { buildChunksFromPages } from './textStructureService.ts';
import type { DocumentChunkRecord } from './documentTypes.ts';
import type { DocumentVectorIndex, VectorChunkEntry } from './chatTypes.ts';

const EMBEDDING_MODEL = 'gemini-embedding-2';
const EMBED_MAX_INPUT_CHARS = 3000;
const INDEX_FILE_NAME = 'embeddings.json';
const EMBED_QUOTA_COOLDOWN_MS = 10 * 60 * 1000;

let cachedAiClient: GoogleGenAI | null = null;
let embedCooldownUntil = 0;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'Layanan embedding belum terkonfigurasi di server. Pastikan GEMINI_API_KEY aktif.'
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

export function isEmbeddingAvailable(): boolean {
  return (
    (ENV.GEMINI_CONFIGURED ||
      Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY')) &&
    Date.now() >= embedCooldownUntil
  );
}

function writeJsonAtomic(filePath: string, data: unknown): void {
  const tmpPath = `${filePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

function normalizeAndCompactVector(raw: number[]): number[] {
  let normSq = 0;
  for (let i = 0; i < raw.length; i++) {
    normSq += raw[i] * raw[i];
  }
  const norm = Math.sqrt(normSq) || 1;
  // Quantize to 4 decimals after unit normalization to keep JSON vector storage compact and fast
  const out = new Array<number>(raw.length);
  for (let i = 0; i < raw.length; i++) {
    out[i] = Math.round((raw[i] / norm) * 10000) / 10000;
  }
  return out;
}

export function cosineSimilarityUnit(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
  }
  return dot;
}

export async function embedSingleText(text: string): Promise<number[] | null> {
  if (!isEmbeddingAvailable()) return null;
  const trimmed = text.trim().slice(0, EMBED_MAX_INPUT_CHARS);
  if (!trimmed) return null;

  try {
    const ai = getAiClient();
    const res = await ai.models.embedContent({
      model: EMBEDDING_MODEL,
      contents: trimmed,
    });
    const values = res.embeddings?.[0]?.values;
    if (!Array.isArray(values) || values.length === 0) {
      return null;
    }
    return normalizeAndCompactVector(values);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/\b(429|RESOURCE_EXHAUSTED)\b|requests per day|quota.*day|daily/i.test(msg)) {
      embedCooldownUntil = Date.now() + EMBED_QUOTA_COOLDOWN_MS;
    }
    return null;
  }
}

export function loadVectorIndex(uid: string, docId: string): DocumentVectorIndex | null {
  const filePath = resolveSafeFileInDocDir(uid, docId, INDEX_FILE_NAME);
  if (!fs.existsSync(filePath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as DocumentVectorIndex;
    if (parsed.uid !== uid || parsed.docId !== docId || !Array.isArray(parsed.entries)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveVectorIndex(index: DocumentVectorIndex): void {
  const filePath = resolveSafeFileInDocDir(index.uid, index.docId, INDEX_FILE_NAME);
  writeJsonAtomic(filePath, index);
}

export function loadOrBuildDocumentChunks(uid: string, docId: string): {
  title: string;
  chunks: DocumentChunkRecord[];
  hasArabic: boolean;
} | null {
  const job = loadJob(uid, docId);
  if (!job || job.processingStatus !== 'completed') return null;
  let chunks = readChunks(uid, docId);
  if (chunks.length === 0) {
    const pages = readAllPages(uid, docId);
    if (pages.length === 0) return null;
    const chapters = readChapters(uid, docId);
    chunks = buildChunksFromPages(docId, job.title, pages, chapters);
  }
  return {
    title: job.title,
    chunks,
    hasArabic: Boolean(job.hasArabic || chunks.some((c) => c.hasArabic)),
  };
}

/**
 * Incrementally indexes chunks for a single document using gemini-embedding-2.
 * Never re-embeds already-indexed chunks so repeated indexing is fast and quota-friendly.
 */
export async function indexDocumentVectors(
  uid: string,
  docId: string,
  options: { maxNewChunks?: number; targetChunkIds?: string[] } = {}
): Promise<DocumentVectorIndex> {
  const loaded = loadOrBuildDocumentChunks(uid, docId);
  if (!loaded) {
    throw new Error('Dokumen tidak ditemukan atau belum selesai diproses oleh Tahap 3.');
  }

  const existing = loadVectorIndex(uid, docId);
  const entryMap = new Map<string, VectorChunkEntry>();
  if (existing && existing.model === EMBEDDING_MODEL) {
    for (const e of existing.entries) {
      entryMap.set(e.chunkId, e);
    }
  }

  const targetSet = options.targetChunkIds ? new Set(options.targetChunkIds) : null;
  const missing = loaded.chunks.filter(
    (c) => !entryMap.has(c.id) && (!targetSet || targetSet.has(c.id))
  );

  const maxNew = Math.max(1, options.maxNewChunks ?? 40);
  const toEmbed = missing.slice(0, maxNew);
  let dims = existing?.dimensions ?? 0;

  if (toEmbed.length > 0 && isEmbeddingAvailable()) {
    const CONCURRENCY = 4;
    for (let i = 0; i < toEmbed.length; i += CONCURRENCY) {
      if (!isEmbeddingAvailable()) break;
      const batch = toEmbed.slice(i, i + CONCURRENCY);
      const results = await Promise.all(
        batch.map(async (chunk) => {
          const textForEmbed = chunk.chapterTitle
            ? `[${chunk.documentTitle} | Bab: ${chunk.chapterTitle} | Hal. ${chunk.pageStart}-${chunk.pageEnd}]\n${chunk.contentText}`
            : `[${chunk.documentTitle} | Hal. ${chunk.pageStart}-${chunk.pageEnd}]\n${chunk.contentText}`;
          const vec = await embedSingleText(textForEmbed);
          return { chunk, vec };
        })
      );

      for (const { chunk, vec } of results) {
        if (!vec) continue;
        dims = vec.length;
        entryMap.set(chunk.id, {
          chunkId: chunk.id,
          chunkIndex: chunk.chunkIndex,
          pageStart: chunk.pageStart,
          pageEnd: chunk.pageEnd,
          chapterTitle: chunk.chapterTitle,
          hasArabic: chunk.hasArabic,
          vector: vec,
        });
      }
    }
  }

  const index: DocumentVectorIndex = {
    docId,
    uid,
    model: EMBEDDING_MODEL,
    dimensions: dims,
    totalChunks: loaded.chunks.length,
    indexedChunks: entryMap.size,
    entries: Array.from(entryMap.values()).sort((a, b) => a.chunkIndex - b.chunkIndex),
    updatedAt: new Date().toISOString(),
  };

  saveVectorIndex(index);
  return index;
}

export function getVectorStatusForUser(uid: string, docIds: string[]) {
  return docIds.map((docId) => {
    const job = loadJob(uid, docId);
    const totalChunks = job?.totalChunks ?? 0;
    const idx = loadVectorIndex(uid, docId);
    return {
      docId,
      title: job?.title ?? docId,
      totalChunks: Math.max(totalChunks, idx?.totalChunks ?? 0),
      indexedChunks: idx?.indexedChunks ?? 0,
      model: idx?.model ?? EMBEDDING_MODEL,
      ready: Boolean(idx && idx.indexedChunks > 0),
      updatedAt: idx?.updatedAt ?? null,
    };
  });
}
