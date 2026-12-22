import { useEffect, useMemo, useState } from 'react';
import { Copy, ExternalLink, Loader2, Printer, Search, Sparkles, Trash2 } from 'lucide-react';
import {
  deleteQuestionSetApi,
  fetchQuestionSetDetail,
  fetchQuestionSets,
  generateQuestionSetApi,
} from '../lib/apiClient';
import { formatQuestionSetPlainText } from '../lib/learningExports';
import type {
  QuestionBankSet,
  QuestionBankSetSummary,
  StudyDocument,
  StudyQuestionCategory,
} from '../types';

const CAT_LABELS: Record<StudyQuestionCategory, string> = {
  comprehension: 'Pemahaman',
  analysis: 'Analisis',
  critical: 'Kritis',
  discussion: 'Diskusi',
  memorization: 'Hafalan',
  exam_prep: 'Persiapan Ujian',
};

interface QuestionGeneratorPageProps {
  documents: StudyDocument[];
  onViewSource: (docId: string, pageNumber: number) => void;
  onNotify: (type: 'success' | 'info' | 'error', text: string) => void;
}

export function QuestionGeneratorPage({
  documents,
  onViewSource,
  onNotify,
}: QuestionGeneratorPageProps) {
  const readyDocs = useMemo(
    () => documents.filter((d) => d.processingStatus === 'completed' || (d.totalPages ?? 0) > 0),
    [documents]
  );

  const [sets, setSets] = useState<QuestionBankSetSummary[]>([]);
  const [activeSet, setActiveSet] = useState<QuestionBankSet | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [docId, setDocId] = useState('');
  const [chapter, setChapter] = useState('');
  const [folder, setFolder] = useState('Umum');
  const [count, setCount] = useState(9);
  const [categories, setCategories] = useState<StudyQuestionCategory[]>([
    'comprehension',
    'analysis',
    'critical',
    'discussion',
    'memorization',
    'exam_prep',
  ]);
  const [customText, setCustomText] = useState('');

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetchQuestionSets();
        setSets(res.items);
        if (res.items[0]) {
          const det = await fetchQuestionSetDetail(res.items[0].id);
          setActiveSet(det.item);
        }
      } catch {
        // Ignore empty
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    if (!docId && readyDocs[0]?.id) setDocId(readyDocs[0].id);
  }, [readyDocs, docId]);

  const toggleCat = (c: StudyQuestionCategory) => {
    setCategories((prev) =>
      prev.includes(c) ? (prev.length > 1 ? prev.filter((x) => x !== c) : prev) : [...prev, c]
    );
  };

  const handleGenerate = async () => {
    if (!docId && !customText.trim()) {
      onNotify('info', 'Pilih dokumen atau masukkan teks materi terlebih dahulu.');
      return;
    }
    setGenerating(true);
    try {
      const res = await generateQuestionSetApi({
        docId: docId || null,
        chapterFilter: chapter.trim() || null,
        customText: customText.trim() || null,
        categories,
        count,
        folder: folder.trim() || 'Umum',
      });
      setActiveSet(res.item);
      setSets((prev) => [
        {
          id: res.item.id,
          title: res.item.title,
          folder: res.item.folder,
          documentTitle: res.item.documentTitle,
          questionCount: res.item.questions.length,
          createdAt: res.item.createdAt,
          updatedAt: res.item.updatedAt,
        },
        ...prev,
      ]);
      onNotify('success', `${res.item.questions.length} pertanyaan belajar berhasil dibuat.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal membuat pertanyaan belajar.');
    } finally {
      setGenerating(false);
    }
  };

  const handleOpenSet = async (id: string) => {
    try {
      const det = await fetchQuestionSetDetail(id);
      setActiveSet(det.item);
    } catch {
      onNotify('error', 'Gagal membuka koleksi pertanyaan.');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteQuestionSetApi(id);
      const next = sets.filter((s) => s.id !== id);
      setSets(next);
      if (activeSet?.id === id) setActiveSet(null);
      onNotify('success', 'Koleksi pertanyaan dihapus.');
    } catch {
      onNotify('error', 'Gagal menghapus koleksi pertanyaan.');
    }
  };

  const filteredSets = sets.filter(
    (s) =>
      !searchQuery.trim() ||
      s.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      s.folder.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 no-print">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100">
            Question Generator
          </h1>
          <p className="text-sm text-slate-600 dark:text-zinc-400 mt-1">
            Hasilkan pertanyaan pemahaman, analisis, kritis, diskusi, hafalan, dan persiapan ujian lengkap dengan referensi halaman.
          </p>
        </div>
        {activeSet && (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(formatQuestionSetPlainText(activeSet));
                onNotify('success', 'Daftar pertanyaan disalin.');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg border border-zinc-700 text-zinc-200"
            >
              <Copy className="w-3.5 h-3.5" /> Salin
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg border border-zinc-700 text-zinc-200"
            >
              <Printer className="w-3.5 h-3.5" /> Cetak PDF
            </button>
          </div>
        )}
      </div>

      {/* Generator Controls */}
      <section className="no-print rounded-2xl border border-indigo-500/30 bg-[#10121C] p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <select
            value={docId}
            onChange={(e) => setDocId(e.target.value)}
            className="md:col-span-2 rounded-lg border border-zinc-700 bg-[#161923] px-3 py-2 text-xs text-zinc-100"
          >
            <option value="">Teks bebas / tempel manual</option>
            {readyDocs.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title} ({d.totalPages || 1} hal.)
              </option>
            ))}
          </select>
          <input
            type="text"
            value={chapter}
            onChange={(e) => setChapter(e.target.value)}
            placeholder="Filter bab (opsional)"
            className="rounded-lg border border-zinc-700 bg-[#161923] px-3 py-2 text-xs text-zinc-100"
          />
          <div className="grid grid-cols-2 gap-2">
            <input
              type="number"
              min={4}
              max={18}
              value={count}
              onChange={(e) => setCount(Math.max(4, Math.min(18, Number(e.target.value) || 9)))}
              className="rounded-lg border border-zinc-700 bg-[#161923] px-3 py-2 text-xs text-zinc-100"
            />
            <input
              type="text"
              value={folder}
              onChange={(e) => setFolder(e.target.value)}
              placeholder="Folder"
              className="rounded-lg border border-zinc-700 bg-[#161923] px-3 py-2 text-xs text-zinc-100"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(CAT_LABELS) as StudyQuestionCategory[]).map((c) => {
            const active = categories.includes(c);
            return (
              <button
                key={c}
                type="button"
                onClick={() => toggleCat(c)}
                className={`px-3 py-1 rounded-lg text-[11px] border ${
                  active ? 'border-indigo-500 bg-indigo-500/20 text-indigo-200' : 'border-zinc-700 text-zinc-400'
                }`}
              >
                {CAT_LABELS[c]}
              </button>
            );
          })}
        </div>

        {!docId && (
          <textarea
            rows={3}
            value={customText}
            onChange={(e) => setCustomText(e.target.value)}
            placeholder="Tempel teks materi atau kitab di sini..."
            className="w-full rounded-lg border border-zinc-700 bg-[#161923] p-3 text-xs text-zinc-100"
          />
        )}

        <div className="flex justify-end">
          <button
            type="button"
            disabled={generating}
            onClick={() => void handleGenerate()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-gradient-to-r from-violet-600 to-indigo-600 text-white disabled:opacity-50"
          >
            {generating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            <span>{generating ? 'Membuat Pertanyaan…' : 'Generate Pertanyaan'}</span>
          </button>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <aside className="lg:col-span-4 no-print rounded-xl border border-white/[0.08] bg-[#101219] p-4 space-y-3">
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-2 text-zinc-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari koleksi..."
              className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-zinc-800 bg-[#151822] text-xs text-zinc-100"
            />
          </div>
          {loading ? (
            <p className="text-xs text-zinc-500">Memuat…</p>
          ) : filteredSets.length === 0 ? (
            <p className="text-xs text-zinc-500">Belum ada koleksi pertanyaan.</p>
          ) : (
            <div className="space-y-1.5 max-h-[420px] overflow-y-auto">
              {filteredSets.map((s) => (
                <div
                  key={s.id}
                  className={`flex items-start justify-between gap-2 p-2.5 rounded-lg border ${
                    activeSet?.id === s.id
                      ? 'border-indigo-500 bg-indigo-500/15'
                      : 'border-transparent hover:bg-white/[0.03]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void handleOpenSet(s.id)}
                    className="text-left min-w-0 flex-1"
                  >
                    <p className="text-xs font-medium text-zinc-100 truncate">{s.title}</p>
                    <p className="text-[10px] text-zinc-500 mt-0.5">
                      {s.folder} · {s.questionCount} pertanyaan
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(s.id)}
                    className="p-1 text-zinc-500 hover:text-red-400"
                    aria-label="Hapus koleksi pertanyaan"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </aside>

        <section className="lg:col-span-8 space-y-3">
          {!activeSet ? (
            <div className="rounded-xl border border-dashed border-zinc-700 p-10 text-center text-xs text-zinc-400">
              Pilih koleksi pertanyaan atau buat baru dari dokumen Anda.
            </div>
          ) : (
            <>
              <h2 className="text-base font-semibold text-zinc-100">{activeSet.title}</h2>
              {activeSet.questions.map((q, idx) => (
                <article
                  key={q.id}
                  className="rounded-xl border border-white/[0.08] bg-[#101219] p-4 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 font-medium">
                      {CAT_LABELS[q.category]}
                    </span>
                    {q.pageRef && activeSet.docId ? (
                      <button
                        type="button"
                        onClick={() => onViewSource(activeSet.docId!, q.pageRef!)}
                        className="no-print inline-flex items-center gap-1 text-indigo-400 hover:underline font-mono"
                      >
                        <ExternalLink className="w-3 h-3" /> hal. {q.pageRef}
                      </button>
                    ) : q.pageRef ? (
                      <span className="font-mono text-zinc-500">hal. {q.pageRef}</span>
                    ) : null}
                  </div>
                  <p className="text-sm font-medium text-zinc-100 leading-relaxed">
                    {idx + 1}. {q.question}
                  </p>
                  {q.arabicExcerpt && (
                    <p dir="rtl" className="font-arabic text-lg text-indigo-300 text-right">
                      {q.arabicExcerpt}
                    </p>
                  )}
                  <details className="text-xs text-zinc-400">
                    <summary className="cursor-pointer text-zinc-300 hover:text-indigo-300">
                      Lihat Petunjuk &amp; Kerangka Jawaban
                    </summary>
                    <p className="mt-2">
                      <strong className="text-zinc-200">Petunjuk:</strong> {q.hint}
                    </p>
                    <p className="mt-1">
                      <strong className="text-zinc-200">Kerangka Jawaban:</strong> {q.suggestedAnswerOutline}
                    </p>
                  </details>
                </article>
              ))}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
