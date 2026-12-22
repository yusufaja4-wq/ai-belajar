import { listUserJobs } from './documentStorageService.ts';
import type { DocumentChunkRecord } from './documentTypes.ts';
import type { ChatDocScope, RetrievedChunkResult } from './chatTypes.ts';
import {
  cosineSimilarityUnit,
  embedSingleText,
  indexDocumentVectors,
  isEmbeddingAvailable,
  loadOrBuildDocumentChunks,
  loadVectorIndex,
} from './vectorStoreService.ts';

const MAX_RETRIEVED_CHUNKS = 8;
const MAX_TOTAL_CONTEXT_CHARS = 15000;
const LEXICAL_PREFILTER_PER_DOC = 18;
const MAX_EMBED_ON_QUERY_PER_DOC = 12;

/**
 * Strips Arabic diacritics (harakat/tasykil) and normalizes alif/ya/ta marbutah
 * so vowelless queries match vowelled kitab text cleanly.
 */
export function normalizeForSearch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, '') // Arabic harakat & Quranic marks
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي');
}

const STOPWORDS = new Set([
  'apa', 'apakah', 'yang', 'dan', 'di', 'ke', 'dari', 'untuk', 'pada', 'dengan', 'ini', 'itu',
  'adalah', 'sebagai', 'dalam', 'atau', 'juga', 'oleh', 'akan', 'bisa', 'dapat', 'bagaimana',
  'mengapa', 'kenapa', 'kapan', 'dimana', 'siapa', 'berapa', 'tolong', 'jelaskan', 'sebutkan',
  'buatkan', 'beri', 'berikan', 'saya', 'kamu', 'anda', 'kita', 'tadi', 'nya', 'lah', 'kah',
  'the', 'is', 'are', 'and', 'for', 'with', 'that', 'this', 'what', 'how', 'why', 'who', 'from',
  'في', 'من', 'على', 'إلى', 'عن', 'ما', 'هل', 'هذا', 'هذه', 'التي', 'الذي', 'هو', 'هي',
]);

function extractQueryTokens(queryText: string): string[] {
  const normalized = normalizeForSearch(queryText);
  const parts = normalized
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t));
  if (parts.length > 0) return Array.from(new Set(parts)).slice(0, 24);
  return Array.from(
    new Set(normalized.split(/[^\p{L}\p{N}]+/u).filter((t) => t.length >= 2))
  ).slice(0, 12);
}

function scoreChunkLexical(chunk: DocumentChunkRecord, tokens: string[]): number {
  if (tokens.length === 0) return 0;
  const normBody = normalizeForSearch(chunk.contentText);
  const normTitle = normalizeForSearch(`${chunk.documentTitle} ${chunk.chapterTitle ?? ''}`);
  let score = 0;
  let uniqueHits = 0;

  for (const tok of tokens) {
    let tokenHits = 0;
    let idx = normBody.indexOf(tok);
    while (idx !== -1 && tokenHits < 10) {
      tokenHits++;
      idx = normBody.indexOf(tok, idx + tok.length);
    }
    const inTitle = normTitle.includes(tok);
    if (tokenHits > 0 || inTitle) {
      uniqueHits++;
      // Sublinear TF weighting (BM25-inspired) + title boost
      score += (tokenHits > 0 ? 1 + Math.log(tokenHits) : 0) + (inTitle ? 2.5 : 0);
    }
  }

  if (uniqueHits > 1) {
    score *= 1 + Math.min(0.6, (uniqueHits - 1) * 0.15);
  }
  return score;
}

function buildGroundedExcerpt(contentText: string, tokens: string[], maxLen = 280): string {
  const clean = contentText.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  if (tokens.length === 0) return clean.slice(0, maxLen).trim() + '…';

  const norm = normalizeForSearch(clean);
  let bestPos = -1;
  for (const tok of tokens) {
    const pos = norm.indexOf(tok);
    if (pos !== -1 && (bestPos === -1 || pos < bestPos)) {
      bestPos = pos;
    }
  }
  if (bestPos === -1) return clean.slice(0, maxLen).trim() + '…';

  const start = Math.max(0, bestPos - 80);
  const end = Math.min(clean.length, start + maxLen);
  return `${start > 0 ? '…' : ''}${clean.slice(start, end).trim()}${end < clean.length ? '…' : ''}`;
}

export interface RagRetrievalOutput {
  chunks: RetrievedChunkResult[];
  retrievalMethod: 'hybrid_vector' | 'lexical_fallback' | 'none';
  searchedDocIds: string[];
  searchedDocTitles: string[];
  totalChunksScanned: number;
  lowConfidence: boolean;
}

/**
 * Resolves the owned completed document IDs allowed for the requested chat scope.
 */
export function resolveScopedDocIds(
  uid: string,
  scope: ChatDocScope,
  requestedDocIds: string[]
): string[] {
  if (scope === 'general') return [];

  const allCompleted = listUserJobs(uid)
    .filter((j) => j.processingStatus === 'completed')
    .map((j) => j.docId);
  const allowedSet = new Set(allCompleted);

  if (scope === 'library') {
    return allCompleted.slice(0, 30);
  }

  const filtered = Array.from(new Set(requestedDocIds)).filter((id) => allowedSet.has(id));
  if (scope === 'single') {
    return filtered.slice(0, 1);
  }
  return filtered.slice(0, 12);
}

/**
 * Two-stage Hybrid RAG retrieval:
 * 1. Fast BM25-inspired lexical scan across ALL chunks (handles 300+ page books instantly).
 * 2. Semantic cosine similarity via gemini-embedding-2 vectors (loads existing vectors and
 *    lazily embeds only top candidate chunks if not yet indexed).
 * Never dumps an entire book into the prompt.
 */
export async function retrieveRagContext(
  uid: string,
  scope: ChatDocScope,
  requestedDocIds: string[],
  queryText: string,
  options: { maxResults?: number; maxChars?: number } = {}
): Promise<RagRetrievalOutput> {
  const scopedDocIds = resolveScopedDocIds(uid, scope, requestedDocIds);
  if (scopedDocIds.length === 0) {
    return {
      chunks: [],
      retrievalMethod: 'none',
      searchedDocIds: [],
      searchedDocTitles: [],
      totalChunksScanned: 0,
      lowConfidence: false,
    };
  }

  const maxResults = options.maxResults ?? MAX_RETRIEVED_CHUNKS;
  const maxChars = options.maxChars ?? MAX_TOTAL_CONTEXT_CHARS;
  const tokens = extractQueryTokens(queryText);

  interface Candidate {
    docId: string;
    documentTitle: string;
    chunk: DocumentChunkRecord;
    lexicalScore: number;
    semanticScore: number;
  }

  const candidates: Candidate[] = [];
  const docTitles: string[] = [];
  let totalChunksScanned = 0;

  for (const docId of scopedDocIds) {
    const loaded = loadOrBuildDocumentChunks(uid, docId);
    if (!loaded || loaded.chunks.length === 0) continue;
    docTitles.push(loaded.title);
    totalChunksScanned += loaded.chunks.length;

    const scored = loaded.chunks.map((chunk) => ({
      docId,
      documentTitle: loaded.title,
      chunk,
      lexicalScore: scoreChunkLexical(chunk, tokens),
      semanticScore: 0,
    }));

    // Keep top lexical candidates per doc PLUS evenly spaced fallback slices for broad queries
    scored.sort((a, b) => b.lexicalScore - a.lexicalScore || a.chunk.chunkIndex - b.chunk.chunkIndex);
    const chosen = new Map<string, Candidate>();
    for (const item of scored.slice(0, LEXICAL_PREFILTER_PER_DOC)) {
      chosen.set(item.chunk.id, item);
    }

    // If vector index already exists, also include all indexed entries so pure-semantic matches enter!
    const existingIdx = loadVectorIndex(uid, docId);
    if (existingIdx && existingIdx.entries.length > 0) {
      const byChunkId = new Map(scored.map((s) => [s.chunk.id, s]));
      for (const e of existingIdx.entries) {
        if (!chosen.has(e.chunkId) && byChunkId.has(e.chunkId)) {
          chosen.set(e.chunkId, byChunkId.get(e.chunkId)!);
        }
      }
    }

    candidates.push(...chosen.values());
  }

  if (candidates.length === 0) {
    return {
      chunks: [],
      retrievalMethod: 'lexical_fallback',
      searchedDocIds: scopedDocIds,
      searchedDocTitles: docTitles,
      totalChunksScanned,
      lowConfidence: true,
    };
  }

  // Stage 2: Semantic cosine similarity via gemini-embedding-2
  let usedVector = false;
  if (isEmbeddingAvailable() && queryText.trim().length > 0) {
    const queryVec = await embedSingleText(queryText.trim());
    if (queryVec) {
      // Lazily index top missing lexical candidates per doc so even fresh uploads get real semantic ranking
      const missingByDoc = new Map<string, string[]>();
      const vectorMapByDoc = new Map<string, Map<string, number[]>>();

      for (const docId of scopedDocIds) {
        const idx = loadVectorIndex(uid, docId);
        const vMap = new Map<string, number[]>();
        if (idx) {
          for (const e of idx.entries) vMap.set(e.chunkId, e.vector);
        }
        vectorMapByDoc.set(docId, vMap);
      }

      const sortedLex = [...candidates].sort((a, b) => b.lexicalScore - a.lexicalScore);
      for (const c of sortedLex) {
        const vMap = vectorMapByDoc.get(c.docId);
        if (!vMap || vMap.has(c.chunk.id)) continue;
        const arr = missingByDoc.get(c.docId) ?? [];
        if (arr.length < MAX_EMBED_ON_QUERY_PER_DOC) {
          arr.push(c.chunk.id);
          missingByDoc.set(c.docId, arr);
        }
      }

      for (const [docId, chunkIds] of missingByDoc.entries()) {
        if (!isEmbeddingAvailable()) break;
        try {
          const updated = await indexDocumentVectors(uid, docId, {
            maxNewChunks: MAX_EMBED_ON_QUERY_PER_DOC,
            targetChunkIds: chunkIds,
          });
          const vMap = vectorMapByDoc.get(docId) ?? new Map<string, number[]>();
          for (const e of updated.entries) vMap.set(e.chunkId, e.vector);
          vectorMapByDoc.set(docId, vMap);
        } catch {
          // Graceful lexical fallback if embedding indexing fails transiently
        }
      }

      for (const c of candidates) {
        const vec = vectorMapByDoc.get(c.docId)?.get(c.chunk.id);
        if (vec) {
          c.semanticScore = Math.max(0, cosineSimilarityUnit(queryVec, vec));
          usedVector = true;
        }
      }
    }
  }

  // Normalize lexical scores to [0, 1] and combine with semantic cosine similarity
  const maxLex = Math.max(0.0001, ...candidates.map((c) => c.lexicalScore));
  const ranked = candidates
    .map((c) => {
      const lexNorm = c.lexicalScore / maxLex;
      const combined = usedVector
        ? c.semanticScore * 0.6 + lexNorm * 0.4
        : lexNorm;
      return { ...c, combined };
    })
    .sort((a, b) => b.combined - a.combined);

  // Ensure diversity in multi-document mode: guarantee at least 1–2 top chunks from each selected doc when available
  const selected: typeof ranked = [];
  const seenIds = new Set<string>();
  let totalChars = 0;

  if (scopedDocIds.length > 1) {
    const perDocQuota = Math.max(1, Math.floor(maxResults / Math.min(scopedDocIds.length, maxResults)));
    for (const docId of scopedDocIds) {
      let picked = 0;
      for (const item of ranked) {
        const key = `${item.docId}::${item.chunk.id}`;
        if (item.docId !== docId || seenIds.has(key)) continue;
        if (picked >= perDocQuota) break;
        if (totalChars + item.chunk.contentText.length > maxChars && selected.length > 0) break;
        selected.push(item);
        seenIds.add(key);
        totalChars += item.chunk.contentText.length;
        picked++;
      }
    }
  }

  for (const item of ranked) {
    if (selected.length >= maxResults) break;
    const key = `${item.docId}::${item.chunk.id}`;
    if (seenIds.has(key)) continue;
    if (totalChars + item.chunk.contentText.length > maxChars && selected.length > 0) continue;
    selected.push(item);
    seenIds.add(key);
    totalChars += item.chunk.contentText.length;
  }

  const maxLexHit = Math.max(0, ...selected.map((s) => s.lexicalScore));
  const maxSemHit = Math.max(0, ...selected.map((s) => s.semanticScore));
  const lowConfidence = maxLexHit === 0 && maxSemHit < 0.48;

  const chunks: RetrievedChunkResult[] = selected.map((item, idx) => ({
    citationKey: `S${idx + 1}`,
    docId: item.docId,
    documentTitle: item.documentTitle,
    chunkId: item.chunk.id,
    chunkIndex: item.chunk.chunkIndex,
    pageStart: item.chunk.pageStart,
    pageEnd: item.chunk.pageEnd,
    chapterTitle: item.chunk.chapterTitle,
    contentText: item.chunk.contentText,
    excerpt: buildGroundedExcerpt(item.chunk.contentText, tokens),
    hasArabic: item.chunk.hasArabic,
    score: Math.round(item.combined * 1000) / 1000,
    lexicalScore: Math.round(item.lexicalScore * 100) / 100,
    semanticScore: Math.round(item.semanticScore * 1000) / 1000,
  }));

  return {
    chunks,
    retrievalMethod: usedVector ? 'hybrid_vector' : 'lexical_fallback',
    searchedDocIds: scopedDocIds,
    searchedDocTitles: docTitles,
    totalChunksScanned,
    lowConfidence,
  };
}
