import { Router } from 'express';
import multer from 'multer';
import { ENV } from '../config/env.ts';
import { requireAuth } from '../middleware/auth.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';
import {
  getDashboardReadiness,
  getHealth,
  getMe,
  requestPasswordResetHint,
  validateDocumentPayload,
  validateProfilePayload,
  validateQuizResultPayload,
  validateStudyNotePayload,
  verifySession,
} from '../controllers/apiController.ts';
import {
  deleteDocument,
  getDocumentChapters,
  getDocumentChunks,
  getDocumentPages,
  getDocumentStatus,
  listDocuments,
  patchDocumentMeta,
  retryDocumentJob,
  streamOriginalFile,
  uploadDocuments,
} from '../controllers/documentController.ts';

import {
  createChapterAnalysis,
  createInteractiveAnalysis,
  createPageSummary,
  getDocumentAnalysis,
  removeAnalysisInteraction,
  startDocumentAnalysis,
} from '../controllers/analysisController.ts';
import {
  deleteChatThread,
  getChatThreadDetail,
  getChatThreads,
  getChatVectorStatus,
  patchChatThread,
  postCreateChatThread,
  postIndexDocumentVectors,
  postStreamChatMessage,
} from '../controllers/chatController.ts';
import {
  deleteTutorSession,
  getTutorMeta,
  getTutorSessionDetail,
  getTutorSessions,
  patchTutorSession,
  postEvaluateTutorSession,
} from '../controllers/tutorController.ts';
import {
  getArabicAnalyses,
  getArabicAnalysisDetail,
  getArabicVocabList,
  getReadingPracticeLogs,
  patchArabicAnalysisHarakat,
  patchArabicVocabFavorite,
  postAddArabicVocab,
  postAnalyzeArabicSharaf,
  postAnalyzeArabicText,
  postEvaluateReadingPractice,
  postExplainArabicWord,
  postGenerateArabicHarakat,
  postKitabSyarah,
  removeArabicAnalysis,
  removeArabicVocab,
} from '../controllers/arabicController.ts';
import {
  getFlashcards,
  getLearningStats,
  getMindMapDetail,
  getMindMaps,
  getQuestionSetDetail,
  getQuestionSets,
  getQuizAttemptDetail,
  getQuizAttempts,
  getQuizDetail,
  getQuizzes,
  patchFlashcard,
  patchMindMap,
  postCreateFlashcard,
  postGenerateFlashcards,
  postGenerateMindMap,
  postGenerateQuestionSet,
  postGenerateQuiz,
  postReviewFlashcard,
  postSubmitQuizAttempt,
  putSaveExamDraft,
  removeFlashcard,
  removeMindMap,
  removeQuestionSet,
  removeQuiz,
} from '../controllers/learningController.ts';
import {
  deleteCalendarEvent,
  deleteGoal,
  deleteLearningPath,
  getCalendarEvents,
  getGoals,
  getPersonalOverview,
  patchCalendarEvent,
  patchGoal,
  patchLearningPathStage,
  postApplyPlanToCalendar,
  postCalendarEvent,
  postGenerateLearningPath,
  postGenerateStudyPlan,
  postGoal,
  postRefreshDailyBrief,
  postRunWeaknessDetector,
  postStudySessionLog,
  putPersonalProfile,
} from '../controllers/personalController.ts';

const apiRouter = Router();

const generalLimiter = createRateLimiter(ENV.RATE_LIMIT_WINDOW_MS, ENV.RATE_LIMIT_MAX_REQUESTS);
const authLimiter = createRateLimiter(ENV.RATE_LIMIT_WINDOW_MS, ENV.AUTH_RATE_LIMIT_MAX);
const uploadRateLimiter = createRateLimiter(ENV.RATE_LIMIT_WINDOW_MS, 40);
const aiRateLimiter = createRateLimiter(ENV.RATE_LIMIT_WINDOW_MS, 25);

const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 50 * 1024 * 1024, // 50 MB per file
    files: 10,
    fields: 12,
  },
});

const audioUploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 12 * 1024 * 1024, // 12 MB audio clip
    files: 1,
    fields: 4,
  },
});

apiRouter.use(generalLimiter);

// Public health endpoint
apiRouter.get('/health', getHealth);

// Rate-limited public password-reset validation endpoint
apiRouter.post('/auth/password-reset-request', authLimiter, requestPasswordResetHint);

// Protected authentication & session endpoints
apiRouter.get('/auth/me', requireAuth, getMe);
apiRouter.post('/auth/session-verify', authLimiter, requireAuth, verifySession);

// Protected dashboard readiness metadata
apiRouter.get('/dashboard/readiness', requireAuth, getDashboardReadiness);

// Protected server-side input validation endpoints
apiRouter.post('/validation/document', requireAuth, validateDocumentPayload);
apiRouter.post('/validation/quiz-result', requireAuth, validateQuizResultPayload);
apiRouter.post('/validation/profile', requireAuth, validateProfilePayload);
apiRouter.post('/validation/study-note', requireAuth, validateStudyNotePayload);

// Protected Stage 3 Document Upload & Reading Engine endpoints
apiRouter.post(
  '/documents/upload',
  requireAuth,
  uploadRateLimiter,
  uploadMiddleware.array('files', 10),
  uploadDocuments
);
apiRouter.get('/documents', requireAuth, listDocuments);
apiRouter.get('/documents/:docId/status', requireAuth, getDocumentStatus);
apiRouter.get('/documents/:docId/pages', requireAuth, getDocumentPages);
apiRouter.get('/documents/:docId/chapters', requireAuth, getDocumentChapters);
apiRouter.get('/documents/:docId/chunks', requireAuth, getDocumentChunks);
apiRouter.get('/documents/:docId/file', requireAuth, streamOriginalFile);
apiRouter.patch('/documents/:docId', requireAuth, patchDocumentMeta);
apiRouter.post('/documents/:docId/retry', requireAuth, uploadRateLimiter, retryDocumentJob);
apiRouter.delete('/documents/:docId', requireAuth, deleteDocument);

// Protected Stage 4 AI Material Analyzer & Smart Summary Engine endpoints
apiRouter.get('/analysis/:docId', requireAuth, getDocumentAnalysis);
apiRouter.post('/analysis/:docId/start', requireAuth, aiRateLimiter, startDocumentAnalysis);
apiRouter.post('/analysis/:docId/page-summary', requireAuth, aiRateLimiter, createPageSummary);
apiRouter.post('/analysis/:docId/chapter', requireAuth, aiRateLimiter, createChapterAnalysis);
apiRouter.post('/analysis/:docId/interact', requireAuth, aiRateLimiter, createInteractiveAnalysis);
apiRouter.delete('/analysis/:docId/interactions/:interactionId', requireAuth, removeAnalysisInteraction);

// Protected Stage 5 AI Study Chat & Hybrid RAG Vector Engine endpoints
apiRouter.get('/chat/threads', requireAuth, getChatThreads);
apiRouter.post('/chat/threads', requireAuth, postCreateChatThread);
apiRouter.get('/chat/threads/:threadId', requireAuth, getChatThreadDetail);
apiRouter.patch('/chat/threads/:threadId', requireAuth, patchChatThread);
apiRouter.delete('/chat/threads/:threadId', requireAuth, deleteChatThread);
apiRouter.post('/chat/threads/:threadId/stream', requireAuth, aiRateLimiter, postStreamChatMessage);
apiRouter.get('/chat/vector-status', requireAuth, getChatVectorStatus);
apiRouter.post('/chat/documents/:docId/index', requireAuth, aiRateLimiter, postIndexDocumentVectors);

// Protected Stage 6 Live AI Tutor session & evaluation endpoints
apiRouter.get('/tutor/meta', requireAuth, getTutorMeta);
apiRouter.get('/tutor/sessions', requireAuth, getTutorSessions);
apiRouter.get('/tutor/sessions/:sessionId', requireAuth, getTutorSessionDetail);
apiRouter.patch('/tutor/sessions/:sessionId', requireAuth, patchTutorSession);
apiRouter.delete('/tutor/sessions/:sessionId', requireAuth, deleteTutorSession);
apiRouter.post('/tutor/sessions/:sessionId/evaluate', requireAuth, aiRateLimiter, postEvaluateTutorSession);

// Protected Stage 7 Arabic Academic Assistant endpoints
apiRouter.get('/arabic/analyses', requireAuth, getArabicAnalyses);
apiRouter.get('/arabic/analyses/:id', requireAuth, getArabicAnalysisDetail);
apiRouter.delete('/arabic/analyses/:id', requireAuth, removeArabicAnalysis);
apiRouter.patch('/arabic/analyses/:id/harakat', requireAuth, patchArabicAnalysisHarakat);
apiRouter.post('/arabic/analyze', requireAuth, aiRateLimiter, postAnalyzeArabicText);
apiRouter.post('/arabic/word-detail', requireAuth, aiRateLimiter, postExplainArabicWord);
apiRouter.post('/arabic/sharaf', requireAuth, aiRateLimiter, postAnalyzeArabicSharaf);
apiRouter.post('/arabic/harakat', requireAuth, aiRateLimiter, postGenerateArabicHarakat);
apiRouter.post('/arabic/syarah', requireAuth, aiRateLimiter, postKitabSyarah);
apiRouter.get('/arabic/vocab', requireAuth, getArabicVocabList);
apiRouter.post('/arabic/vocab', requireAuth, aiRateLimiter, postAddArabicVocab);
apiRouter.patch('/arabic/vocab/:id/favorite', requireAuth, patchArabicVocabFavorite);
apiRouter.delete('/arabic/vocab/:id', requireAuth, removeArabicVocab);
apiRouter.get('/arabic/reading-logs', requireAuth, getReadingPracticeLogs);
apiRouter.post(
  '/arabic/reading-practice',
  requireAuth,
  aiRateLimiter,
  audioUploadMiddleware.single('audio'),
  postEvaluateReadingPractice
);

// Protected Stage 8 AI Learning Tools endpoints
apiRouter.get('/learning/stats', requireAuth, getLearningStats);

apiRouter.get('/learning/mindmaps', requireAuth, getMindMaps);
apiRouter.get('/learning/mindmaps/:id', requireAuth, getMindMapDetail);
apiRouter.post('/learning/mindmaps/generate', requireAuth, aiRateLimiter, postGenerateMindMap);
apiRouter.patch('/learning/mindmaps/:id', requireAuth, patchMindMap);
apiRouter.delete('/learning/mindmaps/:id', requireAuth, removeMindMap);

apiRouter.get('/learning/flashcards', requireAuth, getFlashcards);
apiRouter.post('/learning/flashcards', requireAuth, postCreateFlashcard);
apiRouter.post('/learning/flashcards/generate', requireAuth, aiRateLimiter, postGenerateFlashcards);
apiRouter.patch('/learning/flashcards/:id', requireAuth, patchFlashcard);
apiRouter.post('/learning/flashcards/:id/review', requireAuth, postReviewFlashcard);
apiRouter.delete('/learning/flashcards/:id', requireAuth, removeFlashcard);

apiRouter.get('/learning/quizzes', requireAuth, getQuizzes);
apiRouter.get('/learning/quizzes/:id', requireAuth, getQuizDetail);
apiRouter.post('/learning/quizzes/generate', requireAuth, aiRateLimiter, postGenerateQuiz);
apiRouter.delete('/learning/quizzes/:id', requireAuth, removeQuiz);
apiRouter.put('/learning/quizzes/:id/draft', requireAuth, putSaveExamDraft);
apiRouter.post('/learning/quizzes/:id/submit', requireAuth, aiRateLimiter, postSubmitQuizAttempt);

apiRouter.get('/learning/attempts', requireAuth, getQuizAttempts);
apiRouter.get('/learning/attempts/:id', requireAuth, getQuizAttemptDetail);

apiRouter.get('/learning/questions', requireAuth, getQuestionSets);
apiRouter.get('/learning/questions/:id', requireAuth, getQuestionSetDetail);
apiRouter.post('/learning/questions/generate', requireAuth, aiRateLimiter, postGenerateQuestionSet);
apiRouter.delete('/learning/questions/:id', requireAuth, removeQuestionSet);

// Protected Stage 9 Personal Learning System endpoints
apiRouter.get('/personal/overview', requireAuth, getPersonalOverview);
apiRouter.put('/personal/profile', requireAuth, putPersonalProfile);

apiRouter.get('/personal/goals', requireAuth, getGoals);
apiRouter.post('/personal/goals', requireAuth, postGoal);
apiRouter.patch('/personal/goals/:id', requireAuth, patchGoal);
apiRouter.delete('/personal/goals/:id', requireAuth, deleteGoal);

apiRouter.get('/personal/events', requireAuth, getCalendarEvents);
apiRouter.post('/personal/events', requireAuth, postCalendarEvent);
apiRouter.patch('/personal/events/:id', requireAuth, patchCalendarEvent);
apiRouter.delete('/personal/events/:id', requireAuth, deleteCalendarEvent);

apiRouter.post('/personal/sessions', requireAuth, postStudySessionLog);

apiRouter.post('/personal/planner/generate', requireAuth, aiRateLimiter, postGenerateStudyPlan);
apiRouter.post('/personal/planner/apply-today', requireAuth, postApplyPlanToCalendar);

apiRouter.post('/personal/paths/generate', requireAuth, aiRateLimiter, postGenerateLearningPath);
apiRouter.patch('/personal/paths/:id/stages/:order', requireAuth, patchLearningPathStage);
apiRouter.delete('/personal/paths/:id', requireAuth, deleteLearningPath);

apiRouter.post('/personal/weakness/analyze', requireAuth, aiRateLimiter, postRunWeaknessDetector);
apiRouter.post('/personal/daily-brief', requireAuth, aiRateLimiter, postRefreshDailyBrief);

export { apiRouter };
