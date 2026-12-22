import { GoogleGenAI } from '@google/genai';
import { ENV } from '../config/env.ts';
import { getOrderedModels, markModelRateLimited } from './aiModelState.ts';
import type {
  ChatDocScope,
  ChatMessageRecord,
  ChatResponseMode,
  ChatSourceCitation,
  RetrievedChunkResult,
  SmartChatTool,
} from './chatTypes.ts';
import { retrieveRagContext, type RagRetrievalOutput } from './ragService.ts';

const CHAT_MODELS = ['gemini-helium', 'gemini-3.5-flash-lite'] as const;
type ChatModel = (typeof CHAT_MODELS)[number];

let cachedAiClient: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'Layanan AI belum terkonfigurasi di server. Pastikan GEMINI_API_KEY tersedia pada pengaturan Secrets.'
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

export function isGeminiChatAvailable(): boolean {
  return (
    ENV.GEMINI_CONFIGURED ||
    Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY')
  );
}

function isRateLimitError(msg: string): boolean {
  return /\b(429|RESOURCE_EXHAUSTED)\b|requests per day|quota.*day|daily/i.test(msg);
}

function getOrderedChatModels(): ChatModel[] {
  return getOrderedModels(CHAT_MODELS);
}

const MODE_INSTRUCTIONS: Record<ChatResponseMode, string> = {
  simple:
    'MODE JAWABAN — SIMPLE: Gunakan bahasa Indonesia yang sangat sederhana, singkat, jelas, dan mudah dipahami pemula. Hindari jargon berlebihan atau jelaskan langsung artinya bila perlu.',
  academic:
    'MODE JAWABAN — ACADEMIC: Gunakan gaya akademik formal, terstruktur, presisi terminologi, objektif, dan sitasi ketat terhadap sumber dokumen.',
  detailed:
    'MODE JAWABAN — DETAILED: Berikan penjelasan mendalam, sistematis, menyeluruh, mencakup konsep utama, argumen, nuansa, hubungan antar gagasan, serta implikasi.',
  teacher:
    'MODE JAWABAN — TEACHER (Profesor Pribadi): Mengajar seperti dosen/profesor yang ramah, terstruktur, sabar, menuntun langkah demi langkah, memberi analogi relevan, dan menutup dengan poin ringkas yang mudah diingat.',
  exam:
    'MODE JAWABAN — EXAM PREPARATION: Fokus persiapan ujian. Tekankan poin kunci yang paling sering diujikan, definisi hafalan, perbandingan penting, dan contoh pertanyaan latihan singkat beserta kata kunci jawaban.',
};

const TOOL_INSTRUCTIONS: Record<SmartChatTool, string> = {
  explain: 'TUGAS TAMBAHAN (Explain This): Uraikan konsep atau pertanyaan ini dengan runtut dan jelas.',
  summarize: 'TUGAS TAMBAHAN (Summarize This): Sajikan ringkasan padat berupa poin-poin inti beserta referensi sumbernya.',
  examples: 'TUGAS TAMBAHAN (Give Examples): Berikan contoh nyata dan analogi yang memudahkan pemahaman. Bedakan jelas mana contoh dari dokumen dan mana analogi tambahan AI.',
  simpler: 'TUGAS TAMBAHAN (Make It Simpler): Sederhanakan penjelasan agar sangat mudah dipahami oleh pemula.',
  deeper: 'TUGAS TAMBAHAN (Go Deeper): Gali lebih dalam struktur argumen, dalil, hubungan antar konsep, dan detail penting dari sumber.',
  compare: 'TUGAS TAMBAHAN (Compare Concepts): Bandingkan konsep-konsep terkait (definisi, persamaan, perbedaan, posisi penulis) dalam poin atau tabel teks yang rapi.',
  questions: 'TUGAS TAMBAHAN (Create Questions): Buat 4–6 pertanyaan latihan (campuran pemahaman, analisis, dan penerapan) disertai petunjuk singkat / halaman rujukan jawabannya.',
  references: 'TUGAS TAMBAHAN (Find References): Tampilkan daftar referensi bagian dokumen, nomor halaman, dan kutipan kunci yang relevan dengan pertanyaan.',
};

const ARABIC_STUDY_INSTRUCTION = `DUKUNGAN ARABIC STUDY CHAT:
- Apabila pertanyaan atau dokumen sumber mengandung bahasa Arab / kajian kitab, tampilkan teks Arab asli (pertahankan harakat bila tersedia) pada baris tersendiri agar dirender RTL dengan baik.
- Bila pengguna meminta terjemahan per kata, terjemahan per kalimat, nahwu, sharaf, i'rab, istilah Arab, atau syarah kitab, sajikan secara terstruktur dan jelas berdampingan dengan bahasa Indonesia.`;

const NOT_FOUND_MARKER = '[[NOT_FOUND_IN_SOURCE]]';
const FOLLOWUP_HINT_RE =
  /\b(tadi|itu|ini|tersebut|contohnya|maksudnya|lanjut|lanjutkan|lebih dalam|lebih singkat|lebih sederhana|jelaskan ulang|bandingkan keduanya|bagaimana dengan|lalu|nah|kenapa begitu|poin kedua|poin pertama|itu apa)\b/i;

function buildContextualRetrievalQuery(
  latestUserMessage: string,
  history: ChatMessageRecord[]
): string {
  const clean = latestUserMessage.trim();
  const isShortOrFollowup = clean.length < 75 || FOLLOWUP_HINT_RE.test(clean);
  if (!isShortOrFollowup || history.length === 0) return clean;

  const recentUserTexts = history
    .filter((m) => m.role === 'user')
    .slice(-2)
    .map((m) => m.content.trim())
    .filter(Boolean);
  if (recentUserTexts.length === 0) return clean;

  return `${recentUserTexts.join(' ')} ${clean}`.slice(0, 600);
}

function formatHistoryForPrompt(history: ChatMessageRecord[], maxTurns = 10): string {
  const usable = history
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .slice(-maxTurns);
  if (usable.length === 0) return '(Belum ada riwayat percakapan sebelumnya.)';

  return usable
    .map((m) => {
      const label = m.role === 'user' ? 'Mahasiswa' : 'Profesor AI';
      const body = m.content.length > 1400 ? `${m.content.slice(0, 1400)}…` : m.content;
      return `${label}: ${body}`;
    })
    .join('\n\n');
}

function formatRetrievedSourcesForPrompt(chunks: RetrievedChunkResult[]): string {
  if (chunks.length === 0) return '';
  return chunks
    .map((c) => {
      const pageLabel = c.pageStart === c.pageEnd ? `Hal. ${c.pageStart}` : `Hal. ${c.pageStart}–${c.pageEnd}`;
      const chap = c.chapterTitle ? ` | Bab: ${c.chapterTitle}` : '';
      return `[${c.citationKey}] Dokumen: "${c.documentTitle}" | ${pageLabel}${chap}\n${c.contentText}`;
    })
    .join('\n\n---\n\n');
}

function buildSystemInstruction(params: {
  scope: ChatDocScope;
  mode: ChatResponseMode;
  smartTool?: SmartChatTool | null;
  rag: RagRetrievalOutput;
}): string {
  const parts: string[] = [
    'Anda adalah AI STUDY MASTER — Your Personal AI Professor, dosen pribadi akademik yang cerdas, jujur, sistematis, dan bersahabat.',
    MODE_INSTRUCTIONS[params.mode],
    ARABIC_STUDY_INSTRUCTION,
  ];

  if (params.smartTool) {
    parts.push(TOOL_INSTRUCTIONS[params.smartTool]);
  }

  if (params.scope !== 'general') {
    parts.push(`ATURAN SUMBER & SITASI WAJIB (SANGAT KETAT):
1. Anda berada dalam mode CHAT DENGAN DOKUMEN (cakupan: ${params.scope}). Jawab HANYA berdasarkan kutipan sumber bernomor [S1], [S2], dst. yang diberikan.
2. Setiap klaim fakta, definisi, kutipan, dalil, atau pendapat penulis dari dokumen WAJIB disertai penanda sitasi seperti [S1] atau [S2] tepat di belakang kalimat yang relevan.
3. DILARANG KERAS mengarang nomor halaman, nama dokumen, kutipan, ayat, hadis, atau isi buku yang tidak terdapat pada blok sumber di bawah.
4. Jika jawaban untuk pertanyaan pengguna TIDAK TERSEDIA di dalam sumber dokumen yang diberikan, nyatakan secara jujur dan sopan dalam Bahasa Indonesia: "Informasi tersebut tidak ditemukan dalam dokumen yang dipilih." Lalu tambahkan token persis ${NOT_FOUND_MARKER} di baris paling akhir jawaban Anda.
5. Jika dokumen tidak membahas topik yang ditanyakan tetapi Anda ingin memberi catatan wawasan tambahan, pisahkan secara tegas dengan label **[Pengetahuan Umum AI — di luar dokumen]** dan TETAP sertakan ${NOT_FOUND_MARKER} di baris paling akhir.`);
  } else {
    parts.push(
      'Anda berada dalam mode CHAT UMUM tanpa dokumen terikat. Bantu mahasiswa memahami materi akademik, kitab, atau bahasa Arab secara mendalam, terstruktur, dan jujur. Jangan mengklaim rujukan halaman dokumen fiktif.'
    );
  }

  return parts.join('\n\n');
}

function extractCitedKeys(text: string): Set<string> {
  const found = new Set<string>();
  const re = /\[(S\d+)\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    found.add(m[1]);
  }
  return found;
}

export interface StreamChatResult {
  content: string;
  sources: ChatSourceCitation[];
  notFoundInSource: boolean;
  retrievalMethod: 'hybrid_vector' | 'lexical_fallback' | 'none';
  model: string;
  rag: RagRetrievalOutput;
}

export async function runStreamingStudyChat(params: {
  uid: string;
  scope: ChatDocScope;
  documentIds: string[];
  mode: ChatResponseMode;
  smartTool?: SmartChatTool | null;
  userMessage: string;
  history: ChatMessageRecord[];
  onMeta?: (meta: {
    retrievalMethod: 'hybrid_vector' | 'lexical_fallback' | 'none';
    searchedDocTitles: string[];
    totalChunksScanned: number;
    candidateSources: ChatSourceCitation[];
  }) => void;
  onDelta: (text: string) => void;
  signal?: AbortSignal;
}): Promise<StreamChatResult> {
  if (!isGeminiChatAvailable()) {
    throw new Error(
      'Layanan AI belum terkonfigurasi di server. Pastikan GEMINI_API_KEY aktif pada pengaturan Secrets.'
    );
  }

  const retrievalQuery = buildContextualRetrievalQuery(params.userMessage, params.history);
  const rag = await retrieveRagContext(params.uid, params.scope, params.documentIds, retrievalQuery, {
    maxResults: params.smartTool === 'references' ? 10 : 8,
    maxChars: 15500,
  });

  const candidateCitations: ChatSourceCitation[] = rag.chunks.map((c) => ({
    citationKey: c.citationKey,
    docId: c.docId,
    documentTitle: c.documentTitle,
    chunkId: c.chunkId,
    pageStart: c.pageStart,
    pageEnd: c.pageEnd,
    chapterTitle: c.chapterTitle,
    excerpt: c.excerpt,
    score: c.score,
    hasArabic: c.hasArabic,
  }));

  params.onMeta?.({
    retrievalMethod: rag.retrievalMethod,
    searchedDocTitles: rag.searchedDocTitles,
    totalChunksScanned: rag.totalChunksScanned,
    candidateSources: candidateCitations,
  });

  // If user requested document mode but literally zero completed documents exist
  if (params.scope !== 'general' && rag.searchedDocIds.length === 0) {
    const honestText =
      'Belum ada dokumen yang selesai diproses pada cakupan ini. Silakan unggah dokumen (atau tunggu proses pembacaan/OCR selesai di menu Upload Materi), atau beralih ke mode Chat Umum.';
    params.onDelta(honestText);
    return {
      content: honestText,
      sources: [],
      notFoundInSource: true,
      retrievalMethod: 'none',
      model: 'system-check',
      rag,
    };
  }

  const systemInstruction = buildSystemInstruction({
    scope: params.scope,
    mode: params.mode,
    smartTool: params.smartTool,
    rag,
  });

  const sourceBlock =
    params.scope !== 'general'
      ? `\n\n=== POTONGAN SUMBER DOKUMEN (TERPILIH VIA RAG) ===\n${formatRetrievedSourcesForPrompt(rag.chunks)}${
          rag.lowConfidence
            ? '\n\n(Catatan sistem: kecocokan leksikal/semantik terhadap pertanyaan ini sangat rendah; periksa dengan cermat dan jujur bila jawaban tidak ada di teks sumber.)'
            : ''
        }`
      : '';

  const userPrompt = `=== RIWAYAT PERCAKAPAN SEBELUMNYA ===
${formatHistoryForPrompt(params.history)}${sourceBlock}

=== PERTANYAAN TERBARU MAHASISWA ===
${params.userMessage}`;

  const ai = getAiClient();
  const candidates = getOrderedChatModels();
  let lastErr: unknown;
  let fullText = '';
  let usedModel: ChatModel = candidates[0];

  for (let idx = 0; idx < candidates.length; idx++) {
    const model = candidates[idx];
    fullText = '';
    try {
      const stream = await ai.interactions.create({
        model,
        system_instruction: systemInstruction,
        input: [{ type: 'text', text: userPrompt }],
        generation_config: {
          thinking_level: 'low',
        },
        stream: true,
        store: false,
      });

      let heldTail = '';
      for await (const event of stream) {
        if (params.signal?.aborted) break;
        if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
          const chunk = event.delta.text;
          fullText += chunk;

          // Hold back trailing partial marker so [[NOT_FOUND_IN_SOURCE]] never flashes in UI
          const combined = heldTail + chunk;
          const markerIdx = combined.indexOf('[[');
          if (markerIdx !== -1) {
            const safeEmit = combined.slice(0, markerIdx);
            if (safeEmit) params.onDelta(safeEmit);
            heldTail = combined.slice(markerIdx);
          } else {
            if (combined) params.onDelta(combined);
            heldTail = '';
          }
        }
      }

      if (heldTail && !heldTail.includes(NOT_FOUND_MARKER)) {
        params.onDelta(heldTail.replace(NOT_FOUND_MARKER, ''));
      }

      usedModel = model;
      break;
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (isRateLimitError(msg)) {
        markModelRateLimited(model, err);
        if (idx < candidates.length - 1 && fullText.length === 0) {
          continue;
        }
        throw new Error(
          'Kuota harian API AI sementara telah tercapai pada semua model gratis. Silakan coba lagi setelah kuota reset atau tingkatkan tier API.'
        );
      }
      throw err;
    }
  }

  if (!fullText.trim()) {
    if (params.signal?.aborted) {
      return {
        content: 'Respons dihentikan oleh pengguna.',
        sources: [],
        notFoundInSource: false,
        retrievalMethod: rag.retrievalMethod,
        model: usedModel,
        rag,
      };
    }
    throw lastErr instanceof Error
      ? lastErr
      : new Error('Respons AI kosong. Silakan coba ulangi pertanyaan.');
  }

  const hasNotFoundMarker =
    fullText.includes(NOT_FOUND_MARKER) ||
    /informasi tersebut tidak ditemukan dalam dokumen|tidak ditemukan dalam dokumen yang dipilih/i.test(
      fullText
    );
  const cleanedText = fullText.replaceAll(NOT_FOUND_MARKER, '').trim();

  // Server-verified citations: ONLY attach real retrieved chunks actually cited (or top relevant if not a not-found reply)
  let verifiedSources: ChatSourceCitation[] = [];
  if (params.scope !== 'general') {
    const citedKeys = extractCitedKeys(cleanedText);
    if (citedKeys.size > 0) {
      verifiedSources = candidateCitations.filter((c) => citedKeys.has(c.citationKey));
    } else if (!hasNotFoundMarker && !rag.lowConfidence) {
      verifiedSources = candidateCitations.slice(0, 3);
    }
  }

  return {
    content: cleanedText,
    sources: verifiedSources,
    notFoundInSource: params.scope !== 'general' ? hasNotFoundMarker : false,
    retrievalMethod: rag.retrievalMethod,
    model: usedModel,
    rag,
  };
}
