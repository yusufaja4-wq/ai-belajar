import { Suspense, lazy, useCallback, useRef, useState } from 'react';
import { sendEmailVerification } from 'firebase/auth';
import { GraduationCap, Mail, RefreshCw } from 'lucide-react';
import { Layout } from './components/Layout';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Toast, type ToastMessage } from './components/ui/Toast';
import { useFirebaseAppState } from './store/useFirebaseAppState';
import { AuthPage } from './pages/AuthPage';
import { DashboardPage } from './pages/DashboardPage';
import type { RouteId } from './types';

const LiveTutorPage = lazy(() => import('./pages/LiveTutorPage').then((m) => ({ default: m.LiveTutorPage })));
const UploadPage = lazy(() => import('./pages/UploadPage').then((m) => ({ default: m.UploadPage })));
const DocumentViewerPage = lazy(() => import('./pages/DocumentViewerPage').then((m) => ({ default: m.DocumentViewerPage })));
const AnalysisPage = lazy(() => import('./pages/AnalysisPage').then((m) => ({ default: m.AnalysisPage })));
const SummaryPage = lazy(() => import('./pages/SummaryPage').then((m) => ({ default: m.SummaryPage })));
const StudyChatPage = lazy(() => import('./pages/StudyChatPage').then((m) => ({ default: m.StudyChatPage })));
const ArabicAssistantPage = lazy(() => import('./pages/ArabicAssistantPage').then((m) => ({ default: m.ArabicAssistantPage })));
const MindMapPage = lazy(() => import('./pages/MindMapPage').then((m) => ({ default: m.MindMapPage })));
const FlashcardPage = lazy(() => import('./pages/FlashcardPage').then((m) => ({ default: m.FlashcardPage })));
const ReviewPage = lazy(() => import('./pages/ReviewPage').then((m) => ({ default: m.ReviewPage })));
const QuizExamPage = lazy(() => import('./pages/QuizExamPage').then((m) => ({ default: m.QuizExamPage })));
const QuestionGeneratorPage = lazy(() => import('./pages/QuestionGeneratorPage').then((m) => ({ default: m.QuestionGeneratorPage })));
const LearningStatsPage = lazy(() => import('./pages/LearningStatsPage').then((m) => ({ default: m.LearningStatsPage })));
const PersonalLearningPage = lazy(() => import('./pages/PersonalLearningPage').then((m) => ({ default: m.PersonalLearningPage })));
const LibraryPage = lazy(() => import('./pages/LibraryPage').then((m) => ({ default: m.LibraryPage })));
const HistoryPage = lazy(() => import('./pages/HistoryPage').then((m) => ({ default: m.HistoryPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));

function AppShell() {
  const {
    user,
    authReady,
    dataLoading,
    studyMaterialCount,
    state,
    refreshUser,
    logout,
    registerUploadedServerJob,
    retryDocumentProcessing,
    updateDocument,
    saveDocumentAnalysis,
    syncAiAnalysisResult,
    deleteDocument,
    addFolder,
    deleteFolder,
    upsertSummary,
    deleteSummary,
    addArabicEntry,
    deleteArabicEntry,
    addMindMapNode,
    updateMindMapNode,
    deleteMindMapNode,
    resetMindMap,
    addFlashcard,
    rateFlashcard,
    deleteFlashcard,
    addQuestion,
    recordQuizAttempt,
    clearActivities,
    updateSettings,
    logActivity,
  } = useFirebaseAppState();

  const [activeRoute, setActiveRoute] = useState<RouteId>('dashboard');
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [viewerInitialPage, setViewerInitialPage] = useState<number | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const notify = useCallback((type: ToastMessage['type'], text: string) => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast({ id: Date.now(), type, text });
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3800);
  }, []);

  const handleOpenDocument = useCallback(
    (docId: string, route: RouteId) => {
      setSelectedDocId(docId);
      const docItem = state.documents.find((d) => d.id === docId);
      void updateDocument(docId, { lastOpenedAt: new Date().toISOString() });
      if (docItem) {
        void logActivity('baca', `Membuka ${docItem.title}`, 'Meninjau materi di menu Analisis Materi.');
      }
      setActiveRoute(route);
    },
    [state.documents, updateDocument, logActivity]
  );

  const handleViewSource = useCallback(
    (docId: string, pageNumber: number) => {
      setSelectedDocId(docId);
      setViewerInitialPage(pageNumber);
      setActiveRoute('reader');
    },
    []
  );

  const handleToggleTheme = useCallback(() => {
    const next = state.settings.theme === 'dark' ? 'light' : 'dark';
    void updateSettings({ theme: next });
  }, [state.settings.theme, updateSettings]);

  const handleLogout = useCallback(async () => {
    await logout();
    setActiveRoute('dashboard');
    setSelectedDocId(null);
  }, [logout]);

  if (!authReady) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#09090C] text-zinc-300 gap-3">
        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-violet-600 to-blue-600 flex items-center justify-center text-white">
          <GraduationCap className="w-5 h-5" />
        </div>
        <p className="text-xs text-zinc-400">Menyiapkan sesi AI STUDY MASTER…</p>
      </div>
    );
  }

  if (!user) {
    return <AuthPage />;
  }

  const effectiveSelectedDocId = selectedDocId ?? state.documents[0]?.id ?? null;

  return (
    <Layout
      activeRoute={activeRoute}
      onNavigate={setActiveRoute}
      language={state.settings.language}
      theme={state.settings.theme}
      onToggleTheme={handleToggleTheme}
      userName={state.settings.name || user.displayName || 'Penuntut Ilmu'}
      userRole={state.settings.role}
      onLogout={() => void handleLogout()}
    >
      {!user.emailVerified && (
        <div
          role="status"
          className="mb-6 flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl border border-amber-300 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-200"
        >
          <span className="flex items-center gap-2">
            <Mail className="w-4 h-4 shrink-0" />
            <span>
              Email Anda belum terverifikasi. Verifikasi email diperlukan agar perubahan dapat disimpan ke database akun Anda.
            </span>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                await sendEmailVerification(user);
                notify('success', 'Tautan verifikasi email telah dikirim ulang.');
              }}
              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-medium whitespace-nowrap"
            >
              Kirim Ulang
            </button>
            <button
              type="button"
              onClick={() => void refreshUser()}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-amber-400/50 hover:bg-amber-500/10 font-medium whitespace-nowrap"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Cek Status</span>
            </button>
          </div>
        </div>
      )}

      {dataLoading ? (
        <div className="space-y-6 animate-pulse" aria-label="Memuat data akun">
          <div className="h-44 rounded-2xl bg-slate-200 dark:bg-white/[0.04]" />
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-24 rounded-xl bg-slate-200 dark:bg-white/[0.04]" />
            ))}
          </div>
          <div className="h-64 rounded-xl bg-slate-200 dark:bg-white/[0.04]" />
        </div>
      ) : (
        <Suspense
          fallback={
            <div className="space-y-4 animate-pulse py-4" aria-label="Memuat modul">
              <div className="h-10 w-56 rounded-lg bg-slate-200 dark:bg-white/[0.04]" />
              <div className="h-64 rounded-xl bg-slate-200 dark:bg-white/[0.04]" />
            </div>
          }
        >
          {activeRoute === 'dashboard' && (
            <DashboardPage
              state={state}
              studyMaterialCount={studyMaterialCount}
              onNavigate={setActiveRoute}
              onOpenDocument={handleOpenDocument}
            />
          )}

          {activeRoute === 'tutor' && (
            <LiveTutorPage
              defaultLanguage={state.settings.language}
              documents={state.documents}
              onViewSource={handleViewSource}
              onNotify={notify}
            />
          )}

          {activeRoute === 'upload' && (
            <UploadPage
              folders={state.folders}
              documents={state.documents}
              onRegisterUploadedJob={registerUploadedServerJob}
              onRetryDocument={retryDocumentProcessing}
              onUpdateDocument={updateDocument}
              onDeleteDocument={deleteDocument}
              onOpenDocument={handleOpenDocument}
              onNavigate={setActiveRoute}
              onNotify={notify}
            />
          )}

          {activeRoute === 'reader' && (
            <DocumentViewerPage
              uid={user.uid}
              documents={state.documents}
              selectedDocId={effectiveSelectedDocId}
              initialPage={viewerInitialPage}
              onClearInitialPage={() => setViewerInitialPage(null)}
              onSelectDoc={setSelectedDocId}
              onUpdateProgress={(docId, progress) => void updateDocument(docId, { progress })}
              onRetryDocument={retryDocumentProcessing}
              onNavigate={setActiveRoute}
              onNotify={notify}
            />
          )}

          {activeRoute === 'analysis' && (
            <AnalysisPage
              documents={state.documents}
              selectedDocId={effectiveSelectedDocId}
              onSelectDoc={setSelectedDocId}
              onSaveAnalysis={(docId, analysis) => void saveDocumentAnalysis(docId, analysis)}
              onSyncAiAnalysis={(docId, aiAna) => void syncAiAnalysisResult(docId, aiAna)}
              onSaveSummaryToLibrary={(note) => void upsertSummary(note, true)}
              onUpdateProgress={(docId, progress) => void updateDocument(docId, { progress })}
              onNavigate={setActiveRoute}
              onNotify={notify}
            />
          )}

          {activeRoute === 'summary' && (
            <SummaryPage
              summaries={state.summaries}
              documents={state.documents}
              onUpsert={(note, isNew) => void upsertSummary(note, isNew)}
              onDelete={(id) => void deleteSummary(id)}
              onOpenAnalyzer={() => setActiveRoute('analysis')}
              onNotify={notify}
            />
          )}

          {activeRoute === 'chat' && (
            <StudyChatPage
              documents={state.documents}
              onRegisterUploadedJob={registerUploadedServerJob}
              onViewSource={handleViewSource}
              onNotify={notify}
            />
          )}

          {activeRoute === 'arabic' && (
            <ArabicAssistantPage
              entries={state.arabicEntries}
              documents={state.documents}
              onAddEntry={(entry) => void addArabicEntry(entry)}
              onDeleteEntry={(id) => void deleteArabicEntry(id)}
              onAddFlashcard={(card) => void addFlashcard(card)}
              onViewSource={handleViewSource}
              onNotify={notify}
            />
          )}

          {activeRoute === 'mindmap' && (
            <MindMapPage
              nodes={state.mindMapNodes}
              documents={state.documents}
              onAddNode={(node) => void addMindMapNode(node)}
              onUpdateNode={(id, patch) => void updateMindMapNode(id, patch)}
              onDeleteNode={(id) => void deleteMindMapNode(id)}
              onReset={() => void resetMindMap()}
              onViewSource={handleViewSource}
              onNotify={notify}
            />
          )}

          {activeRoute === 'flashcard' && (
            <FlashcardPage
              cards={state.flashcards}
              documents={state.documents}
              onAddCard={(card) => void addFlashcard(card)}
              onRateCard={(id, mastery) => void rateFlashcard(id, mastery)}
              onDeleteCard={(id) => void deleteFlashcard(id)}
              onOpenReview={() => setActiveRoute('review')}
              onNotify={notify}
            />
          )}

          {activeRoute === 'review' && (
            <ReviewPage
              onOpenFlashcards={() => setActiveRoute('flashcard')}
              onNotify={notify}
            />
          )}

          {activeRoute === 'quiz' && (
            <QuizExamPage
              questions={state.questions}
              attempts={state.quizAttempts}
              documents={state.documents}
              onAddQuestion={(q) => void addQuestion(q)}
              onRecordAttempt={(att) => void recordQuizAttempt(att)}
              onViewSource={handleViewSource}
              onOpenTutor={() => setActiveRoute('tutor')}
              onNotify={notify}
            />
          )}

          {activeRoute === 'questions' && (
            <QuestionGeneratorPage
              documents={state.documents}
              onViewSource={handleViewSource}
              onNotify={notify}
            />
          )}

          {activeRoute === 'stats' && (
            <LearningStatsPage onNavigate={setActiveRoute} />
          )}

          {activeRoute === 'personal' && (
            <PersonalLearningPage
              documents={state.documents}
              onNavigate={setActiveRoute}
              onNotify={notify}
            />
          )}

          {activeRoute === 'library' && (
            <LibraryPage
              documents={state.documents}
              folders={state.folders}
              onAddFolder={(name) => void addFolder(name)}
              onDeleteFolder={(id) => void deleteFolder(id)}
              onUpdateDocument={(id, patch) => void updateDocument(id, patch)}
              onDeleteDocument={(id) => void deleteDocument(id)}
              onOpenDocument={handleOpenDocument}
              onNavigate={setActiveRoute}
              onNotify={notify}
            />
          )}

          {activeRoute === 'history' && (
            <HistoryPage
              activities={state.activities}
              quizAttempts={state.quizAttempts}
              onClearActivities={() => void clearActivities()}
              onNotify={notify}
            />
          )}

          {activeRoute === 'settings' && (
            <SettingsPage
              state={state}
              emailVerified={user.emailVerified}
              onUpdateSettings={(patch) => void updateSettings(patch)}
              onLogout={() => void handleLogout()}
              onNotify={notify}
            />
          )}
        </Suspense>
      )}

      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </Layout>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppShell />
    </ErrorBoundary>
  );
}
