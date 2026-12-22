import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { getOrderedModels, markModelRateLimited } from './aiModelState.ts';
import type {
  ArabicAnalysisRecord,
  ArabicSourceRef,
  ArabicVocabItem,
  ArabicWordDeepDive,
  HarakatResult,
  KitabSyarahResult,
  ReadingPracticeResult,
  SharafAnalysisResult,
  SyarahLevel,
} from './arabicTypes.ts';

const MODEL_CANDIDATES = ['gemini-helium', 'gemini-3.5-flash-lite'] as const;

// Dedicated module-scope client for audio transcription on v1beta
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('Layanan AI belum terkonfigurasi di server. Periksa pengaturan Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function isQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /429|RESOURCE_EXHAUSTED|quota|rate limit/i.test(msg);
}

function getActiveCandidates(): string[] {
  return getOrderedModels(MODEL_CANDIDATES);
}

export function stripArabicHarakat(text: string): string {
  return text.replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, '');
}

export function hasArabicHarakat(text: string): boolean {
  return /[\u064B-\u0652\u0670]/.test(text);
}

function normalizeArabicSkeleton(text: string): string {
  return stripArabicHarakat(text)
    .replace(/[\u0640\s،؛؟.,!:"'()\[\]{}«»ـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .trim();
}

async function runStructuredJson<T>(
  systemInstruction: string,
  prompt: string,
  schema: Record<string, unknown>
): Promise<{ data: T; model: string }> {
  const ai = getAiClient();
  let lastErr: unknown = null;

  for (const model of getActiveCandidates()) {
    try {
      const interaction = await ai.interactions.create({
        model,
        system_instruction: systemInstruction,
        input: prompt,
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema,
        },
        store: false,
      });

      const raw = interaction.output_text?.trim() || '{}';
      const parsed = JSON.parse(raw) as T;
      return { data: parsed, model };
    } catch (err) {
      lastErr = err;
      if (isQuotaError(err)) {
        markModelRateLimited(model, err);
        continue;
      }
      throw err;
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error('Gagal memanggil layanan AI Bahasa Arab.');
}

// ---- 1. Full Arabic Text Analyzer (Word-by-word, Translations, Nahwu, I'rab) ----

const FULL_ANALYSIS_SCHEMA = {
  type: 'object',
  properties: {
    vocalizedText: { type: 'string' },
    structureOverview: {
      type: 'object',
      properties: {
        sentenceType: { type: 'string' },
        mainPattern: { type: 'string' },
        structureSummary: { type: 'string' },
        wordRelationships: { type: 'string' },
        complexityNote: { type: 'string' },
      },
      required: ['sentenceType', 'mainPattern', 'structureSummary', 'wordRelationships', 'complexityNote'],
    },
    words: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          arabic: { type: 'string' },
          vocalized: { type: 'string' },
          transliteration: { type: 'string' },
          meaning: { type: 'string' },
          wordType: { type: 'string' },
          root: { type: 'string' },
          form: { type: 'string' },
          roleInSentence: { type: 'string' },
          shortNote: { type: 'string' },
        },
        required: ['arabic', 'vocalized', 'transliteration', 'meaning', 'wordType', 'root', 'form', 'roleInSentence', 'shortNote'],
      },
    },
    translations: {
      type: 'object',
      properties: {
        paragraphLiteral: { type: 'string' },
        paragraphContextual: { type: 'string' },
        paragraphAcademic: { type: 'string' },
        paragraphEasy: { type: 'string' },
        sentences: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              arabic: { type: 'string' },
              literal: { type: 'string' },
              contextual: { type: 'string' },
              academic: { type: 'string' },
              easy: { type: 'string' },
            },
            required: ['arabic', 'literal', 'contextual', 'academic', 'easy'],
          },
        },
      },
      required: ['paragraphLiteral', 'paragraphContextual', 'paragraphAcademic', 'paragraphEasy', 'sentences'],
    },
    nahwu: {
      type: 'object',
      properties: {
        sentenceTypes: { type: 'array', items: { type: 'string' } },
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              category: { type: 'string' },
              arabicPhrase: { type: 'string' },
              explanation: { type: 'string' },
              ruleApplied: { type: 'string' },
            },
            required: ['category', 'arabicPhrase', 'explanation', 'ruleApplied'],
          },
        },
        amilMamulSummary: { type: 'string' },
      },
      required: ['sentenceTypes', 'items', 'amilMamulSummary'],
    },
    irab: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          word: { type: 'string' },
          positionArabic: { type: 'string' },
          statusArabic: { type: 'string' },
          signArabic: { type: 'string' },
          positionIndo: { type: 'string' },
          statusIndo: { type: 'string' },
          signIndo: { type: 'string' },
          reason: { type: 'string' },
          amilFactor: { type: 'string' },
          relation: { type: 'string' },
        },
        required: [
          'word',
          'positionArabic',
          'statusArabic',
          'signArabic',
          'positionIndo',
          'statusIndo',
          'signIndo',
          'reason',
          'amilFactor',
          'relation',
        ],
      },
    },
    caveat: { type: 'string' },
  },
  required: ['vocalizedText', 'structureOverview', 'words', 'translations', 'nahwu', 'irab', 'caveat'],
};

export async function analyzeArabicText(params: {
  uid: string;
  title?: string;
  text: string;
  sourceRef: ArabicSourceRef;
}): Promise<ArabicAnalysisRecord> {
  const MAX_ANALYZE_CHARS = 3500;
  const trimmed = params.text.trim();
  const isTruncated = trimmed.length > MAX_ANALYZE_CHARS;
  const workingText = isTruncated ? trimmed.slice(0, MAX_ANALYZE_CHARS) : trimmed;
  const origHasHarakat = hasArabicHarakat(workingText);

  const systemInstruction = `Anda adalah Profesor Nahwu, Sharaf, Balaghah, dan Kajian Kitab Turats untuk AI STUDY MASTER.
Lakukan analisis akademik akurat berbasis kaidah bahasa Arab baku (Bashrah/Kufah yang masyhur).
ATURAN KETAT:
1. Pertahankan kata asli pengguna, JANGAN menghapus atau mengarang bagian teks.
2. Jika teks memiliki harakat, pertahankan; jika gundul/tanpa harakat, berikan harakat sesuai konteks kalimat dan kaidah nahwu/sharaf, lalu catat di "caveat" jika ada bagian yang memiliki kemungkinan bacaan lain atau tanda OCR tidak terbaca.
3. Pada "words": uraikan kata demi kata berurutan dari awal teks (maks 45 kata utama jika paragraf sangat panjang; pastikan semua kata pada kalimat awal terbahas tuntas).
4. Pada "nahwu": identifikasi struktur relevan (Mubtada-Khabar, Fa'il-Maf'ul bih, Na'at-Man'ut, Mudhaf-Mudhaf Ilaih, Jar-Majrur, Hal, Tamyiz, Taukid, Athaf, Badal, Jumlah Ismiyah/Fi'liyah, Amil-Ma'mul) disertai alasan kaidah.
5. Pada "irab": gunakan format standar i'rab Arab klasik yang rapi (contoh: positionArabic: "مبتدأ", statusArabic: "مرفوع", signArabic: "وعلامة رفعه الضمة الظاهرة") lengkap dengan padanan Indonesia, alasan, faktor 'amil, dan hubungan antar kata.
6. JANGAN mengarang atribusi ulama atau kutipan kitab yang tidak tertulis dalam teks.`;

  const srcMeta = params.sourceRef.isFromDocument
    ? `Sumber dokumen pengguna: "${params.sourceRef.documentTitle ?? ''}"${params.sourceRef.pageNumber ? ` halaman ${params.sourceRef.pageNumber}` : ''}.`
    : 'Sumber: input teks langsung oleh pengguna.';

  const prompt = `Analisis teks Arab berikut secara lengkap dan sistematis:
${srcMeta}
Status harakat teks asli: ${origHasHarakat ? 'Berharakat (sebagian/penuh)' : 'Tanpa harakat (gundul)'}

TEKS ARAB:
${workingText}`;

  const { data, model } = await runStructuredJson<{
    vocalizedText: string;
    structureOverview: ArabicAnalysisRecord['structureOverview'];
    words: Array<Omit<ArabicAnalysisRecord['words'][number], 'index' | 'plain'>>;
    translations: ArabicAnalysisRecord['translations'];
    nahwu: ArabicAnalysisRecord['nahwu'];
    irab: ArabicAnalysisRecord['irab'];
    caveat: string;
  }>(systemInstruction, prompt, FULL_ANALYSIS_SCHEMA);

  const now = new Date().toISOString();
  const vocalizedText = (data.vocalizedText || workingText).trim();
  const id = `ar-${crypto.randomBytes(6).toString('hex')}`;

  return {
    id,
    uid: params.uid,
    title:
      params.title?.trim() ||
      params.sourceRef.documentTitle ||
      stripArabicHarakat(workingText).split(/\s+/).slice(0, 5).join(' ') ||
      'Analisis Teks Arab',
    originalText: workingText,
    vocalizedText,
    plainText: stripArabicHarakat(vocalizedText),
    hasOriginalHarakat: origHasHarakat,
    isTruncated,
    sourceRef: {
      ...params.sourceRef,
      originalQuote: workingText.slice(0, 400),
    },
    model,
    structureOverview: data.structureOverview,
    words: (data.words || []).map((w, idx) => ({
      index: idx + 1,
      arabic: w.arabic,
      vocalized: w.vocalized || w.arabic,
      plain: stripArabicHarakat(w.arabic),
      transliteration: w.transliteration || '',
      meaning: w.meaning || '',
      wordType: w.wordType || '',
      root: w.root || '—',
      form: w.form || '—',
      roleInSentence: w.roleInSentence || '—',
      shortNote: w.shortNote || '',
    })),
    translations: data.translations,
    nahwu: data.nahwu,
    irab: data.irab || [],
    caveat:
      data.caveat ||
      (origHasHarakat
        ? 'Analisis berdasarkan teks berharakat dan kaidah nahwu/sharaf standar.'
        : 'Teks asli tidak berharakat; harakat dan i\'rab ditentukan dari konteks kalimat dan dapat memiliki alternatif bacaan.'),
    createdAt: now,
    updatedAt: now,
  };
}

// ---- 2. Single-Word Deep Dive ----

const WORD_DEEP_SCHEMA = {
  type: 'object',
  properties: {
    word: { type: 'string' },
    vocalized: { type: 'string' },
    root: { type: 'string' },
    wazan: { type: 'string' },
    wordType: { type: 'string' },
    contextualMeaning: { type: 'string' },
    generalMeanings: { type: 'array', items: { type: 'string' } },
    grammaticalRole: { type: 'string' },
    morphologyNote: { type: 'string' },
    usageExample: {
      type: 'object',
      properties: {
        arabic: { type: 'string' },
        meaning: { type: 'string' },
      },
      required: ['arabic', 'meaning'],
    },
  },
  required: [
    'word',
    'vocalized',
    'root',
    'wazan',
    'wordType',
    'contextualMeaning',
    'generalMeanings',
    'grammaticalRole',
    'morphologyNote',
    'usageExample',
  ],
};

export async function explainArabicWord(word: string, sentenceContext: string): Promise<ArabicWordDeepDive> {
  const { data, model } = await runStructuredJson<Omit<ArabicWordDeepDive, 'model'>>(
    `Anda adalah pakar mu'jam, nahwu, dan sharaf. Jelaskan satu kata Arab secara mendalam sesuai konteks kalimat yang diberikan. Jika kata berupa huruf/isim mabni yang tidak memiliki akar tsulatsi, tuliskan "—" atau "tidak ada akar (mabni)".`,
    `Kata target: ${word.trim()}\nKonteks kalimat: ${sentenceContext.trim().slice(0, 1200)}`,
    WORD_DEEP_SCHEMA
  );
  return { ...data, model };
}

// ---- 3. Sharaf & Tasrif Analyzer (Istilahi + Lughawi) ----

const SHARAF_SCHEMA = {
  type: 'object',
  properties: {
    inputWord: { type: 'string' },
    root: { type: 'string' },
    wazan: { type: 'string' },
    wordClass: { type: 'string' },
    forms: {
      type: 'object',
      properties: {
        fiilMadhi: { type: 'string' },
        fiilMudhari: { type: 'string' },
        fiilAmr: { type: 'string' },
        fiilNahy: { type: 'string' },
        mashdar: { type: 'string' },
        isimFail: { type: 'string' },
        isimMaful: { type: 'string' },
        isimZamanMakan: { type: 'string' },
        isimAlat: { type: 'string' },
        mufrad: { type: 'string' },
        mutsanna: { type: 'string' },
        jamak: { type: 'string' },
      },
      required: [
        'fiilMadhi',
        'fiilMudhari',
        'fiilAmr',
        'fiilNahy',
        'mashdar',
        'isimFail',
        'isimMaful',
        'isimZamanMakan',
        'isimAlat',
        'mufrad',
        'mutsanna',
        'jamak',
      ],
    },
    morphologicalChanges: { type: 'string' },
    tasrifIstilahi: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          term: { type: 'string' },
          arabic: { type: 'string' },
          meaning: { type: 'string' },
        },
        required: ['term', 'arabic', 'meaning'],
      },
    },
    tasrifLughawi: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          dhamir: { type: 'string' },
          label: { type: 'string' },
          madhi: { type: 'string' },
          mudhari: { type: 'string' },
          amr: { type: 'string' },
        },
        required: ['dhamir', 'label', 'madhi', 'mudhari', 'amr'],
      },
    },
    caveat: { type: 'string' },
  },
  required: [
    'inputWord',
    'root',
    'wazan',
    'wordClass',
    'forms',
    'morphologicalChanges',
    'tasrifIstilahi',
    'tasrifLughawi',
    'caveat',
  ],
};

export async function analyzeArabicSharaf(wordOrText: string, context = ''): Promise<SharafAnalysisResult> {
  const { data, model } = await runStructuredJson<Omit<SharafAnalysisResult, 'model'>>(
    `Anda adalah guru ilmu Sharaf (morfologi Arab). Susun analisis sharaf akurat dengan harakat penuh.
- Jika kata adalah fi'il atau isim musytaq, isi lengkap tasrif istilahi & tabel tasrif lughawi (14 dhamir: هُوَ، هُمَا، هُمْ، هِيَ، هُمَا، هُنَّ، أَنْتَ، أَنْتُمَا، أَنْتُمْ، أَنْتِ، أَنْتُمَا، أَنْتُنَّ، أَنَا، نَحْنُ). Untuk dhamir ghaib/mutakallim, isi kolom "amr" dengan "—".
- Jika kata adalah isim jamid atau huruf yang tidak bisa ditasrif penuh, isi kolom yang tidak relevan dengan "—" dan jelaskan jujur pada "caveat" (jangan memaksakan tasrif palsu).
- Jelaskan perubahan i'lal/ibdal/idgham/ziyadah pada "morphologicalChanges" jika ada.`,
    `Kata/frasa target: ${wordOrText.trim().slice(0, 200)}${context ? `\nKonteks kalimat: ${context.trim().slice(0, 600)}` : ''}`,
    SHARAF_SCHEMA
  );
  return { ...data, model };
}

// ---- 4. Harakat Generator ----

const HARAKAT_SCHEMA = {
  type: 'object',
  properties: {
    vocalizedText: { type: 'string' },
    alternatives: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          phrase: { type: 'string' },
          optionA: { type: 'string' },
          optionB: { type: 'string' },
          differenceExplanation: { type: 'string' },
        },
        required: ['phrase', 'optionA', 'optionB', 'differenceExplanation'],
      },
    },
    grammarNotes: { type: 'array', items: { type: 'string' } },
    disclaimer: { type: 'string' },
  },
  required: ['vocalizedText', 'alternatives', 'grammarNotes', 'disclaimer'],
};

export async function generateArabicHarakat(text: string): Promise<HarakatResult> {
  const clean = text.trim().slice(0, 3500);
  const { data, model } = await runStructuredJson<{
    vocalizedText: string;
    alternatives: HarakatResult['alternatives'];
    grammarNotes: string[];
    disclaimer: string;
  }>(
    `Anda adalah ahli harakat (tasykil) dan nahwu sharaf kitab turats.
ATURAN WAJIB:
1. Berikan harakat lengkap dan akurat sesuai konteks kalimat serta kaidah nahwu dan sharaf.
2. JANGAN mengubah, menambah, atau menghapus huruf/kata dari teks asli! Pertahankan susunan kata persis sama.
3. Jika ada kata yang ambigu (bisa dibaca ma'lum vs majhul, marfu' vs manshub, atau beda makna/qira'at), tuliskan di "alternatives" beserta perbedaan maknanya.
4. Jelaskan pertimbangan kaidah penting di "grammarNotes".
5. Di "disclaimer", ingatkan dengan jujur bahwa harakat otomatis AI perlu diverifikasi pada konteks kitab/guru terutama untuk teks turats yang ambigu.`,
    `Berikan harakat pada teks Arab berikut tanpa mengubah susunan katanya:\n\n${clean}`,
    HARAKAT_SCHEMA
  );

  const vocalizedText = (data.vocalizedText || clean).trim();
  const skeletonPreserved = normalizeArabicSkeleton(clean) === normalizeArabicSkeleton(vocalizedText);

  return {
    originalText: clean,
    vocalizedText,
    plainText: stripArabicHarakat(vocalizedText),
    skeletonPreserved,
    alternatives: data.alternatives || [],
    grammarNotes: data.grammarNotes || [],
    disclaimer:
      data.disclaimer ||
      'Harakat otomatis didasarkan pada konteks kalimat dan kaidah nahwu-sharaf. Mohon tinjau kembali pada teks klasik yang memiliki lebih dari satu wajah bacaan.',
    model,
  };
}

// ---- 5. Kitab Syarah Assistant ----

const SYARAH_SCHEMA = {
  type: 'object',
  properties: {
    authorIntent: { type: 'string' },
    overallMeaning: { type: 'string' },
    difficultTerms: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          term: { type: 'string' },
          explanation: { type: 'string' },
        },
        required: ['term', 'explanation'],
      },
    },
    paragraphBreakdown: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          arabicExcerpt: { type: 'string' },
          explanation: { type: 'string' },
        },
        required: ['arabicExcerpt', 'explanation'],
      },
    },
    grammarHighlights: { type: 'array', items: { type: 'string' } },
    topicRelations: { type: 'string' },
    examples: { type: 'array', items: { type: 'string' } },
    comparativeNote: { type: 'string' },
    externalKnowledgeNotice: { type: 'string' },
  },
  required: [
    'authorIntent',
    'overallMeaning',
    'difficultTerms',
    'paragraphBreakdown',
    'grammarHighlights',
    'topicRelations',
    'examples',
    'comparativeNote',
    'externalKnowledgeNotice',
  ],
};

const SYARAH_LEVEL_GUIDE: Record<SyarahLevel, string> = {
  sederhana: 'Bahasa sangat sederhana, ramah pemula, kalimat pendek, analogi sehari-hari yang mudah dipahami.',
  menengah: 'Bahasa akademik populer untuk mahasiswa/santri tingkat menengah dengan penjelasan istilah kunci dan kaidah dasar.',
  mendalam: 'Analisis mendalam mencakup struktur argumen, kaidah nahwu-sharaf-balaghah terkait, dan nuansa makna lafaz.',
  akademik: 'Syarah akademik formal setingkat tesis/kajian ilmiah kitab turats: kritis, sistematis, hati-hati membedakan teks asli dan catatan eksternal.',
};

export async function generateKitabSyarah(params: {
  text: string;
  level: SyarahLevel;
  sourceRef: ArabicSourceRef;
}): Promise<KitabSyarahResult> {
  const clean = params.text.trim().slice(0, 4000);
  const srcDesc = params.sourceRef.isFromDocument
    ? `Dokumen sumber pengguna: "${params.sourceRef.documentTitle ?? ''}"${params.sourceRef.pageNumber ? `, Halaman ${params.sourceRef.pageNumber}` : ''}.`
    : 'Input teks langsung oleh pengguna (tanpa file sumber terlampir).';

  const { data, model } = await runStructuredJson<
    Omit<KitabSyarahResult, 'level' | 'originalText' | 'sourceRef' | 'model'>
  >(
    `Anda adalah Profesor Syarah Kitab Turats yang jujur, teliti, dan menjaga amanah ilmiah.
Tingkat penjelasan wajib: ${params.level.toUpperCase()} — ${SYARAH_LEVEL_GUIDE[params.level]}

ATURAN AMANAH ILMIAH:
1. Bedakan dengan jelas antara makna eksplisit dari teks asli dan penjelasan tambahan AI.
2. JANGAN MENGARANG atribusi pendapat ulama, nomor hadits, atau kutipan kitab lain jika tidak disebutkan dalam teks asli! Jika ingin menyebut kerangka umum disiplin ilmu, nyatakan secara umum dan tandai sebagai penjelasan eksternal pada "externalKnowledgeNotice".
3. Pada "paragraphBreakdown", kutip penggalan Arab asli apa adanya sebelum menjelaskannya.
4. Pada "comparativeNote", sampaikan bila tidak ada sumber pembanding yang dilampirkan pengguna (jangan mengarang perbandingan palsu).`,
    `${srcDesc}\n\nTEKS KITAB:\n${clean}`,
    SYARAH_SCHEMA
  );

  return {
    level: params.level,
    originalText: clean,
    sourceRef: {
      ...params.sourceRef,
      originalQuote: clean.slice(0, 500),
    },
    ...data,
    model,
  };
}

// ---- 6. Vocabulary Builder Enrichment ----

const VOCAB_SCHEMA = {
  type: 'object',
  properties: {
    vocalized: { type: 'string' },
    transliteration: { type: 'string' },
    meaning: { type: 'string' },
    wordType: { type: 'string' },
    root: { type: 'string' },
    exampleArabic: { type: 'string' },
    exampleMeaning: { type: 'string' },
    synonyms: { type: 'array', items: { type: 'string' } },
    antonyms: { type: 'array', items: { type: 'string' } },
    derivatives: { type: 'array', items: { type: 'string' } },
  },
  required: [
    'vocalized',
    'transliteration',
    'meaning',
    'wordType',
    'root',
    'exampleArabic',
    'exampleMeaning',
    'synonyms',
    'antonyms',
    'derivatives',
  ],
};

export async function enrichArabicVocabulary(
  uid: string,
  word: string,
  context = '',
  sourceTitle?: string
): Promise<ArabicVocabItem> {
  const { data } = await runStructuredJson<
    Omit<ArabicVocabItem, 'id' | 'uid' | 'word' | 'sourceTitle' | 'favorite' | 'createdAt'>
  >(
    `Susun entri kosakata bahasa Arab yang akurat dan edukatif. Jika sinonim/antonim tidak relevan, biarkan array kosong.`,
    `Kata Arab: ${word.trim().slice(0, 100)}${context ? `\nKonteks: ${context.trim().slice(0, 400)}` : ''}`,
    VOCAB_SCHEMA
  );

  return {
    id: `voc-${crypto.randomBytes(5).toString('hex')}`,
    uid,
    word: word.trim(),
    vocalized: data.vocalized || word.trim(),
    transliteration: data.transliteration || '',
    meaning: data.meaning || '',
    wordType: data.wordType || '',
    root: data.root || '—',
    exampleArabic: data.exampleArabic || '',
    exampleMeaning: data.exampleMeaning || '',
    synonyms: data.synonyms || [],
    antonyms: data.antonyms || [],
    derivatives: data.derivatives || [],
    sourceTitle,
    favorite: false,
    createdAt: new Date().toISOString(),
  };
}

// ---- 7. Arabic Reading Practice (Real Audio Transcription + Honest Evaluation) ----

const READING_EVAL_SCHEMA = {
  type: 'object',
  properties: {
    accuracyPercent: { type: 'integer' },
    matchedWords: { type: 'array', items: { type: 'string' } },
    missedOrDifferentWords: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          expected: { type: 'string' },
          heard: { type: 'string' },
          note: { type: 'string' },
        },
        required: ['expected', 'heard', 'note'],
      },
    },
    feedback: { type: 'string' },
    practiceTips: { type: 'array', items: { type: 'string' } },
  },
  required: ['accuracyPercent', 'matchedWords', 'missedOrDifferentWords', 'feedback', 'practiceTips'],
};

export async function evaluateArabicReading(params: {
  targetText: string;
  audioBase64: string;
  mimeType: string;
}): Promise<ReadingPracticeResult> {
  const targetClean = params.targetText.trim().slice(0, 1500);
  const safeMime = /^audio\/(webm|wav|mp3|mpeg|ogg|m4a|mp4)/i.test(params.mimeType)
    ? params.mimeType.split(';')[0]
    : 'audio/webm';

  // Step 1: Real audio transcription using gemini-3.5-transcribe on v1beta
  let transcribed = '';
  try {
    const tr = await audioAi.interactions.create({
      model: 'gemini-3.5-transcribe',
      input: [
        { type: 'audio', data: params.audioBase64, mime_type: safeMime },
        {
          type: 'text',
          text: 'Transkripsikan bacaan bahasa Arab dalam audio ini secara apa adanya dalam aksara Arab. Jangan mengarang kata yang tidak diucapkan. Jika audio kosong/tidak terdengar ucapan Arab, balas persis dengan: [TIDAK_TERDETEKSI].',
        },
      ],
      store: false,
    });
    transcribed = (tr.output_text || '').trim();
  } catch (err) {
    if (isQuotaError(err)) {
      throw new Error('Kuota transkripsi audio sedang penuh sementara. Coba lagi sebentar lagi.');
    }
    throw new Error('Gagal memproses rekaman suara Arab. Pastikan suara jelas dan format audio didukung.');
  }

  if (!transcribed || transcribed.includes('[TIDAK_TERDETEKSI]')) {
    return {
      targetText: targetClean,
      transcribedText: '',
      accuracyPercent: null,
      matchedWords: [],
      missedOrDifferentWords: [],
      feedback:
        'Tidak terdeteksi bacaan bahasa Arab yang jelas pada rekaman. Dekatkan mikrofon, baca dengan tempo sedang di ruangan tenang, lalu coba rekam ulang.',
      practiceTips: ['Pastikan izin mikrofon aktif dan volume input cukup.', 'Bacalah perlahan per kalimat pendek.'],
      limitationNote:
        'Penilaian berbasis transkripsi suara (speech-to-text) — mendeteksi kesesuaian kata dan urutan bacaan, bukan analisis fonetik makharijul huruf/tajwid tingkat mikroskopis.',
      model: 'gemini-3.5-transcribe',
      createdAt: new Date().toISOString(),
    };
  }

  // Step 2: Compare target vs heard transcript genuinely
  const { data, model } = await runStructuredJson<{
    accuracyPercent: number;
    matchedWords: string[];
    missedOrDifferentWords: ReadingPracticeResult['missedOrDifferentWords'];
    feedback: string;
    practiceTips: string[];
  }>(
    `Anda adalah guru baca kitab Arab yang jujur dan suportif. Bandingkan teks Arab target dengan hasil transkripsi bacaan pengguna secara objektif.
- Abaikan perbedaan harakat ringan apabila transkripsi tidak menyertakan harakat (catatkan secara jujur).
- Soroti kata yang terlewat, tertukar, atau berbeda ejaan/bunyi.
- Jangan mengklaim dapat mendengar makharijul huruf/tajwid sangat halus dari teks transkripsi saja.`,
    `TEKS TARGET:\n${targetClean}\n\nHASIL TRANSKRIPSI SUARA PENGGUNA:\n${transcribed}`,
    READING_EVAL_SCHEMA
  );

  return {
    targetText: targetClean,
    transcribedText: transcribed,
    accuracyPercent: Math.max(0, Math.min(100, Math.round(data.accuracyPercent ?? 0))),
    matchedWords: data.matchedWords || [],
    missedOrDifferentWords: data.missedOrDifferentWords || [],
    feedback: data.feedback || '',
    practiceTips: data.practiceTips || [],
    limitationNote:
      'Evaluasi menggunakan gemini-3.5-transcribe (berbasis transkripsi audio ke teks Arab) untuk menilai ketepatan kata dan kelengkapan bacaan. Koreksi makharijul huruf, panjang-pendek (mad), dan ghunnah sangat halus memiliki keterbatasan dibanding talaqqi tatap muka.',
    model: `gemini-3.5-transcribe + ${model}`,
    createdAt: new Date().toISOString(),
  };
}
