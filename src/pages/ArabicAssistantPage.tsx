import { useEffect, useMemo, useState } from 'react';
import {
  AlignRight,
  BookOpen,
  BookText,
  BookmarkPlus,
  ExternalLink,
  FileInput,
  History,
  Languages,
  Loader2,
  Mic,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { ASSET_PATHS } from '../data/initialData';
import { SafeImage } from '../components/ui/SafeImage';
import { ArabicSharafPanel } from '../components/arabic/ArabicSharafPanel';
import { ArabicHarakatPanel } from '../components/arabic/ArabicHarakatPanel';
import { ArabicSyarahPanel } from '../components/arabic/ArabicSyarahPanel';
import {
  ArabicReadingPracticePanel,
  ArabicVocabPanel,
} from '../components/arabic/ArabicVocabReadingPanel';
import {
  addArabicVocabApi,
  analyzeArabicTextApi,
  deleteArabicAnalysisApi,
  explainArabicWordApi,
  fetchArabicAnalyses,
  fetchArabicAnalysisDetail,
  fetchDocumentPages,
} from '../lib/apiClient';
import { formatDateTime } from '../utils/format';
import type {
  ArabicAnalysisRecord,
  ArabicAnalysisSummary,
  ArabicSourceRef,
  ArabicStudyEntry,
  ArabicWordAnalysis,
  ArabicWordDeepDive,
  FlashcardItem,
  StudyDocument,
} from '../types';

type ArabicTab =
  | 'analyzer'
  | 'words'
  | 'nahwu'
  | 'irab'
  | 'sharaf'
  | 'harakat'
  | 'syarah'
  | 'vocab'
  | 'reading';

const TABS: Array<{ id: ArabicTab; label: string }> = [
  { id: 'analyzer', label: 'Text Analyzer' },
  { id: 'words', label: 'Word Translation' },
  { id: 'nahwu', label: 'Nahwu' },
  { id: 'irab', label: "I'rab" },
  { id: 'sharaf', label: 'Sharaf' },
  { id: 'harakat', label: 'Harakat' },
  { id: 'syarah', label: 'Kitab Syarah' },
  { id: 'vocab', label: 'Vocabulary' },
  { id: 'reading', label: 'Reading Practice' },
];

const DEFAULT_SOURCE_REF: ArabicSourceRef = {
  docId: null,
  documentTitle: null,
  pageNumber: null,
  chapterTitle: null,
  isFromDocument: false,
};

interface ArabicAssistantPageProps {
  entries: ArabicStudyEntry[];
  documents: StudyDocument[];
  onAddEntry: (entry: ArabicStudyEntry) => void;
  onDeleteEntry: (id: string) => void;
  onAddFlashcard: (card: FlashcardItem) => void;
  onViewSource: (docId: string, pageNumber: number) => void;
  onNotify: (type: 'success' | 'info' | 'error', text: string) => void;
}

export function ArabicAssistantPage({
  entries,
  documents,
  onDeleteEntry,
  onAddFlashcard,
  onViewSource,
  onNotify,
}: ArabicAssistantPageProps) {
  const [activeTab, setActiveTab] = useState<ArabicTab>('analyzer');
  const [inputText, setInputText] = useState('');
  const [inputTitle, setInputTitle] = useState('');
  const [sourceRef, setSourceRef] = useState<ArabicSourceRef>(DEFAULT_SOURCE_REF);
  const [showHarakat, setShowHarakat] = useState(true);
  const [translationStyle, setTranslationStyle] = useState<'contextual' | 'literal' | 'academic' | 'easy'>('contextual');

  // Document importer
  const [importDocId, setImportDocId] = useState('');
  const [importPage, setImportPage] = useState('1');
  const [importing, setImporting] = useState(false);

  // Saved analyses & active AI result
  const [historyList, setHistoryList] = useState<ArabicAnalysisSummary[]>([]);
  const [activeAnalysis, setActiveAnalysis] = useState<ArabicAnalysisRecord | null>(null);
  const [analyzing, setAnalyzing] = useState(false);

  // Word deep dive
  const [selectedWord, setSelectedWord] = useState<ArabicWordAnalysis | null>(null);
  const [wordDetail, setWordDetail] = useState<ArabicWordDeepDive | null>(null);
  const [loadingWordDetail, setLoadingWordDetail] = useState(false);
  const [savingWord, setSavingWord] = useState(false);

  const readyDocs = useMemo(
    () => documents.filter((d) => !d.isSample && (!d.processingStatus || d.processingStatus === 'completed')),
    [documents]
  );

  const loadHistory = async () => {
    try {
      const res = await fetchArabicAnalyses();
      setHistoryList(res.analyses);
    } catch {
      // Non-blocking
    }
  };

  useEffect(() => {
    void loadHistory();
  }, []);

  const handleImportDocPage = async () => {
    if (!importDocId) return;
    const doc = readyDocs.find((d) => d.id === importDocId);
    const pageNum = Math.max(1, Number.parseInt(importPage, 10) || 1);
    setImporting(true);
    try {
      const res = await fetchDocumentPages(importDocId, pageNum, pageNum);
      const found = res.pages[0];
      if (!found || !found.contentText.trim()) {
        onNotify('info', `Halaman ${pageNum} kosong atau belum memiliki teks hasil ekstraksi.`);
        return;
      }
      setInputText(found.contentText.trim());
      setInputTitle(`${doc?.title ?? 'Kitab'} — Hal ${pageNum}`);
      setSourceRef({
        docId: importDocId,
        documentTitle: doc?.title ?? 'Dokumen',
        pageNumber: pageNum,
        chapterTitle: found.sectionTitle ?? null,
        isFromDocument: true,
      });
      onNotify('success', `Teks halaman ${pageNum} berhasil dimuat dari "${doc?.title ?? 'dokumen'}".`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memuat halaman dokumen.');
    } finally {
      setImporting(false);
    }
  };

  const handleAnalyze = async () => {
    const clean = inputText.trim();
    if (!clean) {
      onNotify('info', 'Masukkan teks Arab atau impor halaman kitab terlebih dahulu.');
      return;
    }
    setAnalyzing(true);
    setWordDetail(null);
    setSelectedWord(null);
    try {
      const res = await analyzeArabicTextApi({
        title: inputTitle.trim() || undefined,
        text: clean,
        sourceRef,
      });
      setActiveAnalysis(res.analysis);
      setSourceRef(res.analysis.sourceRef);
      setShowHarakat(true);
      await loadHistory();
      onNotify('success', 'Analisis teks Arab, terjemahan, nahwu, dan i\'rab selesai.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menganalisis teks Arab.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleOpenSaved = async (id: string) => {
    try {
      const res = await fetchArabicAnalysisDetail(id);
      setActiveAnalysis(res.analysis);
      setInputText(res.analysis.originalText);
      setInputTitle(res.analysis.title);
      setSourceRef(res.analysis.sourceRef);
      setSelectedWord(null);
      setWordDetail(null);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal membuka riwayat analisis.');
    }
  };

  const handleDeleteSaved = async (id: string) => {
    try {
      await deleteArabicAnalysisApi(id);
      setHistoryList((prev) => prev.filter((x) => x.id !== id));
      if (activeAnalysis?.id === id) setActiveAnalysis(null);
      onNotify('success', 'Riwayat analisis dihapus.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menghapus analisis.');
    }
  };

  const handleClickWord = async (w: ArabicWordAnalysis) => {
    setSelectedWord(w);
    setWordDetail(null);
    setLoadingWordDetail(true);
    try {
      const res = await explainArabicWordApi(
        w.vocalized || w.arabic,
        activeAnalysis?.vocalizedText || inputText
      );
      setWordDetail(res.wordDetail);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memuat penjelasan kata.');
    } finally {
      setLoadingWordDetail(false);
    }
  };

  const handleSaveWordToVocab = async (w: ArabicWordAnalysis) => {
    setSavingWord(true);
    try {
      await addArabicVocabApi({
        word: w.vocalized || w.arabic,
        context: activeAnalysis?.originalText.slice(0, 300) || '',
        sourceTitle: activeAnalysis?.sourceRef.documentTitle || activeAnalysis?.title || undefined,
        enrichWithAi: true,
      });
      onNotify('success', `Kosakata "${w.vocalized || w.arabic}" disimpan ke Vocabulary Builder.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menyimpan kosakata.');
    } finally {
      setSavingWord(false);
    }
  };

  const handleLoadManualEntry = (entry: ArabicStudyEntry) => {
    setInputText(entry.withHarakat || entry.withoutHarakat);
    setInputTitle(entry.title);
    setSourceRef({
      docId: null,
      documentTitle: entry.source,
      pageNumber: null,
      isFromDocument: false,
    });
    setActiveTab('analyzer');
    onNotify('info', `Kutipan "${entry.title}" dimuat ke editor. Klik Analisis AI untuk penguraian penuh.`);
  };

  const activeText = activeAnalysis?.originalText || inputText;
  const activeVocalized = activeAnalysis?.vocalizedText || inputText;
  const suggestedSharafWords = activeAnalysis?.words.map((w) => w.vocalized || w.arabic) ?? [];

  const paragraphTranslationMap = {
    contextual: activeAnalysis?.translations.paragraphContextual || '',
    literal: activeAnalysis?.translations.paragraphLiteral || '',
    academic: activeAnalysis?.translations.paragraphAcademic || '',
    easy: activeAnalysis?.translations.paragraphEasy || '',
  };

  return (
    <div className="space-y-6">
      {/* Editorial Hero Header */}
      <section className="relative overflow-hidden rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-[#0B0D14]">
        <div className="absolute inset-0">
          <SafeImage
            src={ASSET_PATHS.arabicManuscript}
            alt="Manuskrip kitab Arab klasik"
            fallbackTitle="Arabic Academic Assistant"
            className="w-full h-full object-cover object-center opacity-35"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#090A0F]/95 via-[#090A0F]/85 to-[#090A0F]/45" />
        </div>
        <div className="relative z-10 px-6 py-7 sm:px-8 flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="max-w-2xl">
            <p className="text-xs font-medium text-indigo-300 mb-1.5 inline-flex items-center gap-1.5">
              <Languages className="w-3.5 h-3.5" />
              <span>Arabic Academic Studio · Tahap 7</span>
            </p>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
              Arabic Academic Assistant
            </h1>
            <p className="text-sm text-zinc-300 mt-1.5 leading-relaxed">
              Asisten akademik AI untuk bahasa Arab dan kitab turats: analisis teks, terjemahan per kata & 4 ragam makna, nahwu, i&apos;rab, sharaf & tasrif, harakat, syarah kitab, kosakata, serta latihan membaca suara.
            </p>
          </div>
          {activeAnalysis?.sourceRef.isFromDocument && activeAnalysis.sourceRef.docId && activeAnalysis.sourceRef.pageNumber && (
            <button
              type="button"
              onClick={() => onViewSource(activeAnalysis.sourceRef.docId!, activeAnalysis.sourceRef.pageNumber!)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600/90 hover:bg-blue-500 text-white text-xs font-medium whitespace-nowrap self-start md:self-auto"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>View Source · Hal {activeAnalysis.sourceRef.pageNumber}</span>
              <ExternalLink className="w-3 h-3" />
            </button>
          )}
        </div>
      </section>

      {/* Top Navigation: 9 Requested Modules */}
      <div
        className="flex items-center gap-1 p-1.5 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219] overflow-x-auto"
        role="tablist"
        aria-label="Menu Arabic Academic Assistant"
      >
        {TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                isActive
                  ? 'bg-gradient-to-r from-violet-600 to-blue-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-white/[0.05] hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Main Workspace Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left Sidebar: Saved Analyses + Legacy Entries */}
        <aside className="xl:col-span-3 space-y-4">
          <div className="rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219] overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-white/[0.06] flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-zinc-200">
              <History className="w-3.5 h-3.5 text-indigo-400" />
              <span>Riwayat Analisis AI ({historyList.length})</span>
            </div>
            <div className="divide-y divide-slate-200 dark:divide-white/[0.05] max-h-80 overflow-y-auto">
              {historyList.length === 0 ? (
                <p className="p-4 text-[11px] text-slate-500 dark:text-zinc-400">
                  Belum ada analisis AI tersimpan. Mulai analisis teks Arab pada panel kanan.
                </p>
              ) : (
                historyList.map((item) => (
                  <div
                    key={item.id}
                    className={`p-3 flex items-start justify-between gap-2 transition-colors ${
                      activeAnalysis?.id === item.id
                        ? 'bg-indigo-500/10'
                        : 'hover:bg-slate-50 dark:hover:bg-white/[0.02]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => void handleOpenSaved(item.id)}
                      className="flex-1 min-w-0 text-left"
                    >
                      <p className="text-xs font-semibold text-slate-900 dark:text-zinc-100 truncate">
                        {item.title}
                      </p>
                      <p dir="rtl" className="font-arabic text-sm text-slate-500 dark:text-zinc-400 truncate mt-0.5">
                        {item.originalPreview}
                      </p>
                      <p className="text-[10px] text-slate-400 mt-1">
                        {item.wordCount} kata · {formatDateTime(item.createdAt)}
                      </p>
                    </button>
                    <button
                      type="button"
                      aria-label="Hapus analisis"
                      onClick={() => void handleDeleteSaved(item.id)}
                      className="p-1 text-slate-400 hover:text-red-400 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          {entries.length > 0 && (
            <div className="rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219] overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-white/[0.06] flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-zinc-200">
                <BookText className="w-3.5 h-3.5 text-violet-400" />
                <span>Catatan Kitab ({entries.length})</span>
              </div>
              <div className="divide-y divide-slate-200 dark:divide-white/[0.05] max-h-56 overflow-y-auto">
                {entries.map((entry) => (
                  <div key={entry.id} className="p-3 flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => handleLoadManualEntry(entry)}
                      className="flex-1 min-w-0 text-left"
                    >
                      <p className="text-xs font-medium text-slate-800 dark:text-zinc-200 truncate">{entry.title}</p>
                      <p dir="rtl" className="font-arabic text-sm text-slate-500 truncate mt-0.5">{entry.withoutHarakat}</p>
                    </button>
                    {!entry.isSample && (
                      <button
                        type="button"
                        aria-label="Hapus catatan"
                        onClick={() => onDeleteEntry(entry.id)}
                        className="p-1 text-slate-400 hover:text-red-400 shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </aside>

        {/* Right Main Studio Panel */}
        <section className="xl:col-span-9 space-y-5">
          {/* Shared Input & Document Import Card for text-based modules */}
          {(activeTab === 'analyzer' || activeTab === 'words' || activeTab === 'nahwu' || activeTab === 'irab' || activeTab === 'syarah') && (
            <div className="rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219] p-5 space-y-4">
              {/* Document import bar */}
              {readyDocs.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 pb-3 border-b border-slate-200 dark:border-white/[0.06]">
                  <FileInput className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                  <span className="text-[11px] font-medium text-slate-500 dark:text-zinc-400 shrink-0">
                    Impor dari Kitab:
                  </span>
                  <select
                    aria-label="Pilih dokumen kitab"
                    value={importDocId}
                    onChange={(e) => setImportDocId(e.target.value)}
                    className="text-xs rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#0B0D14] text-slate-800 dark:text-zinc-100 px-2.5 py-1.5 max-w-[220px]"
                  >
                    <option value="">Pilih dokumen…</option>
                    {readyDocs.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.title} ({d.totalPages || d.pagesOrItems || 0} hal)
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={1}
                    value={importPage}
                    onChange={(e) => setImportPage(e.target.value)}
                    placeholder="Hal"
                    aria-label="Nomor halaman"
                    className="w-16 text-xs rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#0B0D14] text-slate-800 dark:text-zinc-100 px-2 py-1.5 tabular-nums"
                  />
                  <button
                    type="button"
                    disabled={!importDocId || importing}
                    onClick={() => void handleImportDocPage()}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 dark:bg-white/[0.08] dark:hover:bg-white/[0.14] text-white text-xs font-medium disabled:opacity-40"
                  >
                    {importing ? 'Memuat…' : 'Muat Halaman'}
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-zinc-400 mb-1">
                    Judul Kajian (opsional)
                  </label>
                  <input
                    type="text"
                    value={inputTitle}
                    onChange={(e) => setInputTitle(e.target.value)}
                    placeholder="Misal: Matan Al-Ajurumiyyah — Bab Kalam"
                    className="w-full text-xs rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#0B0D14] text-slate-900 dark:text-zinc-100 px-3 py-2"
                  />
                </div>
                <div className="flex items-end">
                  <button
                    type="button"
                    disabled={analyzing || !inputText.trim()}
                    onClick={() => void handleAnalyze()}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 disabled:opacity-40 text-white text-xs font-medium"
                  >
                    {analyzing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                    <span>{analyzing ? 'Menganalisis…' : 'Analisis Teks Arab'}</span>
                  </button>
                </div>
              </div>

              <textarea
                dir="rtl"
                lang="ar"
                rows={3}
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder="اكتب أو الصق النص العربي هنا (مشكولاً أو غير مشكول)…"
                className="w-full font-arabic text-2xl leading-loose rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#0B0D14] text-slate-900 dark:text-zinc-50 p-4"
              />

              {activeAnalysis && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1">
                  <div className="flex items-center gap-2">
                    <span className="text-slate-500 dark:text-zinc-400">Tampilan teks:</span>
                    <button
                      type="button"
                      onClick={() => setShowHarakat(true)}
                      className={`px-2.5 py-1 rounded-md font-medium ${
                        showHarakat ? 'bg-indigo-600 text-white' : 'bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-zinc-300'
                      }`}
                    >
                      Berharakat
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowHarakat(false)}
                      className={`px-2.5 py-1 rounded-md font-medium ${
                        !showHarakat ? 'bg-indigo-600 text-white' : 'bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-zinc-300'
                      }`}
                    >
                      Gundul
                    </button>
                  </div>
                  <span className="text-[11px] text-slate-400">
                    {activeAnalysis.words.length} kata teranalisis · {activeAnalysis.hasOriginalHarakat ? 'Input berharakat' : 'Input gundul'}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* TAB CONTENT */}
          <div className="rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219] p-5 sm:p-6">
            {/* 1. TEXT ANALYZER + SENTENCE/PARAGRAPH TRANSLATIONS */}
            {activeTab === 'analyzer' && (
              !activeAnalysis ? (
                <div className="p-8 text-center space-y-2">
                  <AlignRight className="w-8 h-8 text-indigo-500/50 mx-auto" />
                  <p className="text-sm font-medium text-slate-700 dark:text-zinc-300">
                    Siap menganalisis teks Arab atau kitab turats
                  </p>
                  <p className="text-xs text-slate-500 dark:text-zinc-500 max-w-md mx-auto leading-relaxed">
                    Ketik kalimat Arab (berharakat atau gundul), atau impor langsung halaman kitab dari dokumen PDF/OCR Anda, lalu klik <strong>Analisis Teks Arab</strong>.
                  </p>
                </div>
              ) : (
                <div className="space-y-6">
                  {/* Side-by-side Arabic & Translation */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="p-5 rounded-xl bg-slate-50 dark:bg-[#0B0D14] border border-slate-200 dark:border-white/[0.07]">
                      <p className="text-[11px] font-semibold text-indigo-500 mb-2">Teks Arab</p>
                      <p dir="rtl" lang="ar" className="font-arabic text-2xl sm:text-3xl leading-loose text-slate-900 dark:text-zinc-50">
                        {showHarakat ? activeAnalysis.vocalizedText : activeAnalysis.plainText}
                      </p>
                    </div>
                    <div className="p-5 rounded-xl bg-indigo-500/5 border border-indigo-500/20 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-300">
                          Terjemahan Paragraf
                        </p>
                        <div className="flex flex-wrap gap-1">
                          {([
                            ['contextual', 'Kontekstual'],
                            ['literal', 'Literal'],
                            ['academic', 'Akademik'],
                            ['easy', 'Mudah'],
                          ] as const).map(([k, lbl]) => (
                            <button
                              key={k}
                              type="button"
                              onClick={() => setTranslationStyle(k)}
                              className={`px-2 py-0.5 rounded text-[10px] font-medium ${
                                translationStyle === k
                                  ? 'bg-indigo-600 text-white'
                                  : 'bg-white/70 dark:bg-white/[0.06] text-slate-600 dark:text-zinc-300'
                              }`}
                            >
                              {lbl}
                            </button>
                          ))}
                        </div>
                      </div>
                      <p className="text-sm text-slate-800 dark:text-zinc-100 leading-relaxed">
                        {paragraphTranslationMap[translationStyle]}
                      </p>
                    </div>
                  </div>

                  {/* Structure Overview */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="p-4 rounded-xl border border-slate-200 dark:border-white/[0.07] bg-slate-50/40 dark:bg-white/[0.02]">
                      <p className="text-[10px] uppercase tracking-wide text-slate-500">Jenis & Pola Kalimat</p>
                      <p className="text-sm font-semibold text-slate-900 dark:text-zinc-100 mt-1">
                        {activeAnalysis.structureOverview.sentenceType}
                      </p>
                      <p className="text-xs text-slate-600 dark:text-zinc-300 mt-1">
                        {activeAnalysis.structureOverview.mainPattern}
                      </p>
                    </div>
                    <div className="p-4 rounded-xl border border-slate-200 dark:border-white/[0.07] bg-slate-50/40 dark:bg-white/[0.02]">
                      <p className="text-[10px] uppercase tracking-wide text-slate-500">Hubungan Antar Kata</p>
                      <p className="text-xs text-slate-700 dark:text-zinc-300 mt-1 leading-relaxed">
                        {activeAnalysis.structureOverview.wordRelationships}
                      </p>
                    </div>
                  </div>

                  {/* Per-sentence side-by-side table */}
                  {activeAnalysis.translations.sentences.length > 0 && (
                    <div className="space-y-2.5">
                      <h3 className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                        Terjemahan Per Kalimat
                      </h3>
                      {activeAnalysis.translations.sentences.map((s, idx) => (
                        <div key={idx} className="grid grid-cols-1 md:grid-cols-2 gap-3 p-4 rounded-xl border border-slate-200 dark:border-white/[0.06] bg-slate-50/30 dark:bg-white/[0.02]">
                          <p dir="rtl" className="font-arabic text-xl text-slate-900 dark:text-zinc-50 leading-loose">
                            {s.arabic}
                          </p>
                          <div className="space-y-1 text-xs">
                            <p className="text-slate-800 dark:text-zinc-100 font-medium">{s[translationStyle]}</p>
                            <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                              <strong>Literal:</strong> {s.literal}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {activeAnalysis.caveat && (
                    <p className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-xl p-3">
                      {activeAnalysis.caveat}
                    </p>
                  )}
                </div>
              )
            )}

            {/* 2. WORD-BY-WORD TRANSLATION */}
            {activeTab === 'words' && (
              !activeAnalysis ? (
                <p className="text-xs text-slate-500 text-center py-8">
                  Jalankan <strong>Analisis Teks Arab</strong> terlebih dahulu untuk melihat terjemahan kata demi kata.
                </p>
              ) : (
                <div className="space-y-5">
                  <div dir="rtl" className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                    {activeAnalysis.words.map((w) => {
                      const active = selectedWord?.index === w.index;
                      return (
                        <button
                          key={w.index}
                          type="button"
                          onClick={() => void handleClickWord(w)}
                          className={`p-3.5 rounded-xl border text-right transition-all ${
                            active
                              ? 'border-indigo-500 bg-indigo-500/12'
                              : 'border-slate-200 dark:border-white/[0.08] bg-slate-50/50 dark:bg-white/[0.02] hover:border-indigo-400/50'
                          }`}
                        >
                          <p className="font-arabic text-2xl text-slate-900 dark:text-zinc-50 leading-tight">
                            {showHarakat ? w.vocalized : w.plain}
                          </p>
                          <p dir="ltr" className="text-[10px] text-indigo-500 font-medium mt-1 truncate text-left">
                            {w.transliteration} · {w.wordType}
                          </p>
                          <p dir="ltr" className="text-xs text-slate-700 dark:text-zinc-200 mt-0.5 line-clamp-2 text-left">
                            {w.meaning}
                          </p>
                        </button>
                      );
                    })}
                  </div>

                  {selectedWord && (
                    <div className="p-5 rounded-xl border border-indigo-500/30 bg-indigo-500/5 space-y-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <p dir="rtl" className="font-arabic text-3xl text-slate-900 dark:text-zinc-50">
                            {selectedWord.vocalized}
                          </p>
                          <p className="text-xs text-indigo-600 dark:text-indigo-300 mt-0.5">
                            {selectedWord.transliteration} · {selectedWord.wordType} · {selectedWord.form}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={savingWord}
                          onClick={() => void handleSaveWordToVocab(selectedWord)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium disabled:opacity-50"
                        >
                          <BookmarkPlus className="w-3.5 h-3.5" />
                          <span>{savingWord ? 'Menyimpan…' : 'Simpan Kosakata'}</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                        <div>
                          <span className="text-slate-500 text-[10px]">Arti Kontekstual</span>
                          <p className="font-medium text-slate-900 dark:text-zinc-100 mt-0.5">{selectedWord.meaning}</p>
                        </div>
                        <div>
                          <span className="text-slate-500 text-[10px]">Akar Kata</span>
                          <p dir="rtl" className="font-arabic text-lg text-slate-900 dark:text-zinc-100 text-left mt-0.5">{selectedWord.root}</p>
                        </div>
                        <div>
                          <span className="text-slate-500 text-[10px]">Kedudukan Kalimat</span>
                          <p className="text-slate-800 dark:text-zinc-200 mt-0.5">{selectedWord.roleInSentence}</p>
                        </div>
                      </div>

                      <p className="text-xs text-slate-600 dark:text-zinc-300 leading-relaxed">{selectedWord.shortNote}</p>

                      {loadingWordDetail && (
                        <div className="flex items-center gap-2 text-xs text-indigo-400">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Memuat penjelasan mendalam…</span>
                        </div>
                      )}

                      {wordDetail && (
                        <div className="pt-3 border-t border-indigo-500/20 space-y-2 text-xs">
                          <p className="text-slate-700 dark:text-zinc-200">
                            <strong>Wazan:</strong> <span dir="rtl" className="font-arabic text-base">{wordDetail.wazan}</span> ·{' '}
                            <strong>Morfologi:</strong> {wordDetail.morphologyNote}
                          </p>
                          <p className="text-slate-700 dark:text-zinc-200">
                            <strong>Makna Umum:</strong> {wordDetail.generalMeanings.join(', ')}
                          </p>
                          {wordDetail.usageExample?.arabic && (
                            <p className="text-slate-600 dark:text-zinc-300">
                              <strong>Contoh:</strong>{' '}
                              <span dir="rtl" className="font-arabic text-base text-slate-900 dark:text-zinc-50">
                                {wordDetail.usageExample.arabic}
                              </span>{' '}
                              — {wordDetail.usageExample.meaning}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            )}

            {/* 3. NAHWU ANALYZER */}
            {activeTab === 'nahwu' && (
              !activeAnalysis ? (
                <p className="text-xs text-slate-500 text-center py-8">
                  Jalankan <strong>Analisis Teks Arab</strong> terlebih dahulu untuk melihat uraian nahwu dan kaidah.
                </p>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap gap-2">
                    {activeAnalysis.nahwu.sentenceTypes.map((st, idx) => (
                      <span key={idx} className="px-2.5 py-1 rounded-lg bg-indigo-500/10 border border-indigo-500/20 text-xs font-medium text-indigo-600 dark:text-indigo-300">
                        {st}
                      </span>
                    ))}
                  </div>
                  <div className="space-y-3">
                    {activeAnalysis.nahwu.items.map((item, idx) => (
                      <div key={idx} className="p-4 rounded-xl border border-slate-200 dark:border-white/[0.07] bg-slate-50/40 dark:bg-white/[0.02] space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-violet-600 dark:text-violet-300">
                            {item.category}
                          </span>
                          <span dir="rtl" className="font-arabic text-xl text-slate-900 dark:text-zinc-50">
                            {item.arabicPhrase}
                          </span>
                        </div>
                        <p className="text-xs text-slate-700 dark:text-zinc-300 leading-relaxed">{item.explanation}</p>
                        <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                          <strong>Kaidah:</strong> {item.ruleApplied}
                        </p>
                      </div>
                    ))}
                  </div>
                  {activeAnalysis.nahwu.amilMamulSummary && (
                    <div className="p-4 rounded-xl bg-blue-500/5 border border-blue-500/20 text-xs text-slate-700 dark:text-zinc-300">
                      <strong className="text-blue-600 dark:text-blue-300">Ringkasan Amil &amp; Ma&apos;mul: </strong>
                      {activeAnalysis.nahwu.amilMamulSummary}
                    </div>
                  )}
                </div>
              )
            )}

            {/* 4. I'RAB ANALYZER */}
            {activeTab === 'irab' && (
              !activeAnalysis ? (
                <p className="text-xs text-slate-500 text-center py-8">
                  Jalankan <strong>Analisis Teks Arab</strong> terlebih dahulu untuk melihat i&apos;rab lengkap tiap kata.
                </p>
              ) : (
                <div className="space-y-3">
                  {activeAnalysis.irab.map((item, idx) => (
                    <div key={idx} className="p-4 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/40 dark:bg-[#0B0D14] space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div dir="rtl" className="space-y-1 flex-1">
                          <p className="font-arabic text-2xl text-indigo-600 dark:text-indigo-300 font-semibold">
                            {item.word}:
                          </p>
                          <ul className="font-arabic text-lg text-slate-900 dark:text-zinc-100 list-disc list-inside space-y-0.5 leading-relaxed">
                            <li>{item.positionArabic}</li>
                            <li>{item.statusArabic}</li>
                            <li>{item.signArabic}</li>
                          </ul>
                        </div>
                        <div className="text-xs text-slate-600 dark:text-zinc-300 space-y-1 sm:max-w-sm border-t sm:border-t-0 sm:border-l border-slate-200 dark:border-white/[0.06] pt-2 sm:pt-0 sm:pl-4">
                          <p><strong>Kedudukan:</strong> {item.positionIndo} ({item.statusIndo})</p>
                          <p><strong>Tanda:</strong> {item.signIndo}</p>
                          <p><strong>Alasan:</strong> {item.reason}</p>
                          <p><strong>Faktor &apos;Amil:</strong> {item.amilFactor}</p>
                          <p><strong>Hubungan:</strong> {item.relation}</p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )
            )}

            {/* 5. SHARAF */}
            {activeTab === 'sharaf' && (
              <ArabicSharafPanel
                suggestedWords={suggestedSharafWords}
                contextText={activeText}
                onNotify={onNotify}
              />
            )}

            {/* 6. HARAKAT */}
            {activeTab === 'harakat' && (
              <ArabicHarakatPanel
                initialText={activeText}
                analysisId={activeAnalysis?.id}
                onHarakatSaved={(voc) => {
                  setActiveAnalysis((prev) => (prev ? { ...prev, vocalizedText: voc } : prev));
                }}
                onNotify={onNotify}
              />
            )}

            {/* 7. KITAB SYARAH */}
            {activeTab === 'syarah' && (
              <ArabicSyarahPanel
                text={activeVocalized || activeText}
                sourceRef={sourceRef}
                onViewSource={onViewSource}
                onNotify={onNotify}
              />
            )}

            {/* 8. VOCABULARY BUILDER */}
            {activeTab === 'vocab' && (
              <ArabicVocabPanel
                onAddFlashcard={onAddFlashcard}
                onNotify={onNotify}
              />
            )}

            {/* 9. READING PRACTICE */}
            {activeTab === 'reading' && (
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-xs text-indigo-500 font-medium mb-2">
                  <Mic className="w-3.5 h-3.5" />
                  <span>Latihan Membaca Kitab dengan Evaluasi Transkripsi Suara</span>
                </div>
                <ArabicReadingPracticePanel
                  initialText={activeVocalized || activeText}
                  onNotify={onNotify}
                />
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
