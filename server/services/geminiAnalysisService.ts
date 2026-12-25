import crypto from 'crypto';
import { GoogleGenAI } from '@google/genai';
import { ENV } from '../config/env.ts';
import { getOrderedModels, markModelRateLimited } from './aiModelState.ts';
import {
  loadJob,
  readAllPages,
  readChapters,
  readChunks,
} from './documentStorageService.ts';
import type {
  ChapterItem,
  DocumentChunkRecord,
  DocumentJobRecord,
  ExtractedPageRecord,
} from './documentTypes.ts';
import { buildChunksFromPages, hasArabicText } from './textStructureService.ts';
import {
  clearBatchDigests,
  loadBatchDigests,
  saveAnalysisRecord,
  saveBatchDigests,
  saveInteraction,
} from './analysisStorageService.ts';
import type {
  AnalysisBatchDigest,
  AnalysisInteractionRecord,
  ArabicIslamicAnalysis,
  AuthorArgumentItem,
  BookSummarySection,
  ChapterSummaryItem,
  CitedConceptItem,
  CitedPointItem,
  CitedTermItem,
  DeepExplanationLevels,
  ExplanationDepth,
  FigureOrEventItem,
  FullAnalysisRecord,
  InteractiveActionType,
  KeyPointExtractorSection,
  QuoteOrEvidenceItem,
  ScholarOpinionItem,
  StudyReportSection,
} from './analysisTypes.ts';

const ANALYSIS_MODELS = ['gemini-3.5-flash-lite', 'gemini-helium'] as const;
type AnalysisModel = (typeof ANALYSIS_MODELS)[number];
let lastUsedModel: AnalysisModel = ANALYSIS_MODELS[0];

const MAX_BATCH_CHARS = 18000;
const MAX_CHUNKS_PER_BATCH = 14;
const MAX_TOTAL_BATCHES = 24;

let cachedClient: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'Layanan AI belum terkonfigurasi di server. Pastikan GEMINI_API_KEY tersedia pada pengaturan Secrets.'
    );
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedClient;
}

export function isGeminiAnalysisAvailable(): boolean {
  return (
    ENV.GEMINI_CONFIGURED ||
    Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY')
  );
}

function isDailyQuotaError(msg: string): boolean {
  return /requests per day|quota.*day|daily/i.test(msg);
}

function isRateLimitError(msg: string): boolean {
  return /\b(429|RESOURCE_EXHAUSTED)\b/i.test(msg) || isDailyQuotaError(msg);
}

async function callWithRetry<T>(fn: () => Promise<T>, attempts = 2): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (isDailyQuotaError(msg) || isRateLimitError(msg)) {
        throw err;
      }
      const retryable = /\b(500|502|503|504|UNAVAILABLE|deadline|timeout)\b/i.test(msg);
      if (!retryable || i === attempts - 1) throw err;
      await new Promise((r) => setTimeout(r, 1200 * Math.pow(2, i)));
    }
  }
  throw lastErr;
}

function getOrderedCandidateModels(): AnalysisModel[] {
  return getOrderedModels(ANALYSIS_MODELS);
}

async function callGeminiJson<T>(opts: {
  systemInstruction: string;
  userPrompt: string;
  schema: Record<string, unknown>;
  thinkingLevel?: 'low' | 'medium';
}): Promise<T> {
  const ai = getAiClient();
  const candidates = getOrderedCandidateModels();
  let lastErr: unknown;

  for (let idx = 0; idx < candidates.length; idx++) {
    const model = candidates[idx];
    try {
      const interaction = await callWithRetry(() =>
        ai.interactions.create({
          model,
          system_instruction: opts.systemInstruction,
          input: [{ type: 'text', text: opts.userPrompt }],
          generation_config: {
            thinking_level: opts.thinkingLevel ?? 'low',
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: opts.schema,
          },
          store: false,
        })
      );

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        throw new Error('Respons analisis kosong dari layanan AI.');
      }

      const cleanedText = rawText
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();

      try {
        const parsed = JSON.parse(cleanedText) as T;
        lastUsedModel = model;
        return parsed;
      } catch {
        if (idx < candidates.length - 1) {
          continue;
        }
        throw new Error('Format JSON hasil analisis AI tidak valid.');
      }
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (isRateLimitError(msg)) {
        markModelRateLimited(model, err);
        if (idx < candidates.length - 1) {
          continue;
        }
        throw new Error(
          'Kuota harian API AI sementara telah tercapai pada semua model gratis. Silakan coba lagi setelah kuota reset atau tingkatkan tier API.'
        );
      }
      throw err;
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error('Gagal memanggil layanan AI.');
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function clampStr(val: unknown, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

export interface InlineDocumentArtifacts {
  job: DocumentJobRecord;
  pages: ExtractedPageRecord[];
  chapters: ChapterItem[];
  chunks: DocumentChunkRecord[];
}

function loadDocumentArtifacts(
  uid: string,
  docId: string,
  inlineArtifacts?: InlineDocumentArtifacts
): InlineDocumentArtifacts {
  if (inlineArtifacts) {
    if (inlineArtifacts.pages.length === 0) {
      throw new Error('Tidak ada teks hasil ekstraksi pada dokumen ini untuk dianalisis.');
    }
    const chunks =
      inlineArtifacts.chunks.length > 0
        ? inlineArtifacts.chunks
        : buildChunksFromPages(
            docId,
            inlineArtifacts.job.title,
            inlineArtifacts.pages,
            inlineArtifacts.chapters
          );
    return {
      job: inlineArtifacts.job,
      pages: inlineArtifacts.pages,
      chapters: inlineArtifacts.chapters,
      chunks,
    };
  }
  const job = loadJob(uid, docId);
  if (!job) {
    throw new Error('Dokumen tidak ditemukan pada penyimpanan server akun Anda.');
  }
  if (job.processingStatus !== 'completed') {
    throw new Error(
      'Dokumen belum selesai diproses oleh mesin pembaca Tahap 3. Selesaikan ekstraksi/OCR terlebih dahulu.'
    );
  }
  const pages = readAllPages(uid, docId);
  if (pages.length === 0) {
    throw new Error('Tidak ada teks hasil ekstraksi pada dokumen ini untuk dianalisis.');
  }
  const chapters = readChapters(uid, docId);
  let chunks = readChunks(uid, docId);
  if (chunks.length === 0) {
    chunks = buildChunksFromPages(docId, job.title, pages, chapters);
  }
  return { job, pages, chapters, chunks };
}

function groupChunksIntoBatches(
  chunks: DocumentChunkRecord[],
  opts?: { maxBatchChars?: number; maxChunksPerBatch?: number; maxTotalBatches?: number }
): DocumentChunkRecord[][] {
  const maxBatchChars = opts?.maxBatchChars ?? MAX_BATCH_CHARS;
  const maxChunksPerBatch = opts?.maxChunksPerBatch ?? MAX_CHUNKS_PER_BATCH;
  const maxTotalBatches = opts?.maxTotalBatches ?? MAX_TOTAL_BATCHES;
  const batches: DocumentChunkRecord[][] = [];
  let current: DocumentChunkRecord[] = [];
  let currentChars = 0;

  for (const ch of chunks) {
    const size = ch.contentText.length;
    if (
      current.length > 0 &&
      (currentChars + size > maxBatchChars || current.length >= maxChunksPerBatch)
    ) {
      batches.push(current);
      current = [];
      currentChars = 0;
    }
    current.push(ch);
    currentChars += size;
  }
  if (current.length > 0) batches.push(current);

  // If a gigantic book exceeds maxTotalBatches, merge evenly so 100% of pages remain covered
  if (batches.length > maxTotalBatches) {
    const groupSize = Math.ceil(chunks.length / maxTotalBatches);
    const merged: DocumentChunkRecord[][] = [];
    for (let i = 0; i < chunks.length; i += groupSize) {
      merged.push(chunks.slice(i, i + groupSize));
    }
    return merged;
  }

  return batches;
}

function formatChunksForPrompt(chunks: DocumentChunkRecord[]): string {
  return chunks
    .map((c) => {
      const chap = c.chapterTitle ? ` | Bab: ${c.chapterTitle}` : '';
      return `=== [Dokumen: ${c.documentTitle} | Hal. ${c.pageStart}-${c.pageEnd}${chap}] ===\n${c.contentText}`;
    })
    .join('\n\n');
}

function retrieveRelevantChunks(
  chunks: DocumentChunkRecord[],
  queryText: string,
  maxItems = 8,
  maxChars = 16000
): DocumentChunkRecord[] {
  const rawTokens = queryText
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length >= 2);
  const tokens = Array.from(new Set(rawTokens));

  if (tokens.length === 0) {
    // Evenly sample across the full document (start, middle, end)
    if (chunks.length <= maxItems) return chunks;
    const step = (chunks.length - 1) / (maxItems - 1);
    return Array.from({ length: maxItems }, (_, i) => chunks[Math.round(i * step)]);
  }

  const scored = chunks.map((ch) => {
    const hay = `${ch.chapterTitle ?? ''} ${ch.contentText}`.toLowerCase();
    let score = 0;
    for (const tok of tokens) {
      let idx = hay.indexOf(tok);
      let hits = 0;
      while (idx !== -1 && hits < 8) {
        score += ch.chapterTitle?.toLowerCase().includes(tok) ? 4 : 1;
        hits++;
        idx = hay.indexOf(tok, idx + tok.length);
      }
    }
    return { chunk: ch, score };
  });

  const matched = scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score);
  const chosen: DocumentChunkRecord[] = [];
  let totalChars = 0;
  for (const s of matched) {
    if (chosen.length >= maxItems || totalChars + s.chunk.contentText.length > maxChars) break;
    chosen.push(s.chunk);
    totalChars += s.chunk.contentText.length;
  }

  if (chosen.length === 0) {
    // Fallback: return evenly sampled slices so the AI can honestly verify whether info exists
    if (chunks.length <= maxItems) return chunks;
    const step = (chunks.length - 1) / (maxItems - 1);
    return Array.from({ length: maxItems }, (_, i) => chunks[Math.round(i * step)]);
  }

  return chosen.sort((a, b) => a.chunkIndex - b.chunkIndex);
}

const ISLAMIC_HINT_RE =
  /\b(allah|rasul|nabi|hadits|hadis|quran|qur'an|al-quran|ayat|surah|fiqih|fiqh|ushul|ulama|imam|madzhab|syariah|syarak|tafsir|nahwu|sharaf|irab|i'rab|sunnah|ijma|qiyas|kitab)\b/i;

function detectIslamicContext(job: DocumentJobRecord, pages: ExtractedPageRecord[]): boolean {
  if (job.hasArabic) return true;
  if (['Kitab Klasik', 'Tafsir & Hadits', 'Fiqih & Ushul', 'Bahasa Arab'].includes(job.category)) {
    return true;
  }
  const sample = pages
    .slice(0, 6)
    .map((p) => p.contentText)
    .join(' ');
  return ISLAMIC_HINT_RE.test(sample) || hasArabicText(sample);
}

const STRICT_GROUNDING_RULE = `ATURAN AKURASI WAJIB:
1. Analisis HANYA berdasarkan teks sumber yang diberikan. DILARANG mengarang isi buku, angka, halaman, kutipan, ayat, hadis, atau pendapat ulama.
2. Setiap poin, definisi, istilah, kutipan, tokoh, argumen, dan kesimpulan WAJIB mencantumkan nomor halaman (pageStart dan pageEnd) yang tepat sesuai header [Hal. X-Y].
3. Untuk teks berbahasa Arab, pertahankan teks Arab asli (termasuk harakat bila tertulis) berdampingan dengan penjelasan Bahasa Indonesia.
4. Jika menyebutkan konteks eksternal di luar dokumen, tandai dengan jelas sebagai informasi eksternal (isExternal: true / "[Informasi Eksternal]").
5. Jika suatu elemen (misalnya ayat/hadis/tokoh) tidak terdapat pada bagian teks ini, kembalikan array kosong [].
6. Gunakan Bahasa Indonesia akademik yang jernih, sistematis, dan rapi. Kembalikan hanya JSON sesuai skema.`;

const BATCH_DIGEST_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    themes: { type: 'array', items: { type: 'string' } },
    chapterNotes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          pageStart: { type: 'integer' },
          pageEnd: { type: 'integer' },
          mainDiscussion: { type: 'string' },
          keyPoints: { type: 'array', items: { type: 'string' } },
          terms: { type: 'array', items: { type: 'string' } },
          authorArgument: { type: 'string' },
          conclusion: { type: 'string' },
        },
        required: ['title', 'pageStart', 'pageEnd', 'mainDiscussion', 'keyPoints', 'terms', 'authorArgument', 'conclusion'],
      },
    },
    keyPoints: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          point: { type: 'string' },
          pageStart: { type: 'integer' },
          pageEnd: { type: 'integer' },
          chapterTitle: { type: 'string' },
        },
        required: ['point', 'pageStart', 'pageEnd'],
      },
    },
    definitions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          term: { type: 'string' },
          definition: { type: 'string' },
          arabicTerm: { type: 'string' },
          pageStart: { type: 'integer' },
          pageEnd: { type: 'integer' },
        },
        required: ['term', 'definition', 'pageStart', 'pageEnd'],
      },
    },
    academicTerms: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          term: { type: 'string' },
          definition: { type: 'string' },
          arabicTerm: { type: 'string' },
          pageStart: { type: 'integer' },
          pageEnd: { type: 'integer' },
        },
        required: ['term', 'definition', 'pageStart', 'pageEnd'],
      },
    },
    concepts: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          concept: { type: 'string' },
          description: { type: 'string' },
          pageStart: { type: 'integer' },
          pageEnd: { type: 'integer' },
        },
        required: ['concept', 'description', 'pageStart', 'pageEnd'],
      },
    },
    quotesAndEvidence: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['ayat', 'hadits', 'kutipan', 'dalil'] },
          originalText: { type: 'string' },
          isArabic: { type: 'boolean' },
          explanation: { type: 'string' },
          pageStart: { type: 'integer' },
          pageEnd: { type: 'integer' },
          sourceNote: { type: 'string' },
        },
        required: ['type', 'originalText', 'isArabic', 'explanation', 'pageStart', 'pageEnd', 'sourceNote'],
      },
    },
    figuresAndEvents: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          roleOrContext: { type: 'string' },
          pageStart: { type: 'integer' },
          pageEnd: { type: 'integer' },
        },
        required: ['name', 'roleOrContext', 'pageStart', 'pageEnd'],
      },
    },
    authorArguments: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          claim: { type: 'string' },
          reasoning: { type: 'string' },
          pageStart: { type: 'integer' },
          pageEnd: { type: 'integer' },
        },
        required: ['claim', 'reasoning', 'pageStart', 'pageEnd'],
      },
    },
    arabicTerms: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          arabic: { type: 'string' },
          transliteration: { type: 'string' },
          meaning: { type: 'string' },
          explanation: { type: 'string' },
          pageStart: { type: 'integer' },
          pageEnd: { type: 'integer' },
        },
        required: ['arabic', 'transliteration', 'meaning', 'explanation', 'pageStart', 'pageEnd'],
      },
    },
    scholarOpinions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          scholar: { type: 'string' },
          opinion: { type: 'string' },
          pageStart: { type: 'integer' },
          pageEnd: { type: 'integer' },
        },
        required: ['scholar', 'opinion', 'pageStart', 'pageEnd'],
      },
    },
    bilingualPassages: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          arabicOriginal: { type: 'string' },
          indonesianExplanation: { type: 'string' },
          pageStart: { type: 'integer' },
          pageEnd: { type: 'integer' },
        },
        required: ['arabicOriginal', 'indonesianExplanation', 'pageStart', 'pageEnd'],
      },
    },
    conclusions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          point: { type: 'string' },
          pageStart: { type: 'integer' },
          pageEnd: { type: 'integer' },
        },
        required: ['point', 'pageStart', 'pageEnd'],
      },
    },
  },
  required: [
    'summary',
    'themes',
    'chapterNotes',
    'keyPoints',
    'definitions',
    'academicTerms',
    'concepts',
    'quotesAndEvidence',
    'figuresAndEvents',
    'authorArguments',
    'arabicTerms',
    'scholarOpinions',
    'bilingualPassages',
    'conclusions',
  ],
};

const SYNTHESIS_SCHEMA = {
  type: 'object',
  properties: {
    bookSummary: {
      type: 'object',
      properties: {
        overview: { type: 'string' },
        purpose: { type: 'string' },
        mainThemes: { type: 'array', items: { type: 'string' } },
        coreTopics: { type: 'array', items: { type: 'string' } },
        chapterRelations: { type: 'string' },
        thoughtStructure: { type: 'string' },
        conclusion: { type: 'string' },
        sourcePagesSummary: { type: 'string' },
      },
      required: [
        'overview',
        'purpose',
        'mainThemes',
        'coreTopics',
        'chapterRelations',
        'thoughtStructure',
        'conclusion',
        'sourcePagesSummary',
      ],
    },
    chapterSummaries: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          level: { type: 'integer' },
          pageStart: { type: 'integer' },
          pageEnd: { type: 'integer' },
          mainDiscussion: { type: 'string' },
          conceptExplanation: { type: 'string' },
          keyPoints: { type: 'array', items: { type: 'string' } },
          conclusion: { type: 'string' },
          subSections: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                pageStart: { type: 'integer' },
                pageEnd: { type: 'integer' },
                summary: { type: 'string' },
                mainIdea: { type: 'string' },
                importantTerms: { type: 'array', items: { type: 'string' } },
                authorArgument: { type: 'string' },
                conclusion: { type: 'string' },
              },
              required: ['title', 'pageStart', 'pageEnd', 'summary', 'mainIdea', 'importantTerms', 'authorArgument', 'conclusion'],
            },
          },
        },
        required: ['title', 'level', 'pageStart', 'pageEnd', 'mainDiscussion', 'conceptExplanation', 'keyPoints', 'conclusion', 'subSections'],
      },
    },
    topKeyPoints: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          point: { type: 'string' },
          pageStart: { type: 'integer' },
          pageEnd: { type: 'integer' },
          chapterTitle: { type: 'string' },
        },
        required: ['point', 'pageStart', 'pageEnd'],
      },
    },
    deepExplanation: {
      type: 'object',
      properties: {
        easy: { type: 'string' },
        medium: { type: 'string' },
        deep: { type: 'string' },
        analogies: { type: 'array', items: { type: 'string' } },
        pageRefs: { type: 'array', items: { type: 'integer' } },
      },
      required: ['easy', 'medium', 'deep', 'analogies', 'pageRefs'],
    },
    arabicDiscussionStructure: { type: 'string' },
    arabicInterTopicRelations: { type: 'string' },
    studyReport: {
      type: 'object',
      properties: {
        overview: { type: 'string' },
        discussionStructure: { type: 'string' },
        chapterOverview: { type: 'string' },
        keyConcepts: { type: 'array', items: { type: 'string' } },
        academicTerms: { type: 'array', items: { type: 'string' } },
        conclusion: { type: 'string' },
        furtherStudy: { type: 'array', items: { type: 'string' } },
      },
      required: ['overview', 'discussionStructure', 'chapterOverview', 'keyConcepts', 'academicTerms', 'conclusion', 'furtherStudy'],
    },
    externalKnowledgeNote: { type: 'string' },
  },
  required: [
    'bookSummary',
    'chapterSummaries',
    'topKeyPoints',
    'deepExplanation',
    'arabicDiscussionStructure',
    'arabicInterTopicRelations',
    'studyReport',
    'externalKnowledgeNote',
  ],
};

function dedupeByText<T>(items: T[], keyFn: (x: T) => string, limit: number): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    const k = keyFn(item).toLowerCase().trim();
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(item);
    if (out.length >= limit) break;
  }
  return out;
}

export async function runFullDocumentAnalysis(
  record: FullAnalysisRecord,
  options: {
    forceRestart?: boolean;
    inlineArtifacts?: InlineDocumentArtifacts;
    skipPersistence?: boolean;
  } = {}
): Promise<FullAnalysisRecord> {
  if (!isGeminiAnalysisAvailable()) {
    throw new Error(
      'Layanan AI belum terkonfigurasi di server. Pastikan GEMINI_API_KEY aktif pada pengaturan Secrets.'
    );
  }

  const skipPersist = Boolean(options.skipPersistence);
  const { job, pages, chapters, chunks } = loadDocumentArtifacts(
    record.uid,
    record.docId,
    options.inlineArtifacts
  );
  // On inline serverless execution (Vercel maxDuration), compact into <= 3 batches
  // so multi-page books finish swiftly inside a single HTTP request.
  const batches = skipPersist
    ? groupChunksIntoBatches(chunks, {
        maxBatchChars: 36000,
        maxChunksPerBatch: 24,
        maxTotalBatches: 3,
      })
    : groupChunksIntoBatches(chunks);
  const totalPages = Math.max(job.totalPages, pages.length);
  const isIslamic = detectIslamicContext(job, pages);

  if (!skipPersist && options.forceRestart) {
    clearBatchDigests(record.uid, record.docId);
  }

  const existingDigests =
    skipPersist || options.forceRestart ? [] : loadBatchDigests(record.uid, record.docId);
  const digestByIdx = new Map<number, AnalysisBatchDigest>();
  for (const d of existingDigests) {
    digestByIdx.set(d.batchIndex, d);
  }

  Object.assign(record, {
    documentTitle: job.title,
    status: 'running',
    errorMessage: null,
    totalBatches: batches.length,
    totalPages,
    batchesCompleted: digestByIdx.size,
    currentStep: `Menyiapkan analisis menyeluruh (${batches.length} bagian, ${totalPages} halaman)...`,
    progressPercent: Math.max(5, Math.round((digestByIdx.size / Math.max(1, batches.length)) * 70)),
    updatedAt: new Date().toISOString(),
  });
  if (!skipPersist) saveAnalysisRecord(record);

  // ---- MAP PHASE: Analyze EVERY batch across the entire document ----
  for (let idx = 0; idx < batches.length; idx++) {
    if (digestByIdx.has(idx)) continue;

    const batchChunks = batches[idx];
    const pageStart = batchChunks[0].pageStart;
    const pageEnd = batchChunks[batchChunks.length - 1].pageEnd;

    Object.assign(record, {
      batchesCompleted: digestByIdx.size,
      currentStep: `Menganalisis bagian ${idx + 1}/${batches.length} (hal. ${pageStart}–${pageEnd})...`,
      progressPercent: Math.min(72, 6 + Math.round((idx / Math.max(1, batches.length)) * 66)),
      updatedAt: new Date().toISOString(),
    });
    if (!skipPersist) saveAnalysisRecord(record);

    const rawDigest = await callGeminiJson<{
      summary: string;
      themes: string[];
      chapterNotes: AnalysisBatchDigest['chapterNotes'];
      keyPoints: CitedPointItem[];
      definitions: CitedTermItem[];
      academicTerms: CitedTermItem[];
      concepts: CitedConceptItem[];
      quotesAndEvidence: QuoteOrEvidenceItem[];
      figuresAndEvents: FigureOrEventItem[];
      authorArguments: AuthorArgumentItem[];
      arabicTerms: AnalysisBatchDigest['arabicTerms'];
      scholarOpinions: ScholarOpinionItem[];
      bilingualPassages: AnalysisBatchDigest['bilingualPassages'];
      conclusions: CitedPointItem[];
    }>({
      systemInstruction: `Anda adalah profesor akademik dan peneliti literatur yang menganalisis bagian dokumen "${job.title}".\n\n${STRICT_GROUNDING_RULE}`,
      userPrompt: `Analisis seluruh teks bagian ${idx + 1} dari ${batches.length} (rentang halaman ${pageStart} sampai ${pageEnd}) berikut ini secara teliti.
${isIslamic ? 'Dokumen ini mengandung teks Arab atau konteks kajian Islam: identifikasi istilah Arab penting, ayat/hadis/dalil yang BENAR-BENAR tertulis di teks, pendapat ulama yang disebut, serta susun kutipan Arab asli berdampingan dengan penjelasan Indonesia.' : ''}

Teks sumber:
${formatChunksForPrompt(batchChunks)}`,
      schema: BATCH_DIGEST_SCHEMA,
      thinkingLevel: 'low',
    });

    const clampRange = (ps: unknown, pe: unknown) => {
      const s = clampInt(ps, pageStart, pageEnd, pageStart);
      const e = clampInt(pe, s, pageEnd, s);
      return { pageStart: s, pageEnd: e };
    };

    const digest: AnalysisBatchDigest = {
      batchIndex: idx,
      pageStart,
      pageEnd,
      chunkCount: batchChunks.length,
      summary: clampStr(rawDigest.summary, 2500),
      themes: (rawDigest.themes || []).map((t) => clampStr(t, 120)).filter(Boolean).slice(0, 12),
      chapterNotes: (rawDigest.chapterNotes || []).slice(0, 12).map((cn) => {
        const r = clampRange(cn.pageStart, cn.pageEnd);
        return {
          title: clampStr(cn.title, 200),
          pageStart: r.pageStart,
          pageEnd: r.pageEnd,
          mainDiscussion: clampStr(cn.mainDiscussion, 1200),
          keyPoints: (cn.keyPoints || []).map((k) => clampStr(k, 350)).filter(Boolean).slice(0, 8),
          terms: (cn.terms || []).map((t) => clampStr(t, 100)).filter(Boolean).slice(0, 10),
          authorArgument: clampStr(cn.authorArgument, 700),
          conclusion: clampStr(cn.conclusion, 600),
        };
      }),
      keyPoints: (rawDigest.keyPoints || []).slice(0, 12).map((kp) => ({
        point: clampStr(kp.point, 500),
        ...clampRange(kp.pageStart, kp.pageEnd),
        chapterTitle: kp.chapterTitle ? clampStr(kp.chapterTitle, 160) : undefined,
      })),
      definitions: (rawDigest.definitions || []).slice(0, 12).map((d) => ({
        term: clampStr(d.term, 140),
        definition: clampStr(d.definition, 500),
        arabicTerm: d.arabicTerm ? clampStr(d.arabicTerm, 140) : undefined,
        ...clampRange(d.pageStart, d.pageEnd),
      })),
      academicTerms: (rawDigest.academicTerms || []).slice(0, 15).map((t) => ({
        term: clampStr(t.term, 140),
        definition: clampStr(t.definition, 450),
        arabicTerm: t.arabicTerm ? clampStr(t.arabicTerm, 140) : undefined,
        ...clampRange(t.pageStart, t.pageEnd),
      })),
      concepts: (rawDigest.concepts || []).slice(0, 12).map((c) => ({
        concept: clampStr(c.concept, 160),
        description: clampStr(c.description, 500),
        ...clampRange(c.pageStart, c.pageEnd),
      })),
      quotesAndEvidence: (rawDigest.quotesAndEvidence || []).slice(0, 10).map((q) => ({
        type: q.type,
        originalText: clampStr(q.originalText, 900),
        isArabic: Boolean(q.isArabic || hasArabicText(q.originalText || '')),
        explanation: clampStr(q.explanation, 600),
        ...clampRange(q.pageStart, q.pageEnd),
        sourceNote: clampStr(q.sourceNote, 200),
      })),
      figuresAndEvents: (rawDigest.figuresAndEvents || []).slice(0, 12).map((f) => ({
        name: clampStr(f.name, 140),
        roleOrContext: clampStr(f.roleOrContext, 400),
        ...clampRange(f.pageStart, f.pageEnd),
      })),
      authorArguments: (rawDigest.authorArguments || []).slice(0, 10).map((a) => ({
        claim: clampStr(a.claim, 400),
        reasoning: clampStr(a.reasoning, 600),
        ...clampRange(a.pageStart, a.pageEnd),
      })),
      arabicTerms: (rawDigest.arabicTerms || []).slice(0, 12).map((a) => ({
        arabic: clampStr(a.arabic, 140),
        transliteration: clampStr(a.transliteration, 160),
        meaning: clampStr(a.meaning, 220),
        explanation: clampStr(a.explanation, 500),
        ...clampRange(a.pageStart, a.pageEnd),
      })),
      scholarOpinions: (rawDigest.scholarOpinions || []).slice(0, 10).map((s) => ({
        scholar: clampStr(s.scholar, 160),
        opinion: clampStr(s.opinion, 600),
        ...clampRange(s.pageStart, s.pageEnd),
        isExternalNote: false,
      })),
      bilingualPassages: (rawDigest.bilingualPassages || []).slice(0, 6).map((b) => ({
        arabicOriginal: clampStr(b.arabicOriginal, 1000),
        indonesianExplanation: clampStr(b.indonesianExplanation, 700),
        ...clampRange(b.pageStart, b.pageEnd),
      })),
      conclusions: (rawDigest.conclusions || []).slice(0, 6).map((c) => ({
        point: clampStr(c.point, 500),
        ...clampRange(c.pageStart, c.pageEnd),
      })),
      hasArabicContent: batchChunks.some((c) => c.hasArabic),
    };

    digestByIdx.set(idx, digest);
    if (!skipPersist) {
      saveBatchDigests(
        record.uid,
        record.docId,
        Array.from(digestByIdx.values()).sort((a, b) => a.batchIndex - b.batchIndex)
      );
    }
  }

  const orderedDigests = Array.from(digestByIdx.values()).sort((a, b) => a.batchIndex - b.batchIndex);
  const pagesCoveredSet = new Set<number>();
  for (const ch of chunks) {
    for (let p = ch.pageStart; p <= ch.pageEnd; p++) pagesCoveredSet.add(p);
  }

  // ---- REDUCE PHASE: Synthesize ALL batch digests into final comprehensive report ----
  Object.assign(record, {
    batchesCompleted: batches.length,
    pagesCovered: Math.min(totalPages, pagesCoveredSet.size || totalPages),
    currentStep: 'Menyusun sintesis keseluruhan buku, ringkasan bab, dan Study Report...',
    progressPercent: 80,
    updatedAt: new Date().toISOString(),
  });
  if (!skipPersist) saveAnalysisRecord(record);

  const tocLines = chapters
    .slice(0, 80)
    .map((c) => `${'  '.repeat(Math.max(0, c.level - 1))}- ${c.title} (hal. ${c.pageNumber})`)
    .join('\n');

  const compactDigestsForSynthesis = orderedDigests.map((d) => ({
    bagian: `${d.batchIndex + 1}/${orderedDigests.length}`,
    halaman: `${d.pageStart}-${d.pageEnd}`,
    ringkasan: d.summary,
    tema: d.themes,
    catatanBab: d.chapterNotes.slice(0, 8),
    poinKunci: d.keyPoints.slice(0, 6),
    argumen: d.authorArguments.slice(0, 4),
    kesimpulan: d.conclusions.slice(0, 3),
  }));

  // Ensure synthesis prompt fits comfortably even for massive books
  const digestJson = JSON.stringify(compactDigestsForSynthesis);
  const boundedDigestJson =
    digestJson.length > 75000 ? digestJson.slice(0, 75000) + '\n...(dipadatkan untuk sintesis akhir)' : digestJson;

  const synthesis = await callGeminiJson<{
    bookSummary: BookSummarySection;
    chapterSummaries: Array<{
      title: string;
      level: number;
      pageStart: number;
      pageEnd: number;
      mainDiscussion: string;
      conceptExplanation: string;
      keyPoints: string[];
      conclusion: string;
      subSections: ChapterSummaryItem['subSections'];
    }>;
    topKeyPoints: CitedPointItem[];
    deepExplanation: DeepExplanationLevels;
    arabicDiscussionStructure: string;
    arabicInterTopicRelations: string;
    studyReport: {
      overview: string;
      discussionStructure: string;
      chapterOverview: string;
      keyConcepts: string[];
      academicTerms: string[];
      conclusion: string;
      furtherStudy: string[];
    };
    externalKnowledgeNote: string;
  }>({
    systemInstruction: `Anda adalah profesor pribadi AI STUDY MASTER yang menyintesis SELURUH hasil pembacaan bertahap buku "${job.title}" (${totalPages} halaman).

ATURAN WAJIB:
1. Sintesis WAJIB mencakup keseluruhan rentang halaman 1 sampai ${totalPages} (awal, tengah, DAN akhir buku) berdasarkan seluruh bagian digest.
2. DILARANG mengarang fakta atau halaman di luar digest.
3. Susun ringkasan buku, ringkasan per bab (beserta subbab bila ada), 5-10 poin terpenting lengkap dengan pageStart/pageEnd, penjelasan 3 tingkat (mudah, menengah, mendalam) beserta analogi yang membantu, serta Study Report akademik.
4. Pisahkan secara tegas isi asli dokumen dari catatan eksternal AI (externalKnowledgeNote).
5. Kembalikan hanya JSON sesuai skema.`,
    userPrompt: `Identitas Dokumen:
- Judul: ${job.title}
- Berkas: ${job.fileName} (${job.fileType})
- Total Halaman: ${totalPages}
- Total Bagian Dianalisis: ${orderedDigests.length}/${batches.length}
- Mengandung Teks Arab: ${isIslamic ? 'Ya' : 'Tidak'}

Daftar Isi Terdeteksi:
${tocLines || '(Tidak ada daftar isi eksplisit; gunakan struktur bab dari digest.)'}

Seluruh Hasil Analisis Bertahap (Awal hingga Akhir Buku):
${boundedDigestJson}`,
    schema: SYNTHESIS_SCHEMA,
    thinkingLevel: 'low',
  });

  // Aggregate unique grounded items from ALL batches (ensures full coverage!)
  const allKeyPoints = dedupeByText(
    [
      ...(synthesis.topKeyPoints || []),
      ...orderedDigests.flatMap((d) => d.keyPoints),
    ],
    (x) => x.point,
    12
  ).map((p) => ({
    point: clampStr(p.point, 500),
    pageStart: clampInt(p.pageStart, 1, totalPages, 1),
    pageEnd: clampInt(p.pageEnd, clampInt(p.pageStart, 1, totalPages, 1), totalPages, 1),
    chapterTitle: p.chapterTitle ? clampStr(p.chapterTitle, 160) : undefined,
  }));

  const definitions = dedupeByText(
    orderedDigests.flatMap((d) => d.definitions),
    (x) => x.term,
    24
  );
  const academicTerms = dedupeByText(
    orderedDigests.flatMap((d) => d.academicTerms),
    (x) => x.term,
    30
  );
  const coreConcepts = dedupeByText(
    orderedDigests.flatMap((d) => d.concepts),
    (x) => x.concept,
    24
  );
  const quotesAndEvidence = dedupeByText(
    orderedDigests.flatMap((d) => d.quotesAndEvidence),
    (x) => x.originalText.slice(0, 80),
    24
  );
  const figuresAndEvents = dedupeByText(
    orderedDigests.flatMap((d) => d.figuresAndEvents),
    (x) => x.name,
    24
  );
  const authorArguments = dedupeByText(
    orderedDigests.flatMap((d) => d.authorArguments),
    (x) => x.claim,
    20
  );
  const conclusions = dedupeByText(
    orderedDigests.flatMap((d) => d.conclusions),
    (x) => x.point,
    12
  );

  const keyPointExtractor: KeyPointExtractorSection = {
    keyPoints: allKeyPoints,
    definitions,
    academicTerms,
    coreConcepts,
    quotesAndEvidence,
    figuresAndEvents,
    authorArguments,
    conclusions,
  };

  const chapterSummaries: ChapterSummaryItem[] = (synthesis.chapterSummaries || [])
    .slice(0, 40)
    .map((ch, i) => ({
      chapterId: `ch-sum-${i + 1}`,
      title: clampStr(ch.title, 200),
      level: clampInt(ch.level, 1, 4, 1),
      pageStart: clampInt(ch.pageStart, 1, totalPages, 1),
      pageEnd: clampInt(ch.pageEnd, clampInt(ch.pageStart, 1, totalPages, 1), totalPages, totalPages),
      mainDiscussion: clampStr(ch.mainDiscussion, 2000),
      conceptExplanation: clampStr(ch.conceptExplanation, 1600),
      keyPoints: (ch.keyPoints || []).map((k) => clampStr(k, 400)).filter(Boolean).slice(0, 8),
      conclusion: clampStr(ch.conclusion, 1000),
      subSections: (ch.subSections || []).slice(0, 12).map((sub) => ({
        title: clampStr(sub.title, 180),
        pageStart: clampInt(sub.pageStart, 1, totalPages, 1),
        pageEnd: clampInt(sub.pageEnd, clampInt(sub.pageStart, 1, totalPages, 1), totalPages, 1),
        summary: clampStr(sub.summary, 1200),
        mainIdea: clampStr(sub.mainIdea, 600),
        importantTerms: (sub.importantTerms || []).map((t) => clampStr(t, 100)).filter(Boolean).slice(0, 10),
        authorArgument: clampStr(sub.authorArgument, 700),
        conclusion: clampStr(sub.conclusion, 600),
      })),
    }));

  const arabicTerms = dedupeByText(
    orderedDigests.flatMap((d) => d.arabicTerms),
    (x) => x.arabic,
    25
  );
  const scholarOpinions = dedupeByText(
    orderedDigests.flatMap((d) => d.scholarOpinions),
    (x) => `${x.scholar}:${x.opinion.slice(0, 40)}`,
    20
  );
  const bilingualPassages = dedupeByText(
    orderedDigests.flatMap((d) => d.bilingualPassages),
    (x) => x.arabicOriginal.slice(0, 60),
    12
  );
  const versesAndHadiths = quotesAndEvidence.filter(
    (q) => q.type === 'ayat' || q.type === 'hadits' || q.type === 'dalil'
  );

  const hasArabicAnalysisData =
    isIslamic ||
    arabicTerms.length > 0 ||
    scholarOpinions.length > 0 ||
    bilingualPassages.length > 0 ||
    versesAndHadiths.length > 0;

  const arabicAnalysis: ArabicIslamicAnalysis | null = hasArabicAnalysisData
    ? {
        isArabicOrIslamic: true,
        keyArabicTerms: arabicTerms,
        versesAndHadiths,
        scholarOpinions,
        discussionStructure: clampStr(synthesis.arabicDiscussionStructure, 2000),
        interTopicRelations: clampStr(synthesis.arabicInterTopicRelations, 2000),
        bilingualPassages,
        externalNotesDisclaimer:
          'Seluruh kutipan ayat, hadits, istilah Arab, dan pendapat ulama di atas hanya diambil dari teks dokumen sumber. Informasi tambahan di luar dokumen selalu ditandai secara terpisah sebagai Informasi Eksternal.',
      }
    : null;

  const nowIso = new Date().toISOString();
  const coveragePercent = Math.min(
    100,
    Math.round(((pagesCoveredSet.size || totalPages) / Math.max(1, totalPages)) * 100)
  );

  const studyReport: StudyReportSection = {
    documentIdentity: {
      title: job.title,
      fileName: job.fileName,
      fileType: job.fileType,
      totalPages,
      totalChunks: chunks.length,
      languages: job.detectedLanguages,
      hasArabic: job.hasArabic || orderedDigests.some((d) => d.hasArabicContent),
      ocrUsed: job.ocrPagesCount > 0,
      analyzedAt: nowIso,
      coveragePercent,
      analyzedBatches: orderedDigests.length,
      totalBatches: batches.length,
    },
    overview: clampStr(synthesis.studyReport?.overview, 2500),
    discussionStructure: clampStr(synthesis.studyReport?.discussionStructure, 2000),
    chapterOverview: clampStr(synthesis.studyReport?.chapterOverview, 2500),
    keyConcepts: (synthesis.studyReport?.keyConcepts || []).map((c) => clampStr(c, 200)).slice(0, 20),
    academicTerms: (synthesis.studyReport?.academicTerms || []).map((t) => clampStr(t, 160)).slice(0, 25),
    conclusion: clampStr(synthesis.studyReport?.conclusion, 2000),
    furtherStudy: (synthesis.studyReport?.furtherStudy || []).map((f) => clampStr(f, 300)).slice(0, 12),
  };

  const completed: FullAnalysisRecord = {
    ...record,
    status: 'completed',
    progressPercent: 100,
    currentStep: 'Analisis menyeluruh selesai.',
    errorMessage: null,
    batchesCompleted: batches.length,
    totalBatches: batches.length,
    pagesCovered: Math.min(totalPages, pagesCoveredSet.size || totalPages),
    totalPages,
    bookSummary: synthesis.bookSummary,
    chapterSummaries,
    keyPointExtractor,
    deepExplanation: {
      easy: clampStr(synthesis.deepExplanation?.easy, 3000),
      medium: clampStr(synthesis.deepExplanation?.medium, 3500),
      deep: clampStr(synthesis.deepExplanation?.deep, 4500),
      analogies: (synthesis.deepExplanation?.analogies || []).map((a) => clampStr(a, 500)).slice(0, 6),
      pageRefs: (synthesis.deepExplanation?.pageRefs || [])
        .map((n) => clampInt(n, 1, totalPages, 1))
        .slice(0, 20),
    },
    arabicAnalysis,
    studyReport,
    model: lastUsedModel,
    externalKnowledgeNote:
      clampStr(synthesis.externalKnowledgeNote, 1200) ||
      'Seluruh hasil analisis utama bersumber langsung dari teks dokumen yang diekstrak pada Tahap 3. Pengetahuan eksternal AI tidak dicampur ke dalam klaim sumber dokumen.',
    updatedAt: nowIso,
    completedAt: nowIso,
  };

  if (!skipPersist) saveAnalysisRecord(completed);
  return completed;
}

const INTERACTIVE_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    answer: { type: 'string' },
    arabicOriginal: { type: 'string' },
    sourceCitations: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          pageStart: { type: 'integer' },
          pageEnd: { type: 'integer' },
          chapterTitle: { type: 'string' },
          excerpt: { type: 'string' },
        },
        required: ['pageStart', 'pageEnd'],
      },
    },
    externalNotes: { type: 'array', items: { type: 'string' } },
    notFoundInSource: { type: 'boolean' },
  },
  required: ['title', 'answer', 'sourceCitations', 'externalNotes', 'notFoundInSource'],
};

export async function runPageRangeSummary(
  uid: string,
  docId: string,
  pageStart: number,
  pageEnd: number,
  depth: ExplanationDepth = 'menengah',
  inlineArtifacts?: InlineDocumentArtifacts,
  skipPersistence = false
): Promise<AnalysisInteractionRecord> {
  const { job, pages } = loadDocumentArtifacts(uid, docId, inlineArtifacts);
  const start = Math.max(1, Math.min(pageStart, pages[pages.length - 1].pageNumber));
  const end = Math.max(start, Math.min(pageEnd, pages[pages.length - 1].pageNumber));
  if (end - start > 15) {
    throw new Error('Maksimal 15 halaman per permintaan ringkasan halaman.');
  }

  const slice = pages.filter((p) => p.pageNumber >= start && p.pageNumber <= end);
  if (slice.length === 0) {
    throw new Error(`Halaman ${start}–${end} tidak ditemukan pada dokumen ini.`);
  }

  const textBlock = slice
    .map((p) => `=== [Dokumen: ${job.title} | Hal. ${p.pageNumber}] ===\n${p.contentText}`)
    .join('\n\n')
    .slice(0, 26000);

  const depthLabel =
    depth === 'mudah'
      ? 'sederhana dan mudah dipahami pemula'
      : depth === 'mendalam'
      ? 'akademik mendalam dengan analisis argumen dan hubungan konsep'
      : 'menengah akademik yang jelas beserta poin penting';

  const result = await callGeminiJson<{
    title: string;
    answer: string;
    arabicOriginal?: string;
    sourceCitations: AnalysisInteractionRecord['sourceCitations'];
    externalNotes: string[];
    notFoundInSource: boolean;
  }>({
    systemInstruction: `Anda adalah dosen pribadi yang merangkum halaman spesifik dari dokumen "${job.title}".\n${STRICT_GROUNDING_RULE}`,
    userPrompt: `Buat ringkasan halaman ${start}–${end} dengan gaya ${depthLabel}. Cantumkan gagasan utama, istilah penting, dan kesimpulan halaman. Bila ada teks Arab penting, sertakan kutipan aslinya di kolom arabicOriginal.\n\nTeks halaman:\n${textBlock}`,
    schema: INTERACTIVE_SCHEMA,
    thinkingLevel: 'low',
  });

  const item: AnalysisInteractionRecord = {
    id: `int-${crypto.randomBytes(6).toString('hex')}`,
    docId,
    kind: 'page_summary',
    title: clampStr(result.title || `Ringkasan Hal. ${start}${end > start ? `–${end}` : ''}`, 180),
    promptSummary: `Ringkasan halaman ${start}${end > start ? `–${end}` : ''} (${depth})`,
    answer: clampStr(result.answer, 8000),
    arabicOriginal: result.arabicOriginal ? clampStr(result.arabicOriginal, 2000) : undefined,
    sourceCitations: (result.sourceCitations || []).slice(0, 10),
    externalNotes: (result.externalNotes || []).map((n) => clampStr(n, 400)).slice(0, 6),
    notFoundInSource: Boolean(result.notFoundInSource),
    depth,
    createdAt: new Date().toISOString(),
  };

  if (!skipPersistence) saveInteraction(uid, docId, item);
  return item;
}

export async function runTargetedChapterAnalysis(
  uid: string,
  docId: string,
  params: { chapterTitle: string; pageStart: number; pageEnd: number; depth?: ExplanationDepth },
  inlineArtifacts?: InlineDocumentArtifacts,
  skipPersistence = false
): Promise<AnalysisInteractionRecord> {
  const { job, pages } = loadDocumentArtifacts(uid, docId, inlineArtifacts);
  const start = Math.max(1, params.pageStart);
  const end = Math.max(start, Math.min(params.pageEnd, start + 24));
  const slice = pages.filter((p) => p.pageNumber >= start && p.pageNumber <= end);
  if (slice.length === 0) {
    throw new Error(`Halaman untuk bab "${params.chapterTitle}" tidak ditemukan.`);
  }

  const textBlock = slice
    .map((p) => `=== [Dokumen: ${job.title} | Hal. ${p.pageNumber} | Bab: ${params.chapterTitle}] ===\n${p.contentText}`)
    .join('\n\n')
    .slice(0, 28000);

  const depth = params.depth ?? 'menengah';
  const result = await callGeminiJson<{
    title: string;
    answer: string;
    arabicOriginal?: string;
    sourceCitations: AnalysisInteractionRecord['sourceCitations'];
    externalNotes: string[];
    notFoundInSource: boolean;
  }>({
    systemInstruction: `Anda adalah profesor pribadi yang menganalisis bab "${params.chapterTitle}" dari dokumen "${job.title}".\n${STRICT_GROUNDING_RULE}`,
    userPrompt: `Analisis bab "${params.chapterTitle}" (hal. ${start}–${end}) pada tingkat ${depth}. Jelaskan: pembahasan utama, gagasan kunci, istilah penting, argumen penulis, serta kesimpulan bab. Tandai secara terpisah bila ada konteks eksternal.\n\nTeks sumber:\n${textBlock}`,
    schema: INTERACTIVE_SCHEMA,
    thinkingLevel: 'low',
  });

  const item: AnalysisInteractionRecord = {
    id: `int-${crypto.randomBytes(6).toString('hex')}`,
    docId,
    kind: 'chapter_analysis',
    title: clampStr(result.title || `Analisis: ${params.chapterTitle}`, 180),
    promptSummary: `Analisis bab "${params.chapterTitle}" (hal. ${start}–${end}, ${depth})`,
    answer: clampStr(result.answer, 9000),
    arabicOriginal: result.arabicOriginal ? clampStr(result.arabicOriginal, 2000) : undefined,
    sourceCitations: (result.sourceCitations || []).slice(0, 12),
    externalNotes: (result.externalNotes || []).map((n) => clampStr(n, 400)).slice(0, 6),
    notFoundInSource: Boolean(result.notFoundInSource),
    depth,
    createdAt: new Date().toISOString(),
  };

  if (!skipPersistence) saveInteraction(uid, docId, item);
  return item;
}

export async function runInteractiveAnalysisAction(
  uid: string,
  docId: string,
  params: {
    action: InteractiveActionType;
    topic?: string;
    conceptA?: string;
    conceptB?: string;
    depth?: ExplanationDepth;
    pageStart?: number;
    pageEnd?: number;
  },
  inlineArtifacts?: InlineDocumentArtifacts,
  skipPersistence = false
): Promise<AnalysisInteractionRecord> {
  const { job, pages, chunks } = loadDocumentArtifacts(uid, docId, inlineArtifacts);
  const depth = params.depth ?? 'menengah';

  let selectedChunks: DocumentChunkRecord[];
  if (params.pageStart && params.pageEnd) {
    const slice = pages.filter(
      (p) => p.pageNumber >= params.pageStart! && p.pageNumber <= Math.min(params.pageEnd!, params.pageStart! + 15)
    );
    selectedChunks = buildChunksFromPages(docId, job.title, slice, []);
  } else {
    const searchQuery =
      params.action === 'compare'
        ? `${params.conceptA ?? ''} ${params.conceptB ?? ''}`
        : params.topic ?? '';
    selectedChunks = retrieveRelevantChunks(chunks, searchQuery, 8, 18000);
  }

  let taskPrompt = '';
  let promptSummary = '';
  if (params.action === 'reexplain') {
    taskPrompt = `Jelaskan ulang materi/topik "${params.topic || 'pembahasan utama dokumen'}" dengan tingkat ${depth} yang sangat jelas dan terstruktur.`;
    promptSummary = `Penjelasan ulang (${depth}): ${params.topic || 'Materi utama'}`;
  } else if (params.action === 'shorter') {
    taskPrompt = `Buat ringkasan SANGAT SINGKAT dan padat (poin-poin esensial saja) untuk "${params.topic || 'seluruh bagian relevan'}" lengkap dengan rujukan halaman.`;
    promptSummary = `Ringkasan lebih singkat: ${params.topic || 'Materi utama'}`;
  } else if (params.action === 'deeper') {
    taskPrompt = `Buat analisis dan ringkasan LEBIH MENDALAM (struktur argumen, hubungan konsep, implikasi, serta rincian teks) untuk "${params.topic || 'seluruh bagian relevan'}".`;
    promptSummary = `Ringkasan lebih mendalam: ${params.topic || 'Materi utama'}`;
  } else if (params.action === 'examples') {
    taskPrompt = `Berikan contoh konkret dan analogi yang membantu memahami "${params.topic || 'konsep utama dokumen'}". Bedakan mana contoh dari teks asli dokumen dan mana analogi eksternal AI.`;
    promptSummary = `Minta contoh: ${params.topic || 'Konsep utama'}`;
  } else if (params.action === 'compare') {
    const a = params.conceptA?.trim() || 'Konsep A';
    const b = params.conceptB?.trim() || 'Konsep B';
    taskPrompt = `Bandingkan secara sistematis antara "${a}" dan "${b}" berdasarkan isi dokumen: definisi masing-masing, persamaan, perbedaan, serta posisi penulis. Jika salah satu konsep tidak dibahas dalam dokumen, nyatakan secara jujur dan set notFoundInSource = true.`;
    promptSummary = `Perbandingan: ${a} vs ${b}`;
  } else {
    taskPrompt = `Buat 6–8 pertanyaan belajar akademik (campuran pemahaman konsep, analisis, dan penerapan) berdasarkan "${params.topic || 'materi dokumen'}" lengkap dengan petunjuk halaman rujukan jawabannya.`;
    promptSummary = `Pertanyaan belajar: ${params.topic || 'Materi dokumen'}`;
  }

  const result = await callGeminiJson<{
    title: string;
    answer: string;
    arabicOriginal?: string;
    sourceCitations: AnalysisInteractionRecord['sourceCitations'];
    externalNotes: string[];
    notFoundInSource: boolean;
  }>({
    systemInstruction: `Anda adalah profesor pribadi AI STUDY MASTER untuk dokumen "${job.title}".\n${STRICT_GROUNDING_RULE}\nJika informasi tidak terdapat dalam potongan dokumen, tulis secara jujur "Informasi tidak ditemukan dalam dokumen." dan set notFoundInSource: true.`,
    userPrompt: `Tugas: ${taskPrompt}\n\nPotongan relevan dari seluruh dokumen:\n${formatChunksForPrompt(selectedChunks)}`,
    schema: INTERACTIVE_SCHEMA,
    thinkingLevel: 'low',
  });

  const item: AnalysisInteractionRecord = {
    id: `int-${crypto.randomBytes(6).toString('hex')}`,
    docId,
    kind: params.action,
    title: clampStr(result.title || promptSummary, 180),
    promptSummary,
    answer: clampStr(result.answer, 9000),
    arabicOriginal: result.arabicOriginal ? clampStr(result.arabicOriginal, 2000) : undefined,
    sourceCitations: (result.sourceCitations || []).slice(0, 12),
    externalNotes: (result.externalNotes || []).map((n) => clampStr(n, 400)).slice(0, 6),
    notFoundInSource: Boolean(result.notFoundInSource),
    depth,
    createdAt: new Date().toISOString(),
  };

  if (!skipPersistence) saveInteraction(uid, docId, item);
  return item;
}
