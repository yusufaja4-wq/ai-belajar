export type SkillLevel = 'beginner' | 'intermediate' | 'advanced';
export type PreferredStudyTime = 'morning' | 'afternoon' | 'evening' | 'night';
export type LearningStyle = 'visual' | 'reading' | 'auditory' | 'practice' | 'mixed';
export type CalendarEventType = 'study' | 'review' | 'quiz' | 'exam' | 'deadline' | 'reading';
export type EventPriority = 'low' | 'medium' | 'high';

export interface PersonalLearningProfile {
  uid: string;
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
  uid: string;
  title: string;
  subject: string;
  description: string;
  targetValue: number;
  currentValue: number;
  unit: string;
  deadline: string; // YYYY-MM-DD
  status: 'active' | 'completed';
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StudyCalendarEvent {
  id: string;
  uid: string;
  title: string;
  subject: string;
  type: CalendarEventType;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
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
  uid: string;
  subject: string;
  topic: string;
  durationMinutes: number;
  source: 'manual' | 'quiz' | 'tutor' | 'review' | 'reading';
  date: string; // YYYY-MM-DD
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
  uid: string;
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
  uid: string;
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
  uid: string;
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
  uid: string;
  date: string; // YYYY-MM-DD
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
