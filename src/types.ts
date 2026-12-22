export type RouteId =
  | 'dashboard'
  | 'tutor'
  | 'upload'
  | 'reader'
  | 'analysis'
  | 'summary'
  | 'chat'
  | 'arabic'
  | 'mindmap'
  | 'flashcard'
  | 'review'
  | 'quiz'
  | 'questions'
  | 'stats'
  | 'personal'
  | 'library'
  | 'history'
  | 'settings';

export type ProcessingStatus =
  | 'waiting'
  | 'uploading'
  | 'processing'
  | 'extracting'
  | 'ocr_processing'
  | 'completed'
  | 'failed';

export type OcrStatus =
  | 'not_needed'
  | 'pending'
  | 'processing'
  | 'completed'
  | 'partial'
  | 'failed';

export interface DocumentPageItem {
  pageNumber: number;
  contentText: string;
  ocrUsed: boolean;
  ocrStatus: OcrStatus;
  hasArabic: boolean;
  direction: 'ltr' | 'rtl';
  unreadableCount: number;
  extractionMethod: 'pdf_text' | 'ocr_gemini' | 'docx' | 'pptx' | 'txt' | 'manual';
  sectionTitle?: string;
  headings: Array<{ title: string; level: 1 | 2 | 3 | 4 }>;
  charCount: number;
  detectedLanguages?: string[];
}

export interface DocumentChapterItem {
  id: string;
  title: string;
  level: 1 | 2 | 3 | 4;
  pageNumber: number;
  orderIndex: number;
}

export interface DocumentChunkItem {
  id: string;
  documentId: string;
  documentTitle: string;
  chunkIndex: number;
  pageStart: number;
  pageEnd: number;
  chapterTitle?: string;
  contentText: string;
  hasArabic: boolean;
  charCount: number;
}

export type SupportedLanguage = 'id' | 'en' | 'ar';
export type ThemeMode = 'dark' | 'light';
export type DocumentFileType = 'PDF' | 'DOCX' | 'PPTX' | 'TXT' | 'JPG' | 'PNG';

export type DocumentCategory =
  | 'Kitab Klasik'
  | 'Tafsir & Hadits'
  | 'Fiqih & Ushul'
  | 'Bahasa Arab'
  | 'Sains & Teknologi'
  | 'Umum';

export interface LibraryFolder {
  id: string;
  name: string;
  createdAt: string;
}

export interface DocumentAnalysis {
  summary: string;
  deepAnalysis: string;
  keyPoints: string[];
  importantTerms: { term: string; definition: string }[];
  conclusion: string;
  updatedAt: string;
}

export interface StudyDocument {
  id: string;
  title: string;
  fileName: string;
  fileType: DocumentFileType;
  fileSizeBytes: number;
  category: DocumentCategory;
  folderId: string | null;
  uploadedAt: string;
  lastOpenedAt?: string;
  progress: number; // 0 - 100
  pagesOrItems?: number;
  isSample?: boolean;
  previewText?: string;
  previewDataUrl?: string;
  analysisStatus: 'belum_dianalisis' | 'pratinjau_contoh' | 'catatan_pribadi' | 'dianalisis_ai';
  analysis?: DocumentAnalysis;
  processingStatus?: ProcessingStatus;
  ocrStatus?: OcrStatus;
  totalPages?: number;
  processedPages?: number;
  progressPercent?: number;
  totalChunks?: number;
  chapterCount?: number;
  ocrPagesCount?: number;
  errorMessage?: string | null;
  detectedLanguages?: string[];
  hasArabic?: boolean;
  storageKey?: string;
  mimeType?: string;
  sha256?: string;
}

export interface SummaryNote {
  id: string;
  documentId: string | null;
  title: string;
  subject: string;
  content: string;
  keyTakeaways: string[];
  updatedAt: string;
  isSample?: boolean;
}

export type ChatDocScope = 'single' | 'multi' | 'library' | 'general';
export type ChatResponseMode = 'simple' | 'academic' | 'detailed' | 'teacher' | 'exam';
export type SmartChatTool =
  | 'explain'
  | 'summarize'
  | 'examples'
  | 'simpler'
  | 'deeper'
  | 'compare'
  | 'questions'
  | 'references';

export interface ChatSourceCitation {
  citationKey: string;
  docId: string;
  documentTitle: string;
  chunkId: string;
  pageStart: number;
  pageEnd: number;
  chapterTitle?: string;
  excerpt: string;
  score: number;
  hasArabic: boolean;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system_notice';
  content: string;
  timestamp: string;
  mode?: ChatResponseMode;
  smartTool?: SmartChatTool | null;
  documentScope?: ChatDocScope;
  documentIds?: string[];
  sources?: ChatSourceCitation[];
  notFoundInSource?: boolean;
  retrievalMethod?: 'hybrid_vector' | 'lexical_fallback' | 'none';
  model?: string;
}

export interface ChatThread {
  id: string;
  title: string;
  documentId: string | null;
  scope?: ChatDocScope;
  documentIds?: string[];
  responseMode?: ChatResponseMode;
  messages: ChatMessage[];
  updatedAt: string;
}

export interface ChatThreadSummary {
  id: string;
  title: string;
  scope: ChatDocScope;
  documentIds: string[];
  responseMode: ChatResponseMode;
  messageCount: number;
  userMessageCount: number;
  lastMessagePreview: string;
  createdAt: string;
  updatedAt: string;
}

export interface VectorDocStatus {
  docId: string;
  title: string;
  totalChunks: number;
  indexedChunks: number;
  model: string;
  ready: boolean;
  updatedAt: string | null;
}

export interface ArabicWordItem {
  arabic: string;
  plain: string;
  transliteration: string;
  meaning: string;
  pos: string; // isim / fi'il / harf
  root: string;
  irab: string;
}

export interface ArabicStudyEntry {
  id: string;
  title: string;
  source: string;
  withHarakat: string;
  withoutHarakat: string;
  sentenceTranslation: string;
  paragraphTranslation: string;
  nahwuNotes: string;
  sharafNotes: string;
  irabSummary: string;
  syarahKitab: string;
  words: ArabicWordItem[];
  savedAt: string;
  isSample?: boolean;
}

export interface MindMapNode {
  id: string;
  parentId: string | null;
  title: string;
  description: string;
  category?: string;
}

export interface FlashcardItem {
  id: string;
  deck: string;
  front: string;
  back: string;
  arabicHint?: string;
  mastery: 'baru' | 'ulangi' | 'lumayan' | 'hafal';
  lastReviewedAt?: string;
  isSample?: boolean;
}

export interface QuizQuestion {
  id: string;
  mode: 'quiz' | 'exam';
  topic: string;
  question: string;
  arabicText?: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  isSample?: boolean;
}

export interface QuizAttempt {
  id: string;
  mode: 'quiz' | 'exam';
  topic: string;
  score: number;
  total: number;
  durationSeconds: number;
  completedAt: string;
}

export type ActivityType =
  | 'upload'
  | 'baca'
  | 'catatan'
  | 'chat'
  | 'arab'
  | 'mindmap'
  | 'flashcard'
  | 'quiz'
  | 'perpustakaan'
  | 'pengaturan';

export interface ActivityRecord {
  id: string;
  type: ActivityType;
  title: string;
  description: string;
  timestamp: string;
}

export interface UserSettings {
  name: string;
  role: string;
  email: string;
  bio: string;
  language: SupportedLanguage;
  theme: ThemeMode;
  dailyGoalMinutes: number;
  notifications: {
    studyReminder: boolean;
    weeklySummary: boolean;
    soundEffects: boolean;
  };
}

export interface AppState {
  documents: StudyDocument[];
  folders: LibraryFolder[];
  summaries: SummaryNote[];
  chatThreads: ChatThread[];
  arabicEntries: ArabicStudyEntry[];
  mindMapNodes: MindMapNode[];
  flashcards: FlashcardItem[];
  questions: QuizQuestion[];
  quizAttempts: QuizAttempt[];
  activities: ActivityRecord[];
  settings: UserSettings;
}

// ---- Stage 4 AI Material Analyzer & Smart Summary Engine ----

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

export interface ArabicIslamicAnalysis {
  isArabicOrIslamic: boolean;
  keyArabicTerms: Array<{
    arabic: string;
    transliteration: string;
    meaning: string;
    explanation: string;
    pageStart: number;
    pageEnd: number;
  }>;
  versesAndHadiths: QuoteOrEvidenceItem[];
  scholarOpinions: Array<{
    scholar: string;
    opinion: string;
    pageStart: number;
    pageEnd: number;
    isExternalNote?: boolean;
  }>;
  discussionStructure: string;
  interTopicRelations: string;
  bilingualPassages: Array<{
    arabicOriginal: string;
    indonesianExplanation: string;
    pageStart: number;
    pageEnd: number;
  }>;
  externalNotesDisclaimer: string;
}

export interface DeepExplanationLevels {
  easy: string;
  medium: string;
  deep: string;
  analogies: string[];
  pageRefs: number[];
}

export interface FullAiAnalysis {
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
  bookSummary: {
    overview: string;
    purpose: string;
    mainThemes: string[];
    coreTopics: string[];
    chapterRelations: string;
    thoughtStructure: string;
    conclusion: string;
    sourcePagesSummary: string;
  } | null;
  chapterSummaries: ChapterSummaryItem[];
  keyPointExtractor: {
    keyPoints: CitedPointItem[];
    definitions: CitedTermItem[];
    academicTerms: CitedTermItem[];
    coreConcepts: CitedConceptItem[];
    quotesAndEvidence: QuoteOrEvidenceItem[];
    figuresAndEvents: FigureOrEventItem[];
    authorArguments: AuthorArgumentItem[];
    conclusions: CitedPointItem[];
  } | null;
  deepExplanation: DeepExplanationLevels | null;
  arabicAnalysis: ArabicIslamicAnalysis | null;
  studyReport: {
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
  } | null;
  externalKnowledgeNote: string;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface AnalysisInteractionItem {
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

// ---- Stage 6 Live AI Tutor — Real-Time Voice Learning Experience ----

export type TutorTeachingMode =
  | 'explain'
  | 'discussion'
  | 'question'
  | 'exam'
  | 'socratic'
  | 'revision';

export type TutorVoiceName = 'Charon' | 'Zephyr' | 'Kore' | 'Puck';

export type TutorSessionStatus = 'active' | 'ended' | 'evaluated';

export interface TutorTranscriptTurn {
  id: string;
  role: 'user' | 'professor';
  text: string;
  timestamp: string;
  interrupted?: boolean;
  citations?: ChatSourceCitation[];
}

export interface TutorEvaluationResult {
  evaluatedAt: string;
  model: string;
  hasSufficientData: boolean;
  masteryScore: number | null;
  understandingLevel: 'Pemula' | 'Dasar' | 'Menengah' | 'Baik' | 'Sangat Baik' | 'Belum Cukup Data';
  summary: string;
  strengths: string[];
  correctAnswers: string[];
  misconceptions: string[];
  conceptsToReview: string[];
  nextRecommendations: string[];
  rationale: string;
}

export interface TutorSessionRecord {
  id: string;
  uid?: string;
  title: string;
  topic: string;
  mode: TutorTeachingMode;
  language: SupportedLanguage;
  voiceName: TutorVoiceName;
  documentIds: string[];
  documentTitles: string[];
  focusChapter?: string | null;
  focusPage?: number | null;
  status: TutorSessionStatus;
  startedAt: string;
  endedAt: string | null;
  durationSeconds: number;
  interruptionCount: number;
  turns: TutorTranscriptTurn[];
  citations: ChatSourceCitation[];
  evaluation: TutorEvaluationResult | null;
  updatedAt: string;
}

export interface TutorSessionSummary {
  id: string;
  title: string;
  topic: string;
  mode: TutorTeachingMode;
  language: SupportedLanguage;
  voiceName: TutorVoiceName;
  documentIds: string[];
  documentTitles: string[];
  status: TutorSessionStatus;
  startedAt: string;
  endedAt: string | null;
  durationSeconds: number;
  turnCount: number;
  masteryScore: number | null;
  understandingLevel: string | null;
  updatedAt: string;
}

export interface TutorMetaResponse {
  liveConfigured: boolean;
  model: string;
  transport: string;
  inputSampleRate: number;
  outputSampleRate: number;
  modes: Record<TutorTeachingMode, { label: string; shortDesc: string }>;
  voices: Array<{ id: TutorVoiceName; label: string; desc: string }>;
}

// ---- Stage 7 Arabic Academic Assistant ----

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
  wordType: string;
  root: string;
  form: string;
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
  category: string;
  arabicPhrase: string;
  explanation: string;
  ruleApplied: string;
}

export interface ArabicIrabItem {
  word: string;
  positionArabic: string;
  statusArabic: string;
  signArabic: string;
  positionIndo: string;
  statusIndo: string;
  signIndo: string;
  reason: string;
  amilFactor: string;
  relation: string;
}

export interface ArabicAnalysisRecord {
  id: string;
  uid?: string;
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

export interface ArabicAnalysisSummary {
  id: string;
  title: string;
  originalPreview: string;
  sourceTitle: string | null;
  pageNumber: number | null;
  wordCount: number;
  hasOriginalHarakat: boolean;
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
  dhamir: string;
  label: string;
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
  uid?: string;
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

// ---- Stage 8 AI Learning Tools ----

export type MindMapNodeColor =
  | 'indigo'
  | 'violet'
  | 'blue'
  | 'emerald'
  | 'amber'
  | 'rose'
  | 'cyan';

export interface SmartMindMapNode {
  id: string;
  parentId: string | null;
  title: string;
  description: string;
  color: MindMapNodeColor;
  collapsed?: boolean;
  chapterTitle?: string;
  pageRef?: number | null;
  isArabic?: boolean;
}

export interface MindMapCrossLink {
  id: string;
  fromId: string;
  toId: string;
  label: string;
}

export interface MindMapCollection {
  id: string;
  uid?: string;
  title: string;
  folder: string;
  docId: string | null;
  documentTitle: string | null;
  chapterFilter: string | null;
  summary: string;
  nodes: SmartMindMapNode[];
  crossLinks: MindMapCrossLink[];
  model: string;
  createdAt: string;
  updatedAt: string;
}

export interface MindMapCollectionSummary {
  id: string;
  title: string;
  folder: string;
  docId: string | null;
  documentTitle: string | null;
  nodeCount: number;
  createdAt: string;
  updatedAt: string;
}

export type FlashcardType =
  | 'qa'
  | 'definition'
  | 'academic_term'
  | 'arabic_vocab'
  | 'mufradat'
  | 'nahwu'
  | 'sharaf'
  | 'concept'
  | 'figure_event';

export type Sm2Rating = 'again' | 'hard' | 'good' | 'easy';

export interface Sm2State {
  repetition: number;
  intervalDays: number;
  easeFactor: number;
  lapses: number;
  dueDate: string;
  lastReviewedAt: string | null;
  lastRating: Sm2Rating | null;
  status: 'new' | 'learning' | 'review' | 'mastered';
}

export interface SpacedFlashcard {
  id: string;
  uid?: string;
  deck: string;
  folder: string;
  cardType: FlashcardType;
  front: string;
  back: string;
  explanation?: string;
  arabicText?: string;
  docId?: string | null;
  documentTitle?: string | null;
  pageRef?: number | null;
  sm2: Sm2State;
  isDueToday?: boolean;
  isOverdue?: boolean;
  previewIntervals?: Record<Sm2Rating, number>;
  createdAt: string;
  updatedAt: string;
}

export type QuizQuestionType =
  | 'multiple_choice'
  | 'true_false'
  | 'short_answer'
  | 'matching'
  | 'open_ended'
  | 'case_study';

export type QuizDifficulty = 'easy' | 'medium' | 'hard' | 'expert';

export type ArabicLearningFocus =
  | 'none'
  | 'arabic_tasrif'
  | 'arabic_irab'
  | 'arabic_nahwu'
  | 'arabic_sharaf'
  | 'arabic_translate'
  | 'arabic_kitab'
  | 'arabic_definition';

export interface MatchingPair {
  left: string;
  right: string;
}

export interface LearningQuizQuestion {
  id: string;
  type: QuizQuestionType;
  difficulty: QuizDifficulty;
  topic: string;
  question: string;
  arabicText?: string;
  options?: string[];
  correctIndex?: number;
  expectedAnswer: string;
  matchingPairs?: MatchingPair[];
  rubric?: string[];
  explanation: string;
  pageRef?: number | null;
  chapterTitle?: string;
}

export interface QuizCollection {
  id: string;
  uid?: string;
  title: string;
  folder: string;
  kind: 'quiz' | 'exam';
  docId: string | null;
  documentTitle: string | null;
  chapterFilter: string | null;
  difficulty: QuizDifficulty;
  arabicFocus: ArabicLearningFocus;
  durationMinutes: number;
  questions: LearningQuizQuestion[];
  model: string;
  createdAt: string;
  updatedAt: string;
}

export interface QuizCollectionSummary {
  id: string;
  title: string;
  folder: string;
  kind: 'quiz' | 'exam';
  documentTitle: string | null;
  difficulty: QuizDifficulty;
  questionCount: number;
  durationMinutes: number;
  createdAt: string;
  updatedAt: string;
}

export type ExamMode = 'practice' | 'exam' | 'timed_exam' | 'oral_exam';

export interface UserQuestionAnswer {
  selectedIndex?: number;
  textAnswer?: string;
  matchingMap?: Record<string, string>;
}

export interface GradedQuestionDetail {
  questionId: string;
  isCorrect: boolean;
  score: number;
  maxScore: number;
  feedback: string;
  rubricBreakdown?: Array<{ criterion: string; score: number; note: string }>;
}

export interface ExamAttemptResult {
  id: string;
  uid?: string;
  collectionId: string;
  collectionTitle: string;
  kind: 'quiz' | 'exam';
  examMode: ExamMode;
  docId: string | null;
  difficulty: QuizDifficulty;
  answers: Record<string, UserQuestionAnswer>;
  finalScorePercent: number;
  correctCount: number;
  wrongCount: number;
  totalQuestions: number;
  durationSeconds: number;
  gradedDetails: GradedQuestionDetail[];
  weakTopics: string[];
  unmasteredConcepts: string[];
  studyRecommendations: string[];
  overallSummary: string;
  gradingModel: string;
  completedAt: string;
}

export interface ExamDraftSession {
  collectionId: string;
  examMode: ExamMode;
  questionOrder: string[];
  answers: Record<string, UserQuestionAnswer>;
  elapsedSeconds: number;
  remainingSeconds: number;
  updatedAt: string;
}

export type StudyQuestionCategory =
  | 'comprehension'
  | 'analysis'
  | 'critical'
  | 'discussion'
  | 'memorization'
  | 'exam_prep';

export interface GeneratedStudyQuestion {
  id: string;
  category: StudyQuestionCategory;
  question: string;
  arabicExcerpt?: string;
  hint: string;
  suggestedAnswerOutline: string;
  pageRef: number | null;
  chapterTitle?: string;
}

export interface QuestionBankSet {
  id: string;
  uid?: string;
  title: string;
  folder: string;
  docId: string | null;
  documentTitle: string | null;
  chapterFilter: string | null;
  categories: StudyQuestionCategory[];
  questions: GeneratedStudyQuestion[];
  model: string;
  createdAt: string;
  updatedAt: string;
}

export interface QuestionBankSetSummary {
  id: string;
  title: string;
  folder: string;
  documentTitle: string | null;
  questionCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface LearningDashboardStats {
  totalFlashcards: number;
  masteredCards: number;
  dueTodayCards: number;
  overdueCards: number;
  learningCards: number;
  newCards: number;
  totalMindMaps: number;
  totalQuizCollections: number;
  totalQuestionSets: number;
  totalAttempts: number;
  averageScorePercent: number;
  totalStudySeconds: number;
  totalReviewsCount: number;
  scoreHistory: Array<{
    id: string;
    title: string;
    scorePercent: number;
    kind: 'quiz' | 'exam';
    completedAt: string;
  }>;
  weakTopics: Array<{ topic: string; count: number }>;
  upcomingSchedule: Array<{ label: string; count: number }>;
}

// ---- Stage 9 Personal Learning System ----

export type SkillLevel = 'beginner' | 'intermediate' | 'advanced';
export type PreferredStudyTime = 'morning' | 'afternoon' | 'evening' | 'night';
export type LearningStyle = 'visual' | 'reading' | 'auditory' | 'practice' | 'mixed';
export type CalendarEventType = 'study' | 'review' | 'quiz' | 'exam' | 'deadline' | 'reading';
export type EventPriority = 'low' | 'medium' | 'high';

export interface PersonalLearningProfile {
  uid?: string;
  subjects: string[];
  targetGoals: string;
  skillLevel: SkillLevel;
  dailyStudyMinutes: number;
  weeklyTargetSessions: number;
  preferredTime: PreferredStudyTime;
  learningStyle: LearningStyle;
  weakFocusNotes: string;
  updatedAt: string;
}

export interface StudyGoal {
  id: string;
  title: string;
  subject: string;
  description: string;
  targetValue: number;
  currentValue: number;
  unit: string;
  deadline: string;
  status: 'active' | 'completed';
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StudyCalendarEvent {
  id: string;
  title: string;
  subject: string;
  type: CalendarEventType;
  date: string;
  startTime: string;
  durationMinutes: number;
  priority: EventPriority;
  completed: boolean;
  reminderMinutes: number;
  docId: string | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface StudySessionLog {
  id: string;
  subject: string;
  topic: string;
  durationMinutes: number;
  source: 'manual' | 'quiz' | 'tutor' | 'review' | 'reading';
  date: string;
  createdAt: string;
}

export interface StudyPlanBlock {
  dayLabel: string;
  timeSlot: string;
  subject: string;
  topic: string;
  activityType: CalendarEventType;
  durationMinutes: number;
  priority: EventPriority;
  notes: string;
}

export interface StudyPlanResult {
  id: string;
  summary: string;
  dailyPlan: StudyPlanBlock[];
  weeklyPlan: StudyPlanBlock[];
  monthlyPlan: Array<{ week: string; focus: string; milestone: string; reviewTask: string }>;
  adaptiveAdjustments: string[];
  reviewSchedule: string[];
  model: string;
  createdAt: string;
}

export interface LearningPathStage {
  order: number;
  title: string;
  description: string;
  prerequisites: string[];
  difficulty: 'easy' | 'medium' | 'hard' | 'expert';
  targetOutcome: string;
  estimatedMinutes: number;
  evaluationChecklist: string[];
  completed: boolean;
  docId?: string | null;
}

export interface LearningPathResult {
  id: string;
  title: string;
  subject: string;
  currentLevel: SkillLevel;
  targetLevel: string;
  rationale: string;
  stages: LearningPathStage[];
  model: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdaptiveTopicItem {
  topic: string;
  status: 'weak' | 'developing' | 'mastered';
  evidence: string;
  recommendedAction: string;
  simpleExplanation: string;
  example: string;
  extraPractice: string;
  nextChallenge: string;
}

export interface WeaknessReport {
  generatedAt: string;
  model: string;
  sourceSignalsCount: number;
  rawWeakTopics: Array<{ topic: string; reason: string; count: number }>;
  rawMasteredTopics: Array<{ topic: string; reason: string }>;
  adaptiveRecommendations: AdaptiveTopicItem[];
  summary: string;
  hasSufficientData: boolean;
}

export interface AchievementItem {
  id: string;
  title: string;
  description: string;
  unlocked: boolean;
  progressLabel: string;
}

export interface HabitSummary {
  currentStreakDays: number;
  longestStreakDays: number;
  totalStudyMinutes: number;
  totalSessions: number;
  todayStudyMinutes: number;
  dailyTargetMinutes: number;
  weekSessions: number;
  weeklyTargetSessions: number;
  consistencyPercent: number;
  last30Days: Array<{ date: string; minutes: number; count: number }>;
  achievements: AchievementItem[];
}

export interface DailyAssistantBrief {
  date: string;
  greeting: string;
  agendaSummary: string;
  goalReminders: string[];
  suggestedMaterial: string;
  suggestedDocId: string | null;
  dailyQuestion: string;
  dailyQuestionHint: string;
  dailyEvaluation: string;
  encouragement: string;
  dueFlashcardsCount: number;
  overdueFlashcardsCount: number;
  todayEventsCount: number;
  completedEventsCount: number;
  model: string;
  createdAt: string;
}

export interface PersonalAnalytics {
  totalStudyHours: number;
  totalDocuments: number;
  totalFlashcards: number;
  masteredFlashcards: number;
  dueFlashcards: number;
  totalAttempts: number;
  averageScorePercent: number;
  goalsTotal: number;
  goalsCompleted: number;
  goalsProgressPercent: number;
  arabicVocabCount: number;
  tutorSessionsCount: number;
  skillTimeline: Array<{ label: string; scorePercent: number; kind: string }>;
  studyBySource: Array<{ source: string; minutes: number }>;
  masteredTopics: string[];
  weakTopics: Array<{ topic: string; count: number }>;
}

export interface PersonalOverviewResponse {
  profile: PersonalLearningProfile;
  goals: StudyGoal[];
  events: StudyCalendarEvent[];
  plan: StudyPlanResult | null;
  learningPaths: LearningPathResult[];
  weaknessReport: WeaknessReport | null;
  dailyBrief: DailyAssistantBrief | null;
  habits: HabitSummary;
  analytics: PersonalAnalytics;
  recentLogs: StudySessionLog[];
}





