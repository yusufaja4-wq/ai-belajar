import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  Search,
  Maximize2,
  Minimize2,
  Copy,
  Check,
  ListTree,
  FileText,
  Layers,
  AlertCircle,
  RefreshCw,
  BookOpen,
  ScanText,
  MessageSquareText,
  FileSearch,
  X,
} from 'lucide-react';
import { EmptyState } from '../components/ui/EmptyState';
import { DocumentStatusBadge } from '../components/ui/DocumentStatusBadge';
import {
  fetchDocumentChapters,
  fetchDocumentChunks,
  fetchDocumentPages,
  fetchOriginalFileBlobUrl,
  searchDocumentText,
} from '../lib/apiClient';
import { loadDocumentStructureFromFirestore } from '../lib/firestoreService';
import type {
  DocumentChapterItem,
  DocumentChunkItem,
  DocumentPageItem,
  RouteId,
  StudyDocument,
} from '../types';

interface DocumentViewerPageProps {
  uid: string;
  documents: StudyDocument[];
  selectedDocId: string | null;
  initialPage?: number | null;
  onClearInitialPage?: () => void;
  onSelectDoc: (id: string) => void;
  onUpdateProgress: (docId: string, progress: number) => void;
  onRetryDocument: (docId: string, forceOcr?: boolean) => Promise<void>;
  onNavigate: (route: RouteId) => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

type ViewTab = 'text' | 'original';
type SidebarTab = 'toc' | 'search' | 'chunks';

function renderHighlightedText(text: string, query: string) {
  const cleanQ = query.trim();
  if (!cleanQ) {
    // Also subtly highlight [tidak terbaca] markers
    const parts = text.split(/(\[tidak terbaca\])/gi);
    return parts.map((part, i) =>
      /^\[tidak terbaca\]$/i.test(part) ? (
        <mark
          key={i}
          className="px-1 rounded bg-amber-200/80 dark:bg-amber-500/25 text-amber-900 dark:text-amber-200 font-medium"
        >
          {part}
        </mark>
      ) : (
        <span key={i}>{part}</span>
      )
    );
  }

  const escaped = cleanQ.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(${escaped}|\\[tidak terbaca\\])`, 'gi');
  const parts = text.split(re);
  return parts.map((part, i) => {
    if (part.toLowerCase() === cleanQ.toLowerCase()) {
      return (
        <mark
          key={i}
          className="px-0.5 rounded bg-indigo-200 dark:bg-indigo-500/40 text-indigo-950 dark:text-white"
        >
          {part}
        </mark>
      );
    }
    if (/^\[tidak terbaca\]$/i.test(part)) {
      return (
        <mark
          key={i}
          className="px-1 rounded bg-amber-200/80 dark:bg-amber-500/25 text-amber-900 dark:text-amber-200 font-medium"
        >
          {part}
        </mark>
      );
    }
    return <span key={i}>{part}</span>;
  });
}

export function DocumentViewerPage({
  uid,
  documents,
  selectedDocId,
  initialPage,
  onClearInitialPage,
  onSelectDoc,
  onUpdateProgress,
  onRetryDocument,
  onNavigate,
  onNotify,
}: DocumentViewerPageProps) {
  const activeDoc =
    documents.find((d) => d.id === selectedDocId) ?? documents[0] ?? null;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [viewTab, setViewTab] = useState<ViewTab>('text');
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('toc');
  const [showSidebar, setShowSidebar] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [zoomPercent, setZoomPercent] = useState(100);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageInput, setPageInput] = useState('1');

  const [loading, setLoading] = useState(false);
  const [totalPages, setTotalPages] = useState(0);
  const [pagesCache, setPagesCache] = useState<Map<number, DocumentPageItem>>(new Map());
  const [chapters, setChapters] = useState<DocumentChapterItem[]>([]);
  const [chunks, setChunks] = useState<DocumentChunkItem[]>([]);
  const [chunksLoaded, setChunksLoaded] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchMatches, setSearchMatches] = useState<
    Array<{
      pageNumber: number;
      sectionTitle: string | null;
      direction: 'ltr' | 'rtl';
      snippet: string;
      matchCount: number;
    }>
  >([]);

  const [originalUrl, setOriginalUrl] = useState<string | null>(null);
  const [originalError, setOriginalError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Reset state when switching active document
  useEffect(() => {
    setPagesCache(new Map());
    setChapters([]);
    setChunks([]);
    setChunksLoaded(false);
    setCurrentPage(initialPage && initialPage > 0 ? initialPage : 1);
    setPageInput(String(initialPage && initialPage > 0 ? initialPage : 1));
    setSearchMatches([]);
    setSearchQuery('');
    setOriginalError(null);
    setOriginalUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDoc?.id]);

  // Apply initialPage jump if switching to a specific cited page inside the same document
  const initialPageRef = useRef<number | null>(null);
  useEffect(() => {
    if (initialPage && initialPage > 0) {
      initialPageRef.current = initialPage;
      setCurrentPage(initialPage);
      setPageInput(String(initialPage));
    }
  }, [initialPage]);

  // Load initial pages & chapters from backend (fallback to Firestore if unavailable)
  const loadWindow = useCallback(
    async (docId: string, pageNum: number) => {
      const from = Math.max(1, pageNum - 10);
      const to = pageNum + 39;
      try {
        const res = await fetchDocumentPages(docId, from, to);
        setTotalPages(res.totalPages || res.extractedPages);
        setPagesCache((prev) => {
          const next = new Map(prev);
          for (const p of res.pages) next.set(p.pageNumber, p);
          return next;
        });
      } catch {
        // Fallback to Firestore subcollection
        const fb = await loadDocumentStructureFromFirestore(uid, docId);
        if (fb.pages.length > 0) {
          setTotalPages(fb.pages.length);
          setPagesCache(new Map(fb.pages.map((p) => [p.pageNumber, p])));
        }
      }
    },
    [uid]
  );

  useEffect(() => {
    if (!activeDoc) return;
    let cancelled = false;
    const startPage = initialPageRef.current && initialPageRef.current > 0 ? initialPageRef.current : 1;

    const init = async () => {
      setLoading(true);
      try {
        await loadWindow(activeDoc.id, startPage);
        if (initialPageRef.current && !cancelled) {
          setCurrentPage(initialPageRef.current);
          setPageInput(String(initialPageRef.current));
          initialPageRef.current = null;
          onClearInitialPage?.();
        }
        try {
          const chRes = await fetchDocumentChapters(activeDoc.id);
          if (!cancelled) setChapters(chRes.chapters);
        } catch {
          const fb = await loadDocumentStructureFromFirestore(uid, activeDoc.id);
          if (!cancelled) setChapters(fb.chapters);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void init();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDoc?.id, activeDoc?.processedPages, loadWindow, uid]);

  // Ensure current page is loaded if user jumps far ahead in a long book
  useEffect(() => {
    if (!activeDoc || currentPage < 1) return;
    if (!pagesCache.has(currentPage) && (activeDoc.totalPages ?? totalPages) >= currentPage) {
      void loadWindow(activeDoc.id, currentPage);
    }
    setPageInput(String(currentPage));
  }, [activeDoc, currentPage, pagesCache, totalPages, loadWindow]);

  // Update reading progress gently when navigating pages
  useEffect(() => {
    if (!activeDoc || totalPages <= 0) return;
    const pct = Math.min(100, Math.round((currentPage / totalPages) * 100));
    if (pct > activeDoc.progress) {
      onUpdateProgress(activeDoc.id, pct);
    }
  }, [currentPage, totalPages]); // eslint-disable-line react-hooks/exhaustive-deps

  // Load original file blob when user switches to 'original' view
  useEffect(() => {
    if (viewTab !== 'original' || !activeDoc || originalUrl) return;
    let cancelled = false;
    setOriginalError(null);
    fetchOriginalFileBlobUrl(activeDoc.id)
      .then((url) => {
        if (cancelled) URL.revokeObjectURL(url);
        else setOriginalUrl(url);
      })
      .catch((err) => {
        if (!cancelled) {
          setOriginalError(
            err instanceof Error ? err.message : 'Berkas asli tidak tersedia di server.'
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [viewTab, activeDoc, originalUrl]);

  // Load AI-ready chunks when user opens Chunks tab
  useEffect(() => {
    if (sidebarTab !== 'chunks' || !activeDoc || chunksLoaded) return;
    fetchDocumentChunks(activeDoc.id, 0, 60)
      .then((res) => {
        setChunks(res.chunks);
        setChunksLoaded(true);
      })
      .catch(() => setChunksLoaded(true));
  }, [sidebarTab, activeDoc, chunksLoaded]);

  // Track fullscreen changes
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement && containerRef.current?.requestFullscreen) {
        await containerRef.current.requestFullscreen();
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        setIsFullscreen((v) => !v);
      }
    } catch {
      setIsFullscreen((v) => !v);
    }
  };

  const handleSearch = async () => {
    if (!activeDoc) return;
    const q = searchQuery.trim();
    if (!q) {
      setSearchMatches([]);
      return;
    }
    setSearching(true);
    setSidebarTab('search');
    setShowSidebar(true);
    try {
      const res = await searchDocumentText(activeDoc.id, q);
      setSearchMatches(res.matches);
    } catch {
      // Fallback local search over cached pages
      const localMatches = Array.from(pagesCache.values())
        .filter((p) => p.contentText.toLowerCase().includes(q.toLowerCase()))
        .map((p) => ({
          pageNumber: p.pageNumber,
          sectionTitle: p.sectionTitle ?? null,
          direction: p.direction,
          snippet: p.contentText.slice(0, 180),
          matchCount: p.contentText.toLowerCase().split(q.toLowerCase()).length - 1,
        }));
      setSearchMatches(localMatches);
    } finally {
      setSearching(false);
    }
  };

  const handleCopyPage = async () => {
    const text = activePageData?.contentText ?? '';
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      onNotify('success', `Teks halaman ${currentPage} berhasil disalin.`);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      onNotify('error', 'Gagal menyalin teks.');
    }
  };

  const effectiveTotal = Math.max(totalPages, activeDoc?.totalPages ?? 0, pagesCache.size);
  const activePageData = pagesCache.get(currentPage) ?? null;

  const activeChapterTitle = useMemo(() => {
    let found: string | null = null;
    for (const ch of chapters) {
      if (ch.pageNumber <= currentPage) found = ch.title;
      else break;
    }
    return found;
  }, [chapters, currentPage]);

  if (documents.length === 0) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100">
          Document Reader
        </h1>
        <EmptyState
          icon={BookOpen}
          title="Belum ada dokumen untuk dibaca"
          description="Unggah kitab PDF, scan kitab Arab, DOCX, PPTX, TXT, atau foto halaman buku untuk dibuka di pembaca profesional ini."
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

  return (
    <div
      ref={containerRef}
      className={`flex flex-col gap-4 ${
        isFullscreen ? 'fixed inset-0 z-50 bg-[#09090C] p-4 sm:p-6 overflow-hidden' : ''
      }`}
    >
      {/* Header & Document Selector */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100 truncate">
              Document Reader
            </h1>
            {activeDoc && (
              <DocumentStatusBadge
                status={activeDoc.processingStatus}
                ocrStatus={activeDoc.ocrStatus}
              />
            )}
          </div>
          {activeDoc && (
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1 truncate">
              {activeDoc.title} · {activeDoc.fileType}
              {effectiveTotal > 0 ? ` · ${effectiveTotal} halaman` : ''}
              {activeChapterTitle ? ` · ${activeChapterTitle}` : ''}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <label htmlFor="reader-doc-select" className="sr-only">
            Pilih dokumen
          </label>
          <select
            id="reader-doc-select"
            value={activeDoc?.id ?? ''}
            onChange={(e) => onSelectDoc(e.target.value)}
            className="text-xs font-medium rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#12141C] text-slate-900 dark:text-zinc-100 px-3 py-2 max-w-[240px]"
          >
            {documents.map((doc) => (
              <option key={doc.id} value={doc.id}>
                {doc.title}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => onNavigate('analysis')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-white/[0.06] whitespace-nowrap"
          >
            <FileSearch className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Analisis</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('chat')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-white/[0.06] whitespace-nowrap"
          >
            <MessageSquareText className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Study Chat</span>
          </button>
        </div>
      </div>

      {/* Live Processing / Error Banner */}
      {activeDoc?.processingStatus &&
        ['waiting', 'uploading', 'processing', 'extracting', 'ocr_processing'].includes(
          activeDoc.processingStatus
        ) && (
          <div className="rounded-xl border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50/70 dark:bg-indigo-500/10 p-4 space-y-2">
            <div className="flex items-center justify-between text-xs font-medium text-indigo-800 dark:text-indigo-200">
              <span>
                {activeDoc.processingStatus === 'ocr_processing'
                  ? 'Sedang menjalankan OCR halaman kitab/gambar…'
                  : 'Sedang mengekstrak seluruh halaman dan struktur bab…'}
              </span>
              <span className="font-mono tabular-nums">
                {activeDoc.processedPages ?? 0}/{activeDoc.totalPages ?? '?'} hal. ({activeDoc.progressPercent ?? 0}%)
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-indigo-200 dark:bg-white/10 overflow-hidden">
              <div
                className="h-full bg-indigo-600 dark:bg-indigo-400 transition-all duration-300"
                style={{ width: `${Math.max(4, activeDoc.progressPercent ?? 0)}%` }}
              />
            </div>
          </div>
        )}

      {activeDoc?.processingStatus === 'failed' && (
        <div
          role="alert"
          className="rounded-xl border border-red-300 dark:border-red-500/30 bg-red-50 dark:bg-red-950/30 p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-red-700 dark:text-red-300"
        >
          <span className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              <strong>Pemrosesan gagal:</strong> {activeDoc.errorMessage || 'Terjadi kesalahan saat membaca dokumen.'}
            </span>
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void onRetryDocument(activeDoc.id, false)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white font-medium"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </button>
            <button
              type="button"
              onClick={() => void onRetryDocument(activeDoc.id, true)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-red-400/60 font-medium"
            >
              <ScanText className="w-3.5 h-3.5" />
              <span>Jalankan OCR</span>
            </button>
          </div>
        </div>
      )}

      {/* Professional Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219]">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowSidebar((s) => !s)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-white/[0.06]"
            title="Tampilkan/sembunyikan panel daftar isi"
          >
            <ListTree className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Daftar Isi</span>
          </button>

          <div className="inline-flex p-0.5 rounded-lg bg-slate-100 dark:bg-white/[0.05] border border-slate-200 dark:border-white/[0.06]">
            <button
              type="button"
              onClick={() => setViewTab('text')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                viewTab === 'text'
                  ? 'bg-white dark:bg-indigo-600 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-zinc-400'
              }`}
            >
              Teks Terstruktur
            </button>
            <button
              type="button"
              onClick={() => setViewTab('original')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                viewTab === 'original'
                  ? 'bg-white dark:bg-indigo-600 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-zinc-400'
              }`}
            >
              Berkas Asli
            </button>
          </div>
        </div>

        {/* Page Navigation */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={currentPage <= 1}
            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
            aria-label="Halaman sebelumnya"
            className="p-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200 disabled:opacity-35"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const parsed = Math.min(Math.max(1, effectiveTotal || 1), Math.max(1, Number(pageInput) || 1));
              setCurrentPage(parsed);
            }}
            className="flex items-center gap-1 text-xs font-mono tabular-nums"
          >
            <input
              type="text"
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value.replace(/[^0-9]/g, ''))}
              aria-label="Nomor halaman"
              className="w-12 text-center py-1 rounded-md border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#161923] text-slate-900 dark:text-zinc-100"
            />
            <span className="text-slate-500 dark:text-zinc-400">/ {effectiveTotal || 1}</span>
          </form>
          <button
            type="button"
            disabled={effectiveTotal > 0 && currentPage >= effectiveTotal}
            onClick={() => setCurrentPage((p) => (effectiveTotal > 0 ? Math.min(effectiveTotal, p + 1) : p + 1))}
            aria-label="Halaman berikutnya"
            className="p-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200 disabled:opacity-35"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Search, Zoom, Copy, Fullscreen */}
        <div className="flex flex-wrap items-center gap-1.5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSearch();
            }}
            className="relative"
          >
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari kata…"
              className="w-36 sm:w-44 pl-8 pr-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#161923] text-slate-900 dark:text-zinc-100"
            />
          </form>

          <button
            type="button"
            onClick={() => setZoomPercent((z) => Math.max(75, z - 15))}
            aria-label="Perkecil zoom"
            className="p-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-zinc-400 w-10 text-center">
            {zoomPercent}%
          </span>
          <button
            type="button"
            onClick={() => setZoomPercent((z) => Math.min(180, z + 15))}
            aria-label="Perbesar zoom"
            className="p-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => void handleCopyPage()}
            disabled={!activePageData?.contentText}
            aria-label="Salin teks halaman"
            title="Salin teks halaman"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200 disabled:opacity-40"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
            <span className="hidden xl:inline">{copied ? 'Disalin' : 'Salin'}</span>
          </button>

          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            aria-label={isFullscreen ? 'Keluar layar penuh' : 'Layar penuh'}
            title={isFullscreen ? 'Keluar layar penuh' : 'Layar penuh'}
            className="p-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200"
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Main Split Workspace */}
      <div
        className={`grid grid-cols-1 ${
          showSidebar ? 'lg:grid-cols-12' : 'lg:grid-cols-1'
        } gap-4 ${isFullscreen ? 'flex-1 min-h-0' : 'min-h-[560px]'}`}
      >
        {/* Left Navigation Panel: TOC / Search Results / AI Chunks */}
        {showSidebar && (
          <aside
            className={`lg:col-span-4 xl:col-span-3 flex flex-col rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219] overflow-hidden ${
              isFullscreen ? 'h-full' : 'max-h-[680px]'
            }`}
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-white/[0.06] px-2 pt-2">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setSidebarTab('toc')}
                  className={`px-2.5 py-2 text-xs font-medium border-b-2 transition-colors ${
                    sidebarTab === 'toc'
                      ? 'border-indigo-500 text-indigo-600 dark:text-indigo-300'
                      : 'border-transparent text-slate-500 dark:text-zinc-400'
                  }`}
                >
                  Daftar Isi
                </button>
                <button
                  type="button"
                  onClick={() => setSidebarTab('search')}
                  className={`px-2.5 py-2 text-xs font-medium border-b-2 transition-colors ${
                    sidebarTab === 'search'
                      ? 'border-indigo-500 text-indigo-600 dark:text-indigo-300'
                      : 'border-transparent text-slate-500 dark:text-zinc-400'
                  }`}
                >
                  Cari ({searchMatches.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSidebarTab('chunks')}
                  className={`px-2.5 py-2 text-xs font-medium border-b-2 transition-colors inline-flex items-center gap-1 ${
                    sidebarTab === 'chunks'
                      ? 'border-indigo-500 text-indigo-600 dark:text-indigo-300'
                      : 'border-transparent text-slate-500 dark:text-zinc-400'
                  }`}
                >
                  <Layers className="w-3 h-3" />
                  <span>AI</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => setShowSidebar(false)}
                className="lg:hidden p-1.5 text-slate-400"
                aria-label="Tutup panel"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-1">
              {sidebarTab === 'toc' && (
                <>
                  {chapters.length === 0 ? (
                    <p className="p-4 text-xs text-center text-slate-500 dark:text-zinc-400">
                      Daftar isi otomatis belum terdeteksi pada dokumen ini. Gunakan navigasi halaman atau fitur pencarian.
                    </p>
                  ) : (
                    chapters.map((ch) => {
                      const active = activeChapterTitle === ch.title;
                      return (
                        <button
                          key={ch.id}
                          type="button"
                          onClick={() => setCurrentPage(ch.pageNumber)}
                          style={{ paddingLeft: `${Math.min(3, ch.level - 1) * 12 + 10}px` }}
                          className={`w-full text-left pr-2.5 py-2 rounded-lg text-xs flex items-start justify-between gap-2 transition-colors ${
                            active
                              ? 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-200 font-semibold'
                              : 'text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-white/[0.04]'
                          }`}
                        >
                          <span className="line-clamp-2 leading-snug">{ch.title}</span>
                          <span className="font-mono tabular-nums text-[10px] text-slate-400 shrink-0 mt-0.5">
                            {ch.pageNumber}
                          </span>
                        </button>
                      );
                    })
                  )}
                </>
              )}

              {sidebarTab === 'search' && (
                <>
                  {searching ? (
                    <p className="p-4 text-xs text-center text-slate-500 dark:text-zinc-400">
                      Mencari di seluruh halaman…
                    </p>
                  ) : searchMatches.length === 0 ? (
                    <p className="p-4 text-xs text-center text-slate-500 dark:text-zinc-400">
                      {searchQuery.trim()
                        ? `Tidak ditemukan hasil untuk "${searchQuery}".`
                        : 'Ketik kata kunci di kotak pencarian atas lalu tekan Enter.'}
                    </p>
                  ) : (
                    searchMatches.map((m) => (
                      <button
                        key={m.pageNumber}
                        type="button"
                        onClick={() => {
                          setViewTab('text');
                          setCurrentPage(m.pageNumber);
                        }}
                        className="w-full text-left p-2.5 rounded-lg border border-slate-200/80 dark:border-white/[0.06] hover:border-indigo-400/60 bg-slate-50/70 dark:bg-white/[0.02] space-y-1 transition-colors"
                      >
                        <div className="flex items-center justify-between text-[11px] font-medium">
                          <span className="text-indigo-600 dark:text-indigo-300 font-mono">
                            Hal. {m.pageNumber}
                          </span>
                          <span className="text-slate-400">{m.matchCount} cocok</span>
                        </div>
                        <p
                          dir={m.direction}
                          className={`text-[11px] text-slate-600 dark:text-zinc-300 line-clamp-3 leading-relaxed ${
                            m.direction === 'rtl' ? 'font-arabic text-sm text-right' : ''
                          }`}
                        >
                          {renderHighlightedText(m.snippet, searchQuery)}
                        </p>
                      </button>
                    ))
                  )}
                </>
              )}

              {sidebarTab === 'chunks' && (
                <>
                  <p className="px-2 py-1.5 text-[11px] text-slate-500 dark:text-zinc-400 leading-relaxed">
                    Potongan terindeks dengan referensi dokumen &amp; nomor halaman siap digunakan oleh AI Material Analyzer, Summary, Chat, Tutor, dan Arabic Assistant.
                  </p>
                  {chunks.length === 0 ? (
                    <p className="p-4 text-xs text-center text-slate-500 dark:text-zinc-400">
                      Belum ada potongan indeks AI.
                    </p>
                  ) : (
                    chunks.map((ck) => (
                      <button
                        key={ck.id}
                        type="button"
                        onClick={() => {
                          setViewTab('text');
                          setCurrentPage(ck.pageStart);
                        }}
                        className="w-full text-left p-2.5 rounded-lg border border-slate-200/80 dark:border-white/[0.06] hover:border-indigo-400/60 bg-slate-50/60 dark:bg-white/[0.02] space-y-1"
                      >
                        <div className="flex items-center justify-between text-[10px] font-mono text-indigo-600 dark:text-indigo-300">
                          <span>Bagian #{ck.chunkIndex + 1}</span>
                          <span>
                            Hal. {ck.pageStart === ck.pageEnd ? ck.pageStart : `${ck.pageStart}–${ck.pageEnd}`}
                          </span>
                        </div>
                        {ck.chapterTitle && (
                          <p className="text-[10px] font-medium text-slate-500 dark:text-zinc-400 truncate">
                            {ck.chapterTitle}
                          </p>
                        )}
                        <p
                          dir={ck.hasArabic ? 'rtl' : 'ltr'}
                          className={`text-[11px] text-slate-600 dark:text-zinc-300 line-clamp-2 ${
                            ck.hasArabic ? 'font-arabic text-sm text-right' : ''
                          }`}
                        >
                          {ck.contentText}
                        </p>
                      </button>
                    ))
                  )}
                </>
              )}
            </div>
          </aside>
        )}

        {/* Right Reading Canvas */}
        <section
          className={`${
            showSidebar ? 'lg:col-span-8 xl:col-span-9' : 'col-span-1'
          } flex flex-col rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#0D0F16] overflow-hidden ${
            isFullscreen ? 'h-full' : 'min-h-[560px]'
          }`}
        >
          {viewTab === 'original' ? (
            <div className="flex-1 flex flex-col min-h-[540px] bg-slate-100 dark:bg-[#09090C]">
              {originalError ? (
                <div className="flex-1 flex items-center justify-center p-8 text-center">
                  <div className="space-y-2 max-w-sm">
                    <AlertCircle className="w-6 h-6 text-amber-500 mx-auto" />
                    <p className="text-sm font-medium text-slate-800 dark:text-zinc-200">
                      {originalError}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-zinc-400">
                      Anda tetap dapat membaca hasil ekstraksi pada tab Teks Terstruktur.
                    </p>
                  </div>
                </div>
              ) : !originalUrl ? (
                <div className="flex-1 flex items-center justify-center text-xs text-slate-500 dark:text-zinc-400">
                  Memuat berkas asli…
                </div>
              ) : activeDoc?.fileType === 'PDF' ? (
                <iframe
                  title={activeDoc.title}
                  src={`${originalUrl}#page=${currentPage}`}
                  className="w-full flex-1 min-h-[560px] border-0"
                />
              ) : activeDoc?.fileType === 'JPG' || activeDoc?.fileType === 'PNG' ? (
                <div className="flex-1 overflow-auto p-6 flex items-start justify-center">
                  <img
                    src={originalUrl}
                    alt={activeDoc.title}
                    style={{ width: `${zoomPercent}%`, maxWidth: 'none' }}
                    className="rounded-lg shadow-md border border-slate-200 dark:border-zinc-800"
                  />
                </div>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center gap-3">
                  <FileText className="w-8 h-8 text-indigo-500" />
                  <p className="text-sm font-medium text-slate-800 dark:text-zinc-200">
                    Format {activeDoc?.fileType} tersedia untuk diunduh dan dibaca dalam tab Teks Terstruktur.
                  </p>
                  <a
                    href={originalUrl}
                    download={activeDoc?.fileName}
                    className="px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white"
                  >
                    Unduh Berkas Asli
                  </a>
                </div>
              )}
            </div>
          ) : (
            <div className="flex-1 flex flex-col overflow-hidden">
              {/* Page metadata bar */}
              <div className="px-5 py-2.5 border-b border-slate-200 dark:border-white/[0.06] bg-slate-50/70 dark:bg-[#101219] flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-zinc-400">
                <div className="flex items-center gap-2">
                  <span className="font-mono tabular-nums font-medium text-slate-800 dark:text-zinc-200">
                    Halaman {currentPage}
                  </span>
                  {activePageData && (
                    <>
                      <span>·</span>
                      <span>
                        {activePageData.extractionMethod === 'ocr_gemini'
                          ? 'OCR AI (Harakat Dijaga)'
                          : activePageData.extractionMethod === 'pdf_text'
                          ? 'Teks PDF Asli'
                          : activePageData.extractionMethod.toUpperCase()}
                      </span>
                      {activePageData.direction === 'rtl' && (
                        <>
                          <span>·</span>
                          <span className="text-indigo-600 dark:text-indigo-300 font-medium">RTL Arab</span>
                        </>
                      )}
                      {activePageData.unreadableCount > 0 && (
                        <>
                          <span>·</span>
                          <span className="text-amber-600 dark:text-amber-300 font-medium">
                            {activePageData.unreadableCount} bagian [tidak terbaca]
                          </span>
                        </>
                      )}
                    </>
                  )}
                </div>
                <span className="font-mono tabular-nums">
                  {activePageData ? `${activePageData.charCount.toLocaleString('id-ID')} karakter` : ''}
                </span>
              </div>

              {/* Selectable Page Content */}
              <div className="flex-1 overflow-y-auto px-6 sm:px-12 py-8">
                {loading && !activePageData ? (
                  <div className="space-y-4 animate-pulse max-w-3xl mx-auto">
                    <div className="h-5 w-2/3 rounded bg-slate-200 dark:bg-white/[0.06]" />
                    <div className="h-4 w-full rounded bg-slate-200 dark:bg-white/[0.06]" />
                    <div className="h-4 w-11/12 rounded bg-slate-200 dark:bg-white/[0.06]" />
                    <div className="h-4 w-4/5 rounded bg-slate-200 dark:bg-white/[0.06]" />
                  </div>
                ) : !activePageData ? (
                  <div className="h-full flex items-center justify-center text-center py-16">
                    <div className="space-y-2 max-w-sm">
                      <BookOpen className="w-7 h-7 text-slate-400 mx-auto" />
                      <p className="text-sm font-medium text-slate-700 dark:text-zinc-300">
                        Teks halaman {currentPage} belum tersedia
                      </p>
                      <p className="text-xs text-slate-500 dark:text-zinc-500">
                        {activeDoc?.processingStatus === 'failed'
                          ? 'Gunakan tombol Retry di atas untuk melanjutkan ekstraksi.'
                          : 'Jika dokumen masih diproses, halaman ini akan muncul otomatis setelah selesai.'}
                      </p>
                    </div>
                  </div>
                ) : (
                  <article
                    dir={activePageData.direction}
                    lang={activePageData.hasArabic ? 'ar' : 'id'}
                    style={{ fontSize: `${Math.round((zoomPercent / 100) * 16)}px` }}
                    className={`max-w-3xl mx-auto select-text whitespace-pre-wrap break-words ${
                      activePageData.direction === 'rtl'
                        ? 'font-arabic leading-[2.15] text-right text-slate-900 dark:text-zinc-100'
                        : 'leading-[1.85] text-left text-slate-800 dark:text-zinc-200'
                    }`}
                  >
                    {activePageData.contentText
                      ? renderHighlightedText(activePageData.contentText, searchQuery)
                      : '[Halaman kosong — tidak ada teks yang terbaca]'}
                  </article>
                )}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
