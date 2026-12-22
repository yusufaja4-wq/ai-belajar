import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  BookOpen,
  Check,
  Database,
  Edit3,
  FileSearch,
  FileText,
  GitCompare,
  GraduationCap,
  HelpCircle,
  Languages,
  Layers,
  Library,
  Lightbulb,
  Loader2,
  MessageSquareText,
  Minimize2,
  Paperclip,
  Plus,
  Search,
  Send,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { ChatMessageBubble } from '../components/chat/ChatMessageBubble';
import {
  createServerChatThread,
  deleteServerChatThread,
  fetchChatThreadDetail,
  fetchChatThreads,
  fetchChatVectorStatus,
  streamChatMessage,
  triggerDocumentVectorIndex,
  updateServerChatThread,
  uploadDocumentsWithProgress,
  type ServerChatMessage,
  type ServerDocumentJob,
} from '../lib/apiClient';
import { formatRelativeDate } from '../utils/format';
import type {
  ChatDocScope,
  ChatMessage,
  ChatResponseMode,
  ChatSourceCitation,
  ChatThreadSummary,
  SmartChatTool,
  StudyDocument,
  VectorDocStatus,
} from '../types';

const RESPONSE_MODES: Array<{ id: ChatResponseMode; label: string; desc: string }> = [
  { id: 'simple', label: 'Simple', desc: 'Bahasa sederhana' },
  { id: 'academic', label: 'Academic', desc: 'Gaya akademik' },
  { id: 'detailed', label: 'Detailed', desc: 'Penjelasan mendalam' },
  { id: 'teacher', label: 'Teacher', desc: 'Seperti profesor mengajar' },
  { id: 'exam', label: 'Exam Prep', desc: 'Fokus persiapan ujian' },
];

const SCOPE_OPTIONS: Array<{ id: ChatDocScope; label: string }> = [
  { id: 'single', label: '1 Dokumen' },
  { id: 'multi', label: 'Beberapa Dokumen' },
  { id: 'library', label: 'Seluruh Library' },
  { id: 'general', label: 'Chat Umum' },
];

const SMART_TOOLS: Array<{
  id: SmartChatTool;
  label: string;
  prompt: string;
  icon: typeof Sparkles;
}> = [
  { id: 'explain', label: 'Explain This', prompt: 'Jelaskan konsep utama pada bagian yang relevan.', icon: Sparkles },
  { id: 'summarize', label: 'Summarize This', prompt: 'Buat ringkasan padat dari pembahasan relevan beserta sumber halamannya.', icon: FileText },
  { id: 'examples', label: 'Give Examples', prompt: 'Berikan contoh konkret dan analogi untuk memahami materi ini.', icon: Lightbulb },
  { id: 'simpler', label: 'Make It Simpler', prompt: 'Jelaskan ulang poin sebelumnya dengan bahasa yang lebih sederhana.', icon: Minimize2 },
  { id: 'deeper', label: 'Go Deeper', prompt: 'Bahas lebih mendalam struktur argumen, dalil, dan implikasi materi tadi.', icon: Layers },
  { id: 'compare', label: 'Compare Concepts', prompt: 'Bandingkan dua konsep utama dalam materi ini (persamaan dan perbedaan).', icon: GitCompare },
  { id: 'questions', label: 'Create Questions', prompt: 'Buat 5 pertanyaan latihan beserta petunjuk halaman jawabannya.', icon: HelpCircle },
  { id: 'references', label: 'Find References', prompt: 'Temukan seluruh bagian dan nomor halaman penting terkait topik ini.', icon: FileSearch },
];

const ARABIC_QUICK_PROMPTS = [
  'Terjemahkan teks Arab pada halaman relevan per kata dan per kalimat.',
  'Jelaskan analisis nahwu, sharaf, dan i’rab dari kalimat Arab dalam kitab ini.',
  'Apa syarah / penjelasan isi kitab dan istilah Arab penting pada bab ini?',
];

function mapServerMsg(m: ServerChatMessage): ChatMessage {
  return {
    id: m.id,
    role: m.role,
    content: m.content,
    timestamp: m.createdAt,
    mode: m.mode,
    smartTool: m.smartTool,
    documentScope: m.documentScope,
    documentIds: m.documentIds,
    sources: m.sources,
    notFoundInSource: m.notFoundInSource,
    retrievalMethod: m.retrievalMethod,
    model: m.model,
  };
}

interface StudyChatPageProps {
  documents: StudyDocument[];
  onRegisterUploadedJob: (job: ServerDocumentJob) => void;
  onViewSource: (docId: string, pageNumber: number) => void;
  onNotify: (type: 'success' | 'info', text: string) => void;
}

export function StudyChatPage({
  documents,
  onRegisterUploadedJob,
  onViewSource,
  onNotify,
}: StudyChatPageProps) {
  const readyDocs = documents.filter((d) => d.processingStatus === 'completed');

  const [threads, setThreads] = useState<ChatThreadSummary[]>([]);
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [activeTitle, setActiveTitle] = useState('Diskusi Baru');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [scope, setScope] = useState<ChatDocScope>(readyDocs.length > 0 ? 'single' : 'general');
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>(
    readyDocs[0] ? [readyDocs[0].id] : []
  );
  const [responseMode, setResponseMode] = useState<ChatResponseMode>('teacher');
  const [showDocPicker, setShowDocPicker] = useState(false);
  const [showArabicMenu, setShowArabicMenu] = useState(false);

  const [vectorStatuses, setVectorStatuses] = useState<VectorDocStatus[]>([]);
  const [indexingDocId, setIndexingDocId] = useState<string | null>(null);

  const [editingThreadId, setEditingThreadId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const [composer, setComposer] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [thinkingLabel, setThinkingLabel] = useState<string | null>(null);
  const [streamingMsgId, setStreamingMsgId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [uploadingFile, setUploadingFile] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadThreads = useCallback(async (q = '') => {
    try {
      const res = await fetchChatThreads(q);
      setThreads(res.threads);
      return res.threads;
    } catch {
      return [];
    } finally {
      setLoadingThreads(false);
    }
  }, []);

  const loadVectorStatus = useCallback(async () => {
    try {
      const res = await fetchChatVectorStatus();
      setVectorStatuses(res.documents);
    } catch {
      // Non-critical
    }
  }, []);

  const openThread = useCallback(async (threadId: string) => {
    setLoadingDetail(true);
    setActiveThreadId(threadId);
    try {
      const { thread } = await fetchChatThreadDetail(threadId);
      setActiveTitle(thread.title);
      setScope(thread.scope);
      setSelectedDocIds(thread.documentIds);
      setResponseMode(thread.responseMode);
      setMessages(thread.messages.map(mapServerMsg));
    } catch (err) {
      onNotify('info', err instanceof Error ? err.message : 'Gagal memuat riwayat chat.');
    } finally {
      setLoadingDetail(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void (async () => {
      const list = await loadThreads('');
      await loadVectorStatus();
      if (list.length > 0) {
        void openThread(list[0].id);
      }
    })();
  }, [loadThreads, loadVectorStatus, openThread]);

  // Debounced history search
  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadThreads(searchQuery);
    }, 250);
    return () => window.clearTimeout(t);
  }, [searchQuery, loadThreads]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, thinkingLabel]);

  const handleNewChat = async () => {
    if (isStreaming) abortRef.current?.abort();
    const effectiveScope: ChatDocScope =
      scope === 'general' || readyDocs.length === 0 ? 'general' : scope;
    const effectiveDocIds =
      effectiveScope === 'single'
        ? selectedDocIds.slice(0, 1).length
          ? selectedDocIds.slice(0, 1)
          : readyDocs[0]
          ? [readyDocs[0].id]
          : []
        : effectiveScope === 'multi'
        ? selectedDocIds
        : [];
    try {
      const { thread } = await createServerChatThread({
        title: 'Diskusi Baru',
        scope: effectiveScope,
        documentIds: effectiveDocIds,
        responseMode,
      });
      setActiveThreadId(thread.id);
      setActiveTitle(thread.title);
      setMessages([]);
      await loadThreads(searchQuery);
    } catch (err) {
      onNotify('info', err instanceof Error ? err.message : 'Gagal membuat percakapan baru.');
    }
  };

  const handleRenameSubmit = async (threadId: string) => {
    const clean = renameDraft.trim();
    if (!clean) {
      setEditingThreadId(null);
      return;
    }
    try {
      await updateServerChatThread(threadId, { title: clean });
      if (activeThreadId === threadId) setActiveTitle(clean);
      setThreads((prev) =>
        prev.map((t) => (t.id === threadId ? { ...t, title: clean } : t))
      );
      onNotify('success', 'Nama percakapan diperbarui.');
    } catch {
      onNotify('info', 'Gagal mengganti nama percakapan.');
    } finally {
      setEditingThreadId(null);
    }
  };

  const handleDeleteThread = async (threadId: string) => {
    try {
      await deleteServerChatThread(threadId);
      const nextList = threads.filter((t) => t.id !== threadId);
      setThreads(nextList);
      if (activeThreadId === threadId) {
        if (nextList.length > 0) {
          void openThread(nextList[0].id);
        } else {
          setActiveThreadId(null);
          setActiveTitle('Diskusi Baru');
          setMessages([]);
        }
      }
      onNotify('success', 'Percakapan dihapus.');
    } catch {
      onNotify('info', 'Gagal menghapus percakapan.');
    }
  };

  const persistThreadSettings = async (patch: {
    scope?: ChatDocScope;
    documentIds?: string[];
    responseMode?: ChatResponseMode;
  }) => {
    if (!activeThreadId) return;
    try {
      await updateServerChatThread(activeThreadId, patch);
      setThreads((prev) =>
        prev.map((t) => (t.id === activeThreadId ? { ...t, ...patch } : t))
      );
    } catch {
      // Ignore background sync failure
    }
  };

  const handleScopeChange = (nextScope: ChatDocScope) => {
    setScope(nextScope);
    let nextIds = selectedDocIds;
    if (nextScope === 'single' && nextIds.length === 0 && readyDocs[0]) {
      nextIds = [readyDocs[0].id];
      setSelectedDocIds(nextIds);
    } else if (nextScope === 'single' && nextIds.length > 1) {
      nextIds = [nextIds[0]];
      setSelectedDocIds(nextIds);
    }
    if (nextScope === 'multi' || nextScope === 'single') {
      setShowDocPicker(true);
    } else {
      setShowDocPicker(false);
    }
    void persistThreadSettings({ scope: nextScope, documentIds: nextIds });
  };

  const toggleDocSelection = (docId: string) => {
    let next: string[];
    if (scope === 'single') {
      next = [docId];
      setShowDocPicker(false);
    } else {
      next = selectedDocIds.includes(docId)
        ? selectedDocIds.filter((id) => id !== docId)
        : [...selectedDocIds, docId].slice(0, 12);
    }
    setSelectedDocIds(next);
    void persistThreadSettings({ documentIds: next });
  };

  const handleIndexDoc = async (docId: string) => {
    setIndexingDocId(docId);
    try {
      const res = await triggerDocumentVectorIndex(docId);
      onNotify('success', `Indeks vektor siap (${res.indexedChunks}/${res.totalChunks} bagian).`);
      await loadVectorStatus();
    } catch (err) {
      onNotify('info', err instanceof Error ? err.message : 'Gagal membuat indeks vektor.');
    } finally {
      setIndexingDocId(null);
    }
  };

  const handleUploadFromChat = async (e: ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    setUploadingFile(true);
    try {
      const res = await uploadDocumentsWithProgress(files, {
        category: 'Umum',
        folderId: null,
        titles: files.map((f) => f.name.replace(/\.[^.]+$/, '')),
      });
      for (const job of res.documents) {
        onRegisterUploadedJob(job);
      }
      if (res.documents.length > 0) {
        onNotify(
          'success',
          `${res.documents.length} dokumen diunggah dan sedang diekstrak. Akan siap dipilih setelah selesai.`
        );
      }
      if (res.rejected.length > 0) {
        onNotify('info', res.rejected[0].reason);
      }
    } catch (err) {
      onNotify('info', err instanceof Error ? err.message : 'Gagal mengunggah dokumen.');
    } finally {
      setUploadingFile(false);
      e.target.value = '';
    }
  };

  const runStreamTurn = async (opts: {
    message?: string;
    smartTool?: SmartChatTool | null;
    regenerate?: boolean;
  }) => {
    if (isStreaming) return;
    if ((scope === 'single' || scope === 'multi') && selectedDocIds.length === 0 && readyDocs.length > 0) {
      onNotify('info', 'Pilih minimal satu dokumen sumber atau gunakan mode Chat Umum.');
      setShowDocPicker(true);
      return;
    }

    let threadId = activeThreadId;
    if (!threadId) {
      try {
        const { thread } = await createServerChatThread({
          title: opts.message?.slice(0, 56) || 'Diskusi Baru',
          scope,
          documentIds: selectedDocIds,
          responseMode,
        });
        threadId = thread.id;
        setActiveThreadId(thread.id);
        setActiveTitle(thread.title);
      } catch (err) {
        onNotify('info', err instanceof Error ? err.message : 'Gagal memulai sesi chat.');
        return;
      }
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setIsStreaming(true);
    setThinkingLabel(
      scope === 'general'
        ? 'Profesor AI sedang menyusun jawaban…'
        : 'Mencari referensi relevan di dokumen (Hybrid RAG)…'
    );

    if (opts.regenerate) {
      setMessages((prev) => {
        const next = [...prev];
        while (next.length > 0 && next[next.length - 1].role === 'assistant') {
          next.pop();
        }
        return next;
      });
    }

    const tempAssistantId = `stream-${Date.now()}`;
    setStreamingMsgId(tempAssistantId);
    let accumulated = '';
    let streamedSources: ChatSourceCitation[] = [];
    let streamedRetrieval: 'hybrid_vector' | 'lexical_fallback' | 'none' = 'none';
    let createdBubble = false;

    await streamChatMessage(
      threadId,
      {
        message: opts.message,
        scope,
        documentIds: selectedDocIds,
        responseMode,
        smartTool: opts.smartTool ?? null,
        regenerate: opts.regenerate,
      },
      {
        onUserMessage: (msg, threadTitle) => {
          setMessages((prev) => [...prev, mapServerMsg(msg)]);
          if (threadTitle) setActiveTitle(threadTitle);
        },
        onMeta: (meta) => {
          streamedSources = meta.candidateSources;
          streamedRetrieval = meta.retrievalMethod;
          setThinkingLabel(
            meta.searchedDocTitles.length > 0
              ? `Menganalisis ${meta.totalChunksScanned} bagian dari ${meta.searchedDocTitles.length} dokumen…`
              : 'Profesor AI sedang berpikir…'
          );
        },
        onDelta: (delta) => {
          accumulated += delta;
          if (!createdBubble) {
            createdBubble = true;
            setThinkingLabel(null);
            setMessages((prev) => [
              ...prev,
              {
                id: tempAssistantId,
                role: 'assistant',
                content: accumulated,
                timestamp: new Date().toISOString(),
                mode: responseMode,
                retrievalMethod: streamedRetrieval,
                sources: [],
              },
            ]);
          } else {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempAssistantId ? { ...m, content: accumulated } : m
              )
            );
          }
        },
        onDone: (finalMsg, updatedThread) => {
          const mapped = mapServerMsg(finalMsg);
          setMessages((prev) => {
            const exists = prev.some((m) => m.id === tempAssistantId);
            if (!exists) return [...prev, mapped];
            return prev.map((m) => (m.id === tempAssistantId ? mapped : m));
          });
          setActiveTitle(updatedThread.title);
          void loadThreads(searchQuery);
          if (streamedSources.length > 0) void loadVectorStatus();
        },
        onError: (errMsg) => {
          onNotify('info', errMsg);
          setMessages((prev) => prev.filter((m) => m.id !== tempAssistantId || m.content.trim().length > 0));
        },
      },
      controller.signal
    );

    setIsStreaming(false);
    setThinkingLabel(null);
    setStreamingMsgId(null);
    abortRef.current = null;
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const text = composer.trim();
    if (!text || isStreaming) return;
    setComposer('');
    void runStreamTurn({ message: text });
  };

  const handleSmartTool = (tool: (typeof SMART_TOOLS)[number]) => {
    if (isStreaming) return;
    const customText = composer.trim() || tool.prompt;
    setComposer('');
    void runStreamTurn({ message: customText, smartTool: tool.id });
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1500);
    } catch {
      onNotify('info', 'Gagal menyalin teks.');
    }
  };

  const lastAssistantId = [...messages].reverse().find((m) => m.role === 'assistant')?.id;
  const activeVectorCount = vectorStatuses.filter((v) => v.ready).length;

  const selectedDocNames = readyDocs
    .filter((d) => selectedDocIds.includes(d.id))
    .map((d) => d.title);

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100">
            AI Study Chat
          </h1>
          <p className="text-sm text-slate-600 dark:text-zinc-400 mt-0.5">
            Profesor AI pribadi berbasis Hybrid RAG dengan sitasi halaman asli, memori percakapan, dan dukungan kitab Arab RTL.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".pdf,.docx,.pptx,.txt,.jpg,.jpeg,.png"
            onChange={(e) => void handleUploadFromChat(e)}
            className="hidden"
          />
          <button
            type="button"
            disabled={uploadingFile}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-white/[0.05] disabled:opacity-50 whitespace-nowrap"
          >
            {uploadingFile ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Paperclip className="w-3.5 h-3.5" />
            )}
            <span>Upload Dokumen</span>
          </button>

          <button
            type="button"
            onClick={() => void handleNewChat()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Chat Baru</span>
          </button>
        </div>
      </div>

      {/* Main Split Chat Shell */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch min-h-[640px]">
        {/* Left Sidebar: Chat History */}
        <aside className="lg:col-span-3 flex flex-col rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219] overflow-hidden max-h-[680px]">
          <div className="p-3 border-b border-slate-200 dark:border-white/[0.06] space-y-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari riwayat chat..."
                className="w-full rounded-lg border border-slate-200 dark:border-zinc-700/80 bg-slate-50 dark:bg-[#161923] pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-zinc-100"
              />
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-zinc-400 px-0.5">
              <span>{threads.length} percakapan</span>
              <span className="inline-flex items-center gap-1 font-mono text-[10px]">
                <Database className="w-3 h-3 text-emerald-500" />
                {activeVectorCount}/{readyDocs.length} vektor
              </span>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-white/[0.05]">
            {loadingThreads ? (
              <div className="p-6 flex items-center justify-center text-xs text-slate-400 gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Memuat riwayat…</span>
              </div>
            ) : threads.length === 0 ? (
              <p className="p-6 text-xs text-center text-slate-500 dark:text-zinc-400">
                {searchQuery ? 'Tidak ada chat yang cocok.' : 'Belum ada riwayat chat. Mulai diskusi pertama Anda.'}
              </p>
            ) : (
              threads.map((t) => {
                const active = activeThreadId === t.id;
                const editing = editingThreadId === t.id;
                return (
                  <div
                    key={t.id}
                    className={`px-3 py-3 transition-colors ${
                      active
                        ? 'bg-indigo-50/90 dark:bg-indigo-500/15'
                        : 'hover:bg-slate-50 dark:hover:bg-white/[0.03]'
                    }`}
                  >
                    {editing ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void handleRenameSubmit(t.id);
                        }}
                        className="flex items-center gap-1"
                      >
                        <input
                          autoFocus
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          className="flex-1 min-w-0 rounded border border-indigo-400 bg-white dark:bg-[#161923] px-2 py-1 text-xs"
                        />
                        <button type="submit" className="p-1 text-emerald-600" aria-label="Simpan nama">
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingThreadId(null)}
                          className="p-1 text-slate-400"
                          aria-label="Batal"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </form>
                    ) : (
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => void openThread(t.id)}
                          className="flex-1 min-w-0 text-left"
                        >
                          <p
                            className={`text-xs font-semibold truncate ${
                              active
                                ? 'text-indigo-700 dark:text-indigo-300'
                                : 'text-slate-900 dark:text-zinc-100'
                            }`}
                          >
                            {t.title}
                          </p>
                          <p className="text-[10px] font-mono text-slate-500 dark:text-zinc-400 mt-1 truncate">
                            {t.scope === 'general'
                              ? 'Umum'
                              : t.scope === 'library'
                              ? 'Library'
                              : `${t.documentIds.length || 0} dok`}{' '}
                            · {t.userMessageCount} tanya · {formatRelativeDate(t.updatedAt)}
                          </p>
                        </button>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingThreadId(t.id);
                              setRenameDraft(t.title);
                            }}
                            className="p-1 rounded text-slate-400 hover:text-indigo-500"
                            aria-label="Ganti nama chat"
                          >
                            <Edit3 className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteThread(t.id)}
                            className="p-1 rounded text-slate-400 hover:text-red-500"
                            aria-label="Hapus chat"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Main Chat Area */}
        <section className="lg:col-span-9 flex flex-col rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/50 dark:bg-[#0D0F16] overflow-hidden max-h-[680px]">
          {/* Toolbar: Scope, Docs, Response Modes */}
          <div className="px-4 py-3 border-b border-slate-200 dark:border-white/[0.06] bg-white dark:bg-[#101219] space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
                  {activeTitle}
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400 truncate mt-0.5">
                  {scope === 'general'
                    ? 'Mode Chat Umum (tanpa dokumen terikat)'
                    : scope === 'library'
                    ? `Seluruh Library (${readyDocs.length} dokumen siap)`
                    : selectedDocNames.length > 0
                    ? selectedDocNames.join(', ')
                    : 'Belum ada dokumen dipilih'}
                </p>
              </div>

              {/* Response Mode Selector */}
              <div className="flex items-center gap-1 overflow-x-auto">
                {RESPONSE_MODES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    title={m.desc}
                    onClick={() => {
                      setResponseMode(m.id);
                      void persistThreadSettings({ responseMode: m.id });
                    }}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                      responseMode === m.id
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-white/[0.06]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Scope Selector Row */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {SCOPE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleScopeChange(opt.id)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded-md border transition-colors whitespace-nowrap ${
                      scope === opt.id
                        ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 font-medium'
                        : 'border-slate-200 dark:border-zinc-700/80 text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-white/[0.04]'
                    }`}
                  >
                    {opt.id === 'library' && <Library className="w-3 h-3" />}
                    {opt.id === 'single' && <BookOpen className="w-3 h-3" />}
                    <span>{opt.label}</span>
                  </button>
                ))}
              </div>

              {(scope === 'single' || scope === 'multi') && readyDocs.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowDocPicker((v) => !v)}
                  className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                >
                  {showDocPicker ? 'Tutup Pemilih' : `Pilih Dokumen (${selectedDocIds.length})`}
                </button>
              )}
            </div>

            {/* Expandable Document Picker + Vector Indexing */}
            {showDocPicker && (scope === 'single' || scope === 'multi') && (
              <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-[#141722] p-3 space-y-2 max-h-44 overflow-y-auto">
                {readyDocs.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-zinc-400">
                    Belum ada dokumen yang selesai diekstrak. Unggah dokumen terlebih dahulu.
                  </p>
                ) : (
                  readyDocs.map((doc) => {
                    const checked = selectedDocIds.includes(doc.id);
                    const vStatus = vectorStatuses.find((v) => v.docId === doc.id);
                    return (
                      <div
                        key={doc.id}
                        className="flex items-center justify-between gap-2 text-xs py-1"
                      >
                        <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                          <input
                            type={scope === 'single' ? 'radio' : 'checkbox'}
                            name="chat-doc-pick"
                            checked={checked}
                            onChange={() => toggleDocSelection(doc.id)}
                            className="accent-indigo-600"
                          />
                          <span className="truncate font-medium text-slate-800 dark:text-zinc-200">
                            {doc.title}
                          </span>
                          <span className="text-[10px] font-mono text-slate-400 shrink-0">
                            {doc.totalPages || '?'} hal{doc.hasArabic ? ' · AR' : ''}
                          </span>
                        </label>
                        <button
                          type="button"
                          disabled={indexingDocId === doc.id}
                          onClick={() => void handleIndexDoc(doc.id)}
                          className="px-2 py-0.5 rounded text-[10px] font-mono border border-slate-200 dark:border-zinc-700 hover:border-indigo-400 text-slate-600 dark:text-zinc-300 shrink-0 disabled:opacity-50"
                          title="Buat atau perbarui indeks vektor semantik (gemini-embedding-2)"
                        >
                          {indexingDocId === doc.id
                            ? 'Mengindeks…'
                            : vStatus?.ready
                            ? `Vektor ${vStatus.indexedChunks}/${vStatus.totalChunks}`
                            : 'Indeks Vektor'}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>

          {/* Messages Stream */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5 min-h-[320px]">
            {loadingDetail ? (
              <div className="flex items-center justify-center py-24 text-xs text-slate-400 gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />
                <span>Memuat percakapan…</span>
              </div>
            ) : messages.length === 0 ? (
              <div className="flex flex-col items-center justify-center text-center py-12 px-4 space-y-4">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-violet-600 to-blue-600 flex items-center justify-center text-white">
                  <GraduationCap className="w-6 h-6" />
                </div>
                <div className="space-y-1 max-w-md">
                  <h3 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
                    Tanya Profesor AI Pribadi Anda
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 leading-relaxed">
                    Ajukan pertanyaan tentang buku, kitab Arab, istilah sulit, atau minta perbandingan konsep. Setiap jawaban dari dokumen dilengkapi nomor halaman dan tombol View Source.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full max-w-xl pt-2">
                  {[
                    'Jelaskan pokok pembahasan utama dalam dokumen ini.',
                    'Apa saja istilah penting beserta definisi dan halamannya?',
                    'Terjemahkan dan jelaskan nahwu serta i’rab dari teks Arab pada kitab ini.',
                    'Buat 5 pertanyaan latihan untuk persiapan ujian.',
                  ].map((s, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setComposer(s)}
                      className="text-left px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#141722] hover:border-indigo-400 text-xs text-slate-700 dark:text-zinc-300 transition-colors"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <ChatMessageBubble
                  key={msg.id}
                  message={msg}
                  isStreaming={isStreaming && msg.id === streamingMsgId}
                  isLastAssistant={msg.id === lastAssistantId}
                  onCopy={(id, txt) => void handleCopy(id, txt)}
                  copiedId={copiedId}
                  onRegenerate={() => void runStreamTurn({ regenerate: true })}
                  onViewSource={onViewSource}
                />
              ))
            )}

            {thinkingLabel && (
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-violet-600 to-blue-600 flex items-center justify-center text-white shrink-0">
                  <Loader2 className="w-4 h-4 animate-spin" />
                </div>
                <div className="rounded-xl border border-indigo-200/70 dark:border-indigo-500/30 bg-indigo-50/70 dark:bg-indigo-950/30 px-4 py-2.5 text-xs text-indigo-800 dark:text-indigo-200 flex items-center gap-2">
                  <MessageSquareText className="w-3.5 h-3.5" />
                  <span>{thinkingLabel}</span>
                </div>
              </div>
            )}

            <div ref={endRef} />
          </div>

          {/* Smart Chat Tools + Arabic Helper + Composer */}
          <div className="p-3 sm:p-4 border-t border-slate-200 dark:border-white/[0.06] bg-white dark:bg-[#101219] space-y-2.5">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {SMART_TOOLS.map((tool) => {
                const Icon = tool.icon;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    disabled={isStreaming}
                    onClick={() => handleSmartTool(tool)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-lg border border-slate-200 dark:border-zinc-700/80 bg-slate-50 dark:bg-[#161923] hover:border-indigo-400 text-slate-700 dark:text-zinc-200 disabled:opacity-40 whitespace-nowrap shrink-0 transition-colors"
                  >
                    <Icon className="w-3 h-3 text-indigo-500" />
                    <span>{tool.label}</span>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => setShowArabicMenu((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-lg border whitespace-nowrap shrink-0 transition-colors ${
                  showArabicMenu
                    ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300'
                    : 'border-slate-200 dark:border-zinc-700/80 bg-slate-50 dark:bg-[#161923] text-slate-700 dark:text-zinc-200 hover:border-indigo-400'
                }`}
              >
                <Languages className="w-3 h-3 text-indigo-500" />
                <span>Kitab Arab</span>
              </button>
            </div>

            {showArabicMenu && (
              <div className="flex flex-wrap gap-1.5">
                {ARABIC_QUICK_PROMPTS.map((p, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      setComposer(p);
                      setShowArabicMenu(false);
                    }}
                    className="px-2.5 py-1 text-[11px] rounded-md bg-indigo-50/70 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-500/20"
                  >
                    {p}
                  </button>
                ))}
              </div>
            )}

            <form onSubmit={handleSubmit} className="flex items-end gap-2">
              <label htmlFor="ai-study-chat-input" className="sr-only">
                Ketik pertanyaan untuk Profesor AI
              </label>
              <textarea
                id="ai-study-chat-input"
                rows={2}
                value={composer}
                onChange={(e) => setComposer(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSubmit(e);
                  }
                }}
                placeholder="Tanya materi, kitab Arab (RTL otomatis), perbandingan konsep, atau pertanyaan lanjutan..."
                className="flex-1 resize-none rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#161923] px-3.5 py-2.5 text-sm text-slate-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
              />
              {isStreaming ? (
                <button
                  type="button"
                  onClick={() => abortRef.current?.abort()}
                  className="inline-flex items-center gap-1.5 px-4 h-[46px] text-xs font-medium rounded-xl bg-red-600 hover:bg-red-500 text-white whitespace-nowrap shrink-0"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>Stop</span>
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!composer.trim()}
                  className="inline-flex items-center gap-1.5 px-4 h-[46px] text-xs font-medium rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white disabled:opacity-40 whitespace-nowrap shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Kirim</span>
                </button>
              )}
            </form>
          </div>
        </section>
      </div>
    </div>
  );
}
