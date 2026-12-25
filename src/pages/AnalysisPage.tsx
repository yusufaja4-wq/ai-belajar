import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Copy,
  Download,
  Edit3,
  FileSearch,
  FileText,
  Loader2,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { EmptyState } from '../components/ui/EmptyState';
import {
  ArabicIslamicTabView,
  DeepExplanationTabView,
  InteractiveTabView,
  KeyPointsTabView,
  StudyReportTabView,
  SummaryTabView,
} from '../components/analysis/AnalysisTabsContent';
import {
  deleteAnalysisInteractionItem,
  fetchDocumentAiAnalysis,
  fetchDocumentChapters,
  requestChapterAnalysis,
  requestInteractiveAnalysis,
  requestPageRangeSummary,
  startDocumentAiAnalysis,
} from '../lib/apiClient';
import { auth } from '../lib/firebase';
import { loadAiAnalysisSnapshot } from '../lib/firestoreService';
import {
  exportAnalysisToDocx,
  formatAnalysisAsText,
  printOrExportPdfReport,
} from '../utils/exportReport';
import { formatBytes } from '../utils/format';
import { createId } from '../store/useAppState';
import type {
  AnalysisInteractionItem,
  DocumentAnalysis,
  DocumentChapterItem,
  ExplanationDepth,
  FullAiAnalysis,
  InteractiveActionType,
  RouteId,
  StudyDocument,
  SummaryNote,
} from '../types';

type AnalyzerTab =
  | 'summary'
  | 'keypoints'
  | 'explanation'
  | 'arabic'
  | 'report'
  | 'interactive'
  | 'manual';

interface AnalysisPageProps {
  documents: StudyDocument[];
  selectedDocId: string | null;
  onSelectDoc: (id: string) => void;
  onSaveAnalysis: (docId: string, analysis: DocumentAnalysis) => void;
  onSyncAiAnalysis: (docId: string, aiAnalysis: FullAiAnalysis) => void;
  onSaveSummaryToLibrary: (note: SummaryNote) => void;
  onUpdateProgress: (docId: string, progress: number) => void;
  onNavigate: (route: RouteId) => void;
  onNotify: (type: 'success' | 'info', text: string) => void;
}

export function AnalysisPage({
  documents,
  selectedDocId,
  onSelectDoc,
  onSaveAnalysis,
  onSyncAiAnalysis,
  onSaveSummaryToLibrary,
  onUpdateProgress,
  onNavigate,
  onNotify,
}: AnalysisPageProps) {
  const activeDoc = documents.find((d) => d.id === selectedDocId) ?? documents[0] ?? null;

  const [activeTab, setActiveTab] = useState<AnalyzerTab>('summary');
  const [aiAnalysis, setAiAnalysis] = useState<FullAiAnalysis | null>(null);
  const [interactions, setInteractions] = useState<AnalysisInteractionItem[]>([]);
  const [chapters, setChapters] = useState<DocumentChapterItem[]>([]);
  const [loadingServer, setLoadingServer] = useState(false);
  const [aiAvailable, setAiAvailable] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [exportingDocx, setExportingDocx] = useState(false);

  // Manual notes editor (preserved from Stage 1–2)
  const [editingManual, setEditingManual] = useState(false);
  const [draftSummary, setDraftSummary] = useState('');
  const [draftDeep, setDraftDeep] = useState('');
  const [draftPoints, setDraftPoints] = useState<string[]>([]);
  const [draftTerms, setDraftTerms] = useState<{ term: string; definition: string }[]>([]);
  const [draftConclusion, setDraftConclusion] = useState('');
  const [newPoint, setNewPoint] = useState('');
  const [newTerm, setNewTerm] = useState('');
  const [newDef, setNewDef] = useState('');

  // Load Stage 4 analysis & Stage 3 chapters when active document changes
  const refreshAnalysis = useCallback(async (docId: string, showSpinner = false) => {
    if (showSpinner) setLoadingServer(true);
    try {
      const [anaRes, chRes] = await Promise.all([
        fetchDocumentAiAnalysis(docId).catch(() => null),
        fetchDocumentChapters(docId).catch(() => ({ chapters: [] as DocumentChapterItem[] })),
      ]);
      if (anaRes && anaRes.analysis) {
        setAiAnalysis(anaRes.analysis);
        setInteractions(anaRes.interactions);
        setAiAvailable(anaRes.aiAvailable);
      } else {
        setAiAvailable(anaRes?.aiAvailable ?? true);
        setInteractions(anaRes?.interactions ?? []);
        const user = auth.currentUser;
        const saved = user
          ? ((await loadAiAnalysisSnapshot(user.uid, docId)) as unknown as FullAiAnalysis | null)
          : null;
        setAiAnalysis(saved);
      }
      setChapters(chRes.chapters || []);
    } finally {
      if (showSpinner) setLoadingServer(false);
    }
  }, []);

  useEffect(() => {
    if (!activeDoc) return;
    setEditingManual(false);
    if (activeDoc.analysis) {
      setDraftSummary(activeDoc.analysis.summary);
      setDraftDeep(activeDoc.analysis.deepAnalysis);
      setDraftPoints(activeDoc.analysis.keyPoints);
      setDraftTerms(activeDoc.analysis.importantTerms);
      setDraftConclusion(activeDoc.analysis.conclusion);
    } else {
      setDraftSummary('');
      setDraftDeep('');
      setDraftPoints([]);
      setDraftTerms([]);
      setDraftConclusion('');
    }
    void refreshAnalysis(activeDoc.id, true);
  }, [activeDoc?.id, refreshAnalysis]);

  // Poll while full-book analysis job is actively running
  useEffect(() => {
    if (!activeDoc || !aiAnalysis) return;
    if (aiAnalysis.status !== 'waiting' && aiAnalysis.status !== 'running') return;

    let cancelled = false;
    const timer = window.setInterval(async () => {
      try {
        const res = await fetchDocumentAiAnalysis(activeDoc.id);
        if (cancelled) return;
        setAiAnalysis(res.analysis);
        setInteractions(res.interactions);
        if (res.analysis?.status === 'completed') {
          onSyncAiAnalysis(activeDoc.id, res.analysis);
          onNotify('success', `Analisis menyeluruh "${activeDoc.title}" selesai.`);
        } else if (res.analysis?.status === 'failed') {
          onNotify('info', res.analysis.errorMessage || 'Analisis AI gagal.');
        }
      } catch {
        // Retry next tick
      }
    }, 2200);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [activeDoc, aiAnalysis?.status, onSyncAiAnalysis, onNotify]);

  const handleStartAnalysis = async (forceRestart = false) => {
    if (!activeDoc) return;
    if (activeDoc.processingStatus !== 'completed') {
      onNotify(
        'info',
        'Selesaikan proses pembacaan/OCR dokumen pada menu Upload Materi terlebih dahulu.'
      );
      return;
    }
    setBusyAction('start');
    try {
      const meta = {
        title: activeDoc.title,
        fileName: activeDoc.fileName,
        fileType: activeDoc.fileType,
        category: activeDoc.category,
        totalPages: activeDoc.totalPages,
        hasArabic: activeDoc.hasArabic,
        detectedLanguages: activeDoc.detectedLanguages,
        previewText: activeDoc.previewText,
      };
      const res = await startDocumentAiAnalysis(activeDoc.id, forceRestart, meta);
      setAiAnalysis(res.analysis);
      if (res.analysis.status === 'completed') {
        onSyncAiAnalysis(activeDoc.id, res.analysis);
        onNotify('success', `Analisis menyeluruh "${activeDoc.title}" selesai.`);
      } else {
        onNotify(
          'success',
          forceRestart
            ? 'Analisis ulang seluruh dokumen dimulai.'
            : 'Analisis menyeluruh AI sedang berjalan di server.'
        );
      }
    } catch (err) {
      onNotify('info', err instanceof Error ? err.message : 'Gagal memulai analisis AI.');
    } finally {
      setBusyAction(null);
    }
  };

  const handlePageSummary = async (
    pageStart: number,
    pageEnd: number,
    depth: ExplanationDepth
  ) => {
    if (!activeDoc) return;
    setBusyAction('page_summary');
    try {
      const meta = {
        title: activeDoc.title,
        fileName: activeDoc.fileName,
        fileType: activeDoc.fileType,
        category: activeDoc.category,
        totalPages: activeDoc.totalPages,
        hasArabic: activeDoc.hasArabic,
        detectedLanguages: activeDoc.detectedLanguages,
        previewText: activeDoc.previewText,
      };
      const { interaction } = await requestPageRangeSummary(
        activeDoc.id,
        pageStart,
        pageEnd,
        depth,
        meta
      );
      setInteractions((prev) => [interaction, ...prev]);
      setActiveTab('interactive');
      onNotify('success', `Ringkasan halaman ${pageStart}–${pageEnd} selesai.`);
    } catch (err) {
      onNotify('info', err instanceof Error ? err.message : 'Gagal meringkas halaman.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleAnalyzeChapter = async (ch: DocumentChapterItem, idx: number) => {
    if (!activeDoc) return;
    const nextCh = chapters.find((c, i) => i > idx && c.pageNumber > ch.pageNumber);
    const total = Math.max(activeDoc.totalPages || 1, ch.pageNumber);
    const pageEnd = nextCh ? Math.max(ch.pageNumber, nextCh.pageNumber - 1) : total;
    setBusyAction(`chapter-${ch.id}`);
    try {
      const meta = {
        title: activeDoc.title,
        fileName: activeDoc.fileName,
        fileType: activeDoc.fileType,
        category: activeDoc.category,
        totalPages: activeDoc.totalPages,
        hasArabic: activeDoc.hasArabic,
        detectedLanguages: activeDoc.detectedLanguages,
        previewText: activeDoc.previewText,
      };
      const { interaction } = await requestChapterAnalysis(
        activeDoc.id,
        ch.title,
        ch.pageNumber,
        Math.min(pageEnd, ch.pageNumber + 20),
        'menengah',
        meta
      );
      setInteractions((prev) => [interaction, ...prev]);
      setActiveTab('interactive');
      onNotify('success', `Analisis bab "${ch.title}" selesai.`);
    } catch (err) {
      onNotify('info', err instanceof Error ? err.message : 'Gagal menganalisis bab.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleInteractive = async (payload: {
    action: InteractiveActionType;
    topic?: string;
    conceptA?: string;
    conceptB?: string;
    depth?: ExplanationDepth;
  }) => {
    if (!activeDoc) return;
    setBusyAction(payload.action);
    try {
      const meta = {
        title: activeDoc.title,
        fileName: activeDoc.fileName,
        fileType: activeDoc.fileType,
        category: activeDoc.category,
        totalPages: activeDoc.totalPages,
        hasArabic: activeDoc.hasArabic,
        detectedLanguages: activeDoc.detectedLanguages,
        previewText: activeDoc.previewText,
      };
      const { interaction } = await requestInteractiveAnalysis(activeDoc.id, payload, meta);
      setInteractions((prev) => [interaction, ...prev]);
      onNotify('success', 'Respons analisis interaktif tersimpan.');
    } catch (err) {
      onNotify('info', err instanceof Error ? err.message : 'Permintaan interaktif gagal.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteInteraction = async (id: string) => {
    if (!activeDoc) return;
    try {
      const res = await deleteAnalysisInteractionItem(activeDoc.id, id);
      setInteractions((prev) =>
        res.interactions.length > 0 ? res.interactions : prev.filter((item) => item.id !== id)
      );
      onNotify('success', 'Riwayat interaksi dihapus.');
    } catch {
      onNotify('info', 'Gagal menghapus interaksi.');
    }
  };

  const handleCopyAll = async () => {
    if (!aiAnalysis) return;
    try {
      await navigator.clipboard.writeText(formatAnalysisAsText(aiAnalysis));
      onNotify('success', 'Seluruh ringkasan & laporan berhasil disalin.');
    } catch {
      onNotify('info', 'Browser menolak akses clipboard.');
    }
  };

  const handleExportWord = async () => {
    if (!aiAnalysis) return;
    setExportingDocx(true);
    try {
      await exportAnalysisToDocx(aiAnalysis);
      onNotify('success', 'Laporan Word (.docx) berhasil diunduh.');
    } catch {
      onNotify('info', 'Gagal membuat dokumen Word.');
    } finally {
      setExportingDocx(false);
    }
  };

  const handleSaveToLibrary = () => {
    if (!activeDoc || !aiAnalysis?.bookSummary) return;
    const note: SummaryNote = {
      id: createId('sum'),
      documentId: activeDoc.id,
      title: `Ringkasan AI: ${activeDoc.title}`,
      subject: activeDoc.category,
      content: `${aiAnalysis.bookSummary.overview}\n\nTujuan: ${aiAnalysis.bookSummary.purpose}\n\nKesimpulan: ${aiAnalysis.bookSummary.conclusion}`,
      keyTakeaways: (aiAnalysis.keyPointExtractor?.keyPoints || [])
        .slice(0, 10)
        .map((k) => `${k.point} [hal. ${k.pageStart}${k.pageEnd > k.pageStart ? `–${k.pageEnd}` : ''}]`),
      updatedAt: new Date().toISOString(),
      isSample: false,
    };
    onSaveSummaryToLibrary(note);
    onNotify('success', 'Hasil analisis disimpan ke Ringkasan Pelajaran / Library.');
  };

  const handleSaveManual = () => {
    if (!activeDoc) return;
    onSaveAnalysis(activeDoc.id, {
      summary: draftSummary.trim() || 'Belum ada ringkasan.',
      deepAnalysis: draftDeep.trim() || 'Belum ada catatan analisis mendalam.',
      keyPoints: draftPoints.filter((p) => p.trim()),
      importantTerms: draftTerms.filter((t) => t.term.trim() && t.definition.trim()),
      conclusion: draftConclusion.trim() || 'Belum ada kesimpulan.',
      updatedAt: new Date().toISOString(),
    });
    setEditingManual(false);
    onNotify('success', 'Catatan manual berhasil disimpan.');
  };

  if (documents.length === 0) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100">
          AI Material Analyzer
        </h1>
        <EmptyState
          icon={FileSearch}
          title="Belum ada dokumen untuk dianalisis"
          description="Unggah buku, jurnal, slide, foto halaman, atau kitab Arab terlebih dahulu agar AI dapat membaca dan menganalisis seluruh isinya."
          action={
            <button
              type="button"
              onClick={() => onNavigate('upload')}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white"
            >
              Upload Materi
            </button>
          }
        />
      </div>
    );
  }

  const isRunning = aiAnalysis?.status === 'waiting' || aiAnalysis?.status === 'running';
  const hasCompletedAi = aiAnalysis?.status === 'completed';
  const readyForAi = activeDoc?.processingStatus === 'completed';
  const maxPages = Math.max(1, activeDoc?.totalPages || aiAnalysis?.totalPages || 1);

  const tabs: Array<{ id: AnalyzerTab; label: string }> = [
    { id: 'summary', label: 'Summary' },
    { id: 'keypoints', label: 'Key Points' },
    { id: 'explanation', label: 'Deep Explanation' },
    ...(aiAnalysis?.arabicAnalysis || activeDoc?.hasArabic
      ? [{ id: 'arabic' as const, label: 'Arab & Islam' }]
      : []),
    { id: 'report', label: 'Study Report' },
    { id: 'interactive', label: `Interaktif${interactions.length ? ` (${interactions.length})` : ''}` },
    { id: 'manual', label: 'Catatan Manual' },
  ];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100">
            AI Material Analyzer
          </h1>
          <p className="text-sm text-slate-600 dark:text-zinc-400 mt-1">
            Analisis menyeluruh lintas halaman, ringkasan bertingkat, ekstraksi poin bersitasi, dan laporan studi akademik.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isRunning || busyAction === 'start' || !readyForAi}
            onClick={() => void handleStartAnalysis(Boolean(hasCompletedAi))}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 disabled:opacity-50 text-white whitespace-nowrap"
          >
            {isRunning || busyAction === 'start' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : hasCompletedAi ? (
              <RefreshCw className="w-3.5 h-3.5" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>{hasCompletedAi ? 'Analisis Ulang' : 'Mulai Analisis AI'}</span>
          </button>

          {hasCompletedAi && aiAnalysis && (
            <>
              <button
                type="button"
                onClick={() => printOrExportPdfReport(aiAnalysis)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-white/[0.05] whitespace-nowrap"
                title="Export ringkasan ke PDF"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>PDF</span>
              </button>
              <button
                type="button"
                disabled={exportingDocx}
                onClick={() => void handleExportWord()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-white/[0.05] disabled:opacity-50 whitespace-nowrap"
                title="Export ke Word (.docx)"
              >
                {exportingDocx ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>Word</span>
              </button>
              <button
                type="button"
                onClick={() => void handleCopyAll()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-white/[0.05] whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Salin</span>
              </button>
              <button
                type="button"
                onClick={handleSaveToLibrary}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-white/[0.05] whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Simpan</span>
              </button>
              <button
                type="button"
                onClick={() => printOrExportPdfReport(aiAnalysis)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-white/[0.05] whitespace-nowrap"
                aria-label="Cetak laporan"
              >
                <Printer className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Live progress bar or honest status warnings */}
      {!aiAvailable && (
        <div className="rounded-xl border border-amber-300 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>Layanan AI server belum tersedia. Periksa konfigurasi server untuk mengaktifkan analisis otomatis.</span>
        </div>
      )}

      {!readyForAi && activeDoc && (
        <div className="rounded-xl border border-amber-300 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 text-xs text-amber-800 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Dokumen ini belum selesai diekstrak oleh mesin pembaca Tahap 3.</span>
          </span>
          <button
            type="button"
            onClick={() => onNavigate('upload')}
            className="underline font-medium"
          >
            Buka Upload Materi
          </button>
        </div>
      )}

      {isRunning && aiAnalysis && (
        <div className="rounded-xl border border-indigo-300 dark:border-indigo-500/30 bg-indigo-50/70 dark:bg-indigo-950/30 p-4 space-y-2">
          <div className="flex items-center justify-between gap-3 text-xs">
            <span className="flex items-center gap-2 font-medium text-indigo-800 dark:text-indigo-200">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>{aiAnalysis.currentStep}</span>
            </span>
            <span className="font-mono tabular-nums font-semibold text-indigo-700 dark:text-indigo-300">
              {aiAnalysis.progressPercent}%
            </span>
          </div>
          <div className="h-2 rounded-full bg-indigo-200/70 dark:bg-indigo-900/60 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-violet-600 to-blue-500 transition-all duration-300"
              style={{ width: `${Math.max(4, aiAnalysis.progressPercent)}%` }}
            />
          </div>
        </div>
      )}

      {aiAnalysis?.status === 'failed' && (
        <div className="rounded-xl border border-red-300 dark:border-red-500/30 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-xs text-red-700 dark:text-red-300 flex flex-wrap items-center justify-between gap-3">
          <span>{aiAnalysis.errorMessage || 'Analisis AI gagal diproses.'}</span>
          <button
            type="button"
            onClick={() => void handleStartAnalysis(false)}
            className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white font-medium whitespace-nowrap"
          >
            Lanjutkan / Retry
          </button>
        </div>
      )}

      {/* Main Responsive 3-Panel Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left panel: Document list + Chapter/Subchapter structure */}
        <aside className="lg:col-span-4 xl:col-span-3 space-y-4">
          {/* Document List */}
          <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219] overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-white/[0.06] flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                Daftar Dokumen ({documents.length})
              </h2>
            </div>
            <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 dark:divide-white/[0.05]">
              {documents.map((doc) => {
                const selected = doc.id === activeDoc?.id;
                return (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => onSelectDoc(doc.id)}
                    className={`w-full text-left px-4 py-3 transition-colors ${
                      selected
                        ? 'bg-indigo-50/90 dark:bg-indigo-500/15'
                        : 'hover:bg-slate-50 dark:hover:bg-white/[0.03]'
                    }`}
                  >
                    <p
                      className={`text-xs font-semibold truncate ${
                        selected ? 'text-indigo-700 dark:text-indigo-300' : 'text-slate-900 dark:text-zinc-100'
                      }`}
                    >
                      {doc.title}
                    </p>
                    <p className="text-[11px] font-mono text-slate-500 dark:text-zinc-400 mt-0.5 truncate">
                      {doc.fileType} · {doc.totalPages || '?'} hal. · {formatBytes(doc.fileSizeBytes)}
                      {doc.hasArabic ? ' · AR' : ''}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Chapter & Subchapter Structure */}
          {activeDoc && (
            <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                  Struktur Bab ({chapters.length})
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('reader')}
                  className="text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-1"
                >
                  <BookOpen className="w-3 h-3" />
                  <span>Reader</span>
                </button>
              </div>

              {chapters.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-zinc-500">
                  Struktur bab otomatis belum terdeteksi atau dokumen belum selesai diekstrak.
                </p>
              ) : (
                <div className="max-h-72 overflow-y-auto space-y-1">
                  {chapters.slice(0, 60).map((ch, idx) => (
                    <button
                      key={ch.id}
                      type="button"
                      disabled={!readyForAi || Boolean(busyAction)}
                      onClick={() => void handleAnalyzeChapter(ch, idx)}
                      className="w-full text-left rounded-lg px-2.5 py-2 hover:bg-indigo-50/70 dark:hover:bg-indigo-500/10 disabled:opacity-50 transition-colors flex items-center justify-between gap-2"
                      style={{ paddingLeft: `${Math.min(3, Math.max(0, ch.level - 1)) * 10 + 10}px` }}
                      title="Klik untuk menganalisis bab ini secara khusus"
                    >
                      <span className="text-xs text-slate-700 dark:text-zinc-200 truncate">
                        {busyAction === `chapter-${ch.id}` ? 'Menganalisis… ' : ''}
                        {ch.title}
                      </span>
                      <span className="text-[10px] font-mono tabular-nums text-slate-400 shrink-0">
                        p.{ch.pageNumber}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {/* Reading progress control */}
              <div className="pt-3 border-t border-slate-200 dark:border-white/[0.06]">
                <div className="flex items-center justify-between text-[11px] mb-1.5">
                  <label htmlFor="doc-progress-slider" className="text-slate-500 dark:text-zinc-400">
                    Progress Baca
                  </label>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-zinc-100">
                    {activeDoc.progress}%
                  </span>
                </div>
                <input
                  id="doc-progress-slider"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={activeDoc.progress}
                  onChange={(e) => onUpdateProgress(activeDoc.id, Number(e.target.value))}
                  className="w-full accent-indigo-600"
                />
              </div>
            </div>
          )}
        </aside>

        {/* Right panel: Analysis Workspace */}
        <section className="lg:col-span-8 xl:col-span-9 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219] overflow-hidden">
          {/* Tabs */}
          <div
            className="flex items-center gap-1 p-2 border-b border-slate-200 dark:border-white/[0.06] overflow-x-auto"
            role="tablist"
            aria-label="Bagian analisis materi"
          >
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === tab.id
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-zinc-400 dark:hover:text-zinc-100 dark:hover:bg-white/[0.05]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="p-5 sm:p-6 min-h-[420px]">
            {loadingServer ? (
              <div className="flex items-center justify-center py-20 text-xs text-slate-500 dark:text-zinc-400 gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />
                <span>Memuat hasil analisis dokumen…</span>
              </div>
            ) : activeTab === 'manual' ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
                    Catatan Analisis Pribadi
                  </h3>
                  {!editingManual ? (
                    <button
                      type="button"
                      onClick={() => setEditingManual(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-indigo-600 text-white"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>{activeDoc?.analysis ? 'Edit Catatan' : 'Tulis Catatan'}</span>
                    </button>
                  ) : (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingManual(false)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-zinc-700"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Batal</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleSaveManual}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg bg-indigo-600 text-white"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>Simpan</span>
                      </button>
                    </div>
                  )}
                </div>

                {editingManual ? (
                  <div className="space-y-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-500 dark:text-zinc-400 mb-1">Ringkasan</label>
                      <textarea rows={4} value={draftSummary} onChange={(e) => setDraftSummary(e.target.value)} className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#161923] p-3 text-sm" />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-500 dark:text-zinc-400 mb-1">Analisis Mendalam</label>
                      <textarea rows={4} value={draftDeep} onChange={(e) => setDraftDeep(e.target.value)} className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#161923] p-3 text-sm" />
                    </div>
                    <div className="space-y-2">
                      <label className="block text-xs font-medium text-slate-500 dark:text-zinc-400">Poin Penting</label>
                      <div className="flex gap-2">
                        <input value={newPoint} onChange={(e) => setNewPoint(e.target.value)} placeholder="Tambah poin..." className="flex-1 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#161923] px-3 py-1.5 text-sm" />
                        <button type="button" onClick={() => { if (newPoint.trim()) { setDraftPoints((p) => [...p, newPoint.trim()]); setNewPoint(''); } }} className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs inline-flex items-center gap-1"><Plus className="w-3 h-3" />Tambah</button>
                      </div>
                      {draftPoints.map((pt, i) => (
                        <div key={i} className="flex items-center justify-between text-xs p-2 rounded bg-slate-100 dark:bg-white/[0.04]">
                          <span>{pt}</span>
                          <button type="button" onClick={() => setDraftPoints((p) => p.filter((_, idx) => idx !== i))} aria-label="Hapus"><Trash2 className="w-3 h-3 text-red-500" /></button>
                        </div>
                      ))}
                    </div>
                    <div className="space-y-2">
                      <label className="block text-xs font-medium text-slate-500 dark:text-zinc-400">Istilah Penting</label>
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                        <input value={newTerm} onChange={(e) => setNewTerm(e.target.value)} placeholder="Istilah..." className="sm:col-span-4 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#161923] px-3 py-1.5 text-sm" />
                        <input value={newDef} onChange={(e) => setNewDef(e.target.value)} placeholder="Definisi..." className="sm:col-span-6 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#161923] px-3 py-1.5 text-sm" />
                        <button type="button" onClick={() => { if (newTerm.trim() && newDef.trim()) { setDraftTerms((t) => [...t, { term: newTerm.trim(), definition: newDef.trim() }]); setNewTerm(''); setNewDef(''); } }} className="sm:col-span-2 px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs">Tambah</button>
                      </div>
                      {draftTerms.map((t, i) => (
                        <div key={i} className="flex items-center justify-between text-xs p-2 rounded bg-slate-100 dark:bg-white/[0.04]">
                          <span><strong>{t.term}:</strong> {t.definition}</span>
                          <button type="button" onClick={() => setDraftTerms((x) => x.filter((_, idx) => idx !== i))} aria-label="Hapus"><Trash2 className="w-3 h-3 text-red-500" /></button>
                        </div>
                      ))}
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-500 dark:text-zinc-400 mb-1">Kesimpulan</label>
                      <textarea rows={3} value={draftConclusion} onChange={(e) => setDraftConclusion(e.target.value)} className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#161923] p-3 text-sm" />
                    </div>
                  </div>
                ) : activeDoc?.analysis ? (
                  <div className="space-y-4 text-sm text-slate-700 dark:text-zinc-300">
                    <div><h4 className="font-semibold text-slate-900 dark:text-zinc-100 mb-1">Ringkasan</h4><p>{activeDoc.analysis.summary}</p></div>
                    <div><h4 className="font-semibold text-slate-900 dark:text-zinc-100 mb-1">Analisis Mendalam</h4><p className="whitespace-pre-line">{activeDoc.analysis.deepAnalysis}</p></div>
                    <div><h4 className="font-semibold text-slate-900 dark:text-zinc-100 mb-1">Kesimpulan</h4><p>{activeDoc.analysis.conclusion}</p></div>
                  </div>
                ) : (
                  <p className="text-sm text-slate-500 dark:text-zinc-400">Belum ada catatan manual tersimpan.</p>
                )}
              </div>
            ) : activeTab === 'interactive' ? (
              <InteractiveTabView
                interactions={interactions}
                busyAction={busyAction}
                onRunAction={(payload) => void handleInteractive(payload)}
                onDeleteInteraction={(id) => void handleDeleteInteraction(id)}
                onJumpToReader={() => onNavigate('reader')}
              />
            ) : !hasCompletedAi || !aiAnalysis ? (
              <EmptyState
                icon={Sparkles}
                title={
                  isRunning
                    ? 'Analisis menyeluruh sedang berlangsung'
                    : 'Dokumen siap dianalisis secara menyeluruh oleh AI'
                }
                description={
                  isRunning
                    ? aiAnalysis?.currentStep || 'Memproses bagian dokumen...'
                    : 'Mesin AI akan membaca seluruh bagian buku (dari halaman awal hingga akhir), menyusun ringkasan per bab/subbab, mengekstrak poin bersitasi halaman, penjelasan 3 tingkat, analisis kitab Arab (jika ada), dan Study Report lengkap.'
                }
                action={
                  !isRunning ? (
                    <button
                      type="button"
                      disabled={!readyForAi || busyAction === 'start'}
                      onClick={() => void handleStartAnalysis(false)}
                      className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-medium rounded-lg bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 disabled:opacity-50 text-white"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Mulai Analisis AI</span>
                    </button>
                  ) : undefined
                }
              />
            ) : activeTab === 'summary' ? (
              <SummaryTabView
                analysis={aiAnalysis}
                maxPages={maxPages}
                busyAction={busyAction}
                onRequestPageSummary={(ps, pe, depth) => void handlePageSummary(ps, pe, depth)}
                onJumpToReader={() => onNavigate('reader')}
              />
            ) : activeTab === 'keypoints' ? (
              <KeyPointsTabView analysis={aiAnalysis} onJumpToReader={() => onNavigate('reader')} />
            ) : activeTab === 'explanation' ? (
              <DeepExplanationTabView analysis={aiAnalysis} onJumpToReader={() => onNavigate('reader')} />
            ) : activeTab === 'arabic' ? (
              <ArabicIslamicTabView analysis={aiAnalysis} onJumpToReader={() => onNavigate('reader')} />
            ) : (
              <StudyReportTabView analysis={aiAnalysis} />
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
