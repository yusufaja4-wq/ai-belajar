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
  uid: string;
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
  dueDate: string; // ISO string
  lastReviewedAt: string | null;
  lastRating: Sm2Rating | null;
  status: 'new' | 'learning' | 'review' | 'mastered';
}

export interface SpacedFlashcard {
  id: string;
  uid: string;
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
  options?: string[]; // multiple_choice / true_false
  correctIndex?: number; // multiple_choice / true_false
  expectedAnswer: string; // short_answer / open_ended / case_study / explanation anchor
  matchingPairs?: MatchingPair[]; // matching
  rubric?: string[]; // open_ended / case_study
  explanation: string;
  pageRef?: number | null;
  chapterTitle?: string;
}

export interface QuizCollection {
  id: string;
  uid: string;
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
  matchingMap?: Record<string, string>; // left -> right chosen
}

export interface GradedQuestionDetail {
  questionId: string;
  isCorrect: boolean;
  score: number; // 0..100
  maxScore: number; // always 100 normalized per question
  feedback: string;
  rubricBreakdown?: Array<{ criterion: string; score: number; note: string }>;
}

export interface ExamAttemptResult {
  id: string;
  uid: string;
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
  uid: string;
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
  uid: string;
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
