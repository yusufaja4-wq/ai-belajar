export type AnalysisJobStatus = 'waiting' | 'running' | 'completed' | 'failed';
export type ExplanationDepth = 'mudah' | 'menengah' | 'mendalam';
export type InteractiveActionType =
  | 'reexplain'
  | 'shorter'
  | 'deeper'
  | 'examples'
  | 'compare'
  | 'questions';

export interface SubChapterSummaryItem {
  title: string;
  pageStart: number;
  pageEnd: number;
  summary: string;
  mainIdea: string;
  importantTerms: string[];
  authorArgument: string;
  conclusion: string;
}

export interface ChapterSummaryItem {
  chapterId: string;
  title: string;
  level: number;
  pageStart: number;
  pageEnd: number;
  mainDiscussion: string;
  conceptExplanation: string;
  keyPoints: string[];
  conclusion: string;
  subSections: SubChapterSummaryItem[];
}

export interface CitedPointItem {
  point: string;
  pageStart: number;
  pageEnd: number;
  chapterTitle?: string;
  isExternal?: boolean;
}

export interface CitedTermItem {
  term: string;
  definition: string;
  arabicTerm?: string;
  pageStart: number;
  pageEnd: number;
  isExternal?: boolean;
}

export interface CitedConceptItem {
  concept: string;
  description: string;
  pageStart: number;
  pageEnd: number;
}

export interface QuoteOrEvidenceItem {
  type: 'ayat' | 'hadits' | 'kutipan' | 'dalil';
  originalText: string;
  isArabic: boolean;
  explanation: string;
  pageStart: number;
  pageEnd: number;
  sourceNote: string;
}

export interface FigureOrEventItem {
  name: string;
  roleOrContext: string;
  pageStart: number;
  pageEnd: number;
}

export interface AuthorArgumentItem {
  claim: string;
  reasoning: string;
  pageStart: number;
  pageEnd: number;
}

export interface ArabicTermExplanation {
  arabic: string;
  transliteration: string;
  meaning: string;
  explanation: string;
  pageStart: number;
  pageEnd: number;
}

export interface ScholarOpinionItem {
  scholar: string;
  opinion: string;
  pageStart: number;
  pageEnd: number;
  isExternalNote?: boolean;
}

export interface BilingualPassageItem {
  arabicOriginal: string;
  indonesianExplanation: string;
  pageStart: number;
  pageEnd: number;
}

export interface ArabicIslamicAnalysis {
  isArabicOrIslamic: boolean;
  keyArabicTerms: ArabicTermExplanation[];
  versesAndHadiths: QuoteOrEvidenceItem[];
  scholarOpinions: ScholarOpinionItem[];
  discussionStructure: string;
  interTopicRelations: string;
  bilingualPassages: BilingualPassageItem[];
  externalNotesDisclaimer: string;
}

export interface DeepExplanationLevels {
  easy: string;
  medium: string;
  deep: string;
  analogies: string[];
  pageRefs: number[];
}

export interface BookSummarySection {
  overview: string;
  purpose: string;
  mainThemes: string[];
  coreTopics: string[];
  chapterRelations: string;
  thoughtStructure: string;
  conclusion: string;
  sourcePagesSummary: string;
}

export interface KeyPointExtractorSection {
  keyPoints: CitedPointItem[];
  definitions: CitedTermItem[];
  academicTerms: CitedTermItem[];
  coreConcepts: CitedConceptItem[];
  quotesAndEvidence: QuoteOrEvidenceItem[];
  figuresAndEvents: FigureOrEventItem[];
  authorArguments: AuthorArgumentItem[];
  conclusions: CitedPointItem[];
}

export interface StudyReportSection {
  documentIdentity: {
    title: string;
    fileName: string;
    fileType: string;
    totalPages: number;
    totalChunks: number;
    languages: string[];
    hasArabic: boolean;
    ocrUsed: boolean;
    analyzedAt: string;
    coveragePercent: number;
    analyzedBatches: number;
    totalBatches: number;
  };
  overview: string;
  discussionStructure: string;
  chapterOverview: string;
  keyConcepts: string[];
  academicTerms: string[];
  conclusion: string;
  furtherStudy: string[];
}

export interface FullAnalysisRecord {
  uid: string;
  docId: string;
  documentTitle: string;
  status: AnalysisJobStatus;
  progressPercent: number;
  currentStep: string;
  errorMessage: string | null;
  batchesCompleted: number;
  totalBatches: number;
  pagesCovered: number;
  totalPages: number;
  source: 'ai_gemini';
  model: string;
  bookSummary: BookSummarySection | null;
  chapterSummaries: ChapterSummaryItem[];
  keyPointExtractor: KeyPointExtractorSection | null;
  deepExplanation: DeepExplanationLevels | null;
  arabicAnalysis: ArabicIslamicAnalysis | null;
  studyReport: StudyReportSection | null;
  externalKnowledgeNote: string;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface AnalysisBatchDigest {
  batchIndex: number;
  pageStart: number;
  pageEnd: number;
  chunkCount: number;
  summary: string;
  themes: string[];
  chapterNotes: Array<{
    title: string;
    pageStart: number;
    pageEnd: number;
    mainDiscussion: string;
    keyPoints: string[];
    terms: string[];
    authorArgument: string;
    conclusion: string;
  }>;
  keyPoints: CitedPointItem[];
  definitions: CitedTermItem[];
  academicTerms: CitedTermItem[];
  concepts: CitedConceptItem[];
  quotesAndEvidence: QuoteOrEvidenceItem[];
  figuresAndEvents: FigureOrEventItem[];
  authorArguments: AuthorArgumentItem[];
  arabicTerms: ArabicTermExplanation[];
  scholarOpinions: ScholarOpinionItem[];
  bilingualPassages: BilingualPassageItem[];
  conclusions: CitedPointItem[];
  hasArabicContent: boolean;
}

export interface AnalysisInteractionRecord {
  id: string;
  docId: string;
  kind: 'page_summary' | 'chapter_analysis' | InteractiveActionType;
  title: string;
  promptSummary: string;
  answer: string;
  sourceCitations: Array<{ pageStart: number; pageEnd: number; chapterTitle?: string; excerpt?: string }>;
  externalNotes: string[];
  notFoundInSource: boolean;
  arabicOriginal?: string;
  depth?: ExplanationDepth;
  createdAt: string;
}
