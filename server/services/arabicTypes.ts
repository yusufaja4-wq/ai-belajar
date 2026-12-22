export type SyarahLevel = 'sederhana' | 'menengah' | 'mendalam' | 'akademik';

export interface ArabicSourceRef {
  docId?: string | null;
  documentTitle?: string | null;
  pageNumber?: number | null;
  chapterTitle?: string | null;
  originalQuote?: string | null;
  isFromDocument: boolean;
}

export interface ArabicWordAnalysis {
  index: number;
  arabic: string;
  vocalized: string;
  plain: string;
  transliteration: string;
  meaning: string;
  wordType: string; // isim / fi'il / harf
  root: string;
  form: string; // mufrad/mutsanna/jamak/madhi/mudhari' dll
  roleInSentence: string;
  shortNote: string;
}

export interface ArabicSentenceTranslation {
  arabic: string;
  literal: string;
  contextual: string;
  academic: string;
  easy: string;
}

export interface ArabicNahwuItem {
  category: string; // e.g., Mubtada & Khabar, Fa'il, Jar & Majrur, dll
  arabicPhrase: string;
  explanation: string;
  ruleApplied: string;
}

export interface ArabicIrabItem {
  word: string;
  positionArabic: string; // e.g., مبتدأ
  statusArabic: string; // e.g., مرفوع
  signArabic: string; // e.g., وعلامة رفعه الضمة الظاهرة
  positionIndo: string;
  statusIndo: string;
  signIndo: string;
  reason: string;
  amilFactor: string;
  relation: string;
}

export interface ArabicAnalysisRecord {
  id: string;
  uid: string;
  title: string;
  originalText: string;
  vocalizedText: string;
  plainText: string;
  hasOriginalHarakat: boolean;
  isTruncated: boolean;
  sourceRef: ArabicSourceRef;
  model: string;
  structureOverview: {
    sentenceType: string;
    mainPattern: string;
    structureSummary: string;
    wordRelationships: string;
    complexityNote: string;
  };
  words: ArabicWordAnalysis[];
  translations: {
    paragraphLiteral: string;
    paragraphContextual: string;
    paragraphAcademic: string;
    paragraphEasy: string;
    sentences: ArabicSentenceTranslation[];
  };
  nahwu: {
    sentenceTypes: string[];
    items: ArabicNahwuItem[];
    amilMamulSummary: string;
  };
  irab: ArabicIrabItem[];
  caveat: string;
  createdAt: string;
  updatedAt: string;
}

export interface ArabicWordDeepDive {
  word: string;
  vocalized: string;
  root: string;
  wazan: string;
  wordType: string;
  contextualMeaning: string;
  generalMeanings: string[];
  grammaticalRole: string;
  morphologyNote: string;
  usageExample: { arabic: string; meaning: string };
  model: string;
}

export interface TasrifLughawiRow {
  dhamir: string; // e.g. هُوَ
  label: string; // e.g. Orang ke-3 tunggal lk
  madhi: string;
  mudhari: string;
  amr: string;
}

export interface SharafAnalysisResult {
  inputWord: string;
  root: string;
  wazan: string;
  wordClass: string;
  forms: {
    fiilMadhi: string;
    fiilMudhari: string;
    fiilAmr: string;
    fiilNahy: string;
    mashdar: string;
    isimFail: string;
    isimMaful: string;
    isimZamanMakan: string;
    isimAlat: string;
    mufrad: string;
    mutsanna: string;
    jamak: string;
  };
  morphologicalChanges: string;
  tasrifIstilahi: Array<{ term: string; arabic: string; meaning: string }>;
  tasrifLughawi: TasrifLughawiRow[];
  caveat: string;
  model: string;
}

export interface HarakatAlternative {
  phrase: string;
  optionA: string;
  optionB: string;
  differenceExplanation: string;
}

export interface HarakatResult {
  originalText: string;
  vocalizedText: string;
  plainText: string;
  skeletonPreserved: boolean;
  alternatives: HarakatAlternative[];
  grammarNotes: string[];
  disclaimer: string;
  model: string;
}

export interface KitabSyarahResult {
  level: SyarahLevel;
  originalText: string;
  sourceRef: ArabicSourceRef;
  authorIntent: string;
  overallMeaning: string;
  difficultTerms: Array<{ term: string; explanation: string }>;
  paragraphBreakdown: Array<{ arabicExcerpt: string; explanation: string }>;
  grammarHighlights: string[];
  topicRelations: string;
  examples: string[];
  comparativeNote: string;
  externalKnowledgeNotice: string;
  model: string;
}

export interface ArabicVocabItem {
  id: string;
  uid: string;
  word: string;
  vocalized: string;
  transliteration: string;
  meaning: string;
  wordType: string;
  root: string;
  exampleArabic: string;
  exampleMeaning: string;
  synonyms: string[];
  antonyms: string[];
  derivatives: string[];
  sourceTitle?: string;
  favorite: boolean;
  createdAt: string;
}

export interface ReadingPracticeResult {
  targetText: string;
  transcribedText: string;
  accuracyPercent: number | null;
  matchedWords: string[];
  missedOrDifferentWords: Array<{ expected: string; heard: string; note: string }>;
  feedback: string;
  practiceTips: string[];
  limitationNote: string;
  model: string;
  createdAt: string;
}
