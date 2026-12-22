import { useState } from 'react';
import { BookOpen, ExternalLink, Info, Loader2, Sparkles } from 'lucide-react';
import { generateKitabSyarahApi } from '../../lib/apiClient';
import type { ArabicSourceRef, KitabSyarahResult, SyarahLevel } from '../../types';

const LEVELS: Array<{ id: SyarahLevel; label: string; desc: string }> = [
  { id: 'sederhana', label: 'Sederhana', desc: 'Ramah pemula' },
  { id: 'menengah', label: 'Menengah', desc: 'Mahasiswa / santri' },
  { id: 'mendalam', label: 'Mendalam', desc: 'Kaidah & nuansa lafaz' },
  { id: 'akademik', label: 'Syarah Akademik', desc: 'Kritis & sistematis' },
];

interface ArabicSyarahPanelProps {
  text: string;
  sourceRef: ArabicSourceRef;
  onViewSource?: (docId: string, pageNumber: number) => void;
  onNotify: (type: 'success' | 'info' | 'error', text: string) => void;
}

export function ArabicSyarahPanel({
  text,
  sourceRef,
  onViewSource,
  onNotify,
}: ArabicSyarahPanelProps) {
  const [level, setLevel] = useState<SyarahLevel>('menengah');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<KitabSyarahResult | null>(null);

  const handleRun = async () => {
    if (!text.trim()) {
      onNotify('info', 'Masukkan atau analisis teks kitab terlebih dahulu.');
      return;
    }
    setLoading(true);
    try {
      const res = await generateKitabSyarahApi({
        text: text.trim(),
        level,
        sourceRef,
      });
      setResult(res.syarah);
      onNotify('success', `Syarah tingkat ${level} berhasil disusun.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menyusun syarah kitab.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {LEVELS.map((lv) => (
          <button
            key={lv.id}
            type="button"
            onClick={() => setLevel(lv.id)}
            className={`p-3 rounded-xl border text-left transition-colors ${
              level === lv.id
                ? 'border-indigo-500 bg-indigo-500/12 text-slate-900 dark:text-white'
                : 'border-slate-200 dark:border-white/[0.07] bg-slate-50/50 dark:bg-white/[0.02] text-slate-700 dark:text-zinc-300'
            }`}
          >
            <p className="text-xs font-semibold">{lv.label}</p>
            <p className="text-[10px] text-slate-500 dark:text-zinc-400 mt-0.5">{lv.desc}</p>
          </button>
        ))}
      </div>

      <button
        type="button"
        disabled={loading || !text.trim()}
        onClick={() => void handleRun()}
        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-medium"
      >
        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
        <span>Susun Syarah Kitab ({LEVELS.find((l) => l.id === level)?.label})</span>
      </button>

      {!result ? (
        <div className="p-8 rounded-xl border border-dashed border-slate-300 dark:border-white/[0.1] text-center text-xs text-slate-500 dark:text-zinc-400">
          Pilih tingkat penjelasan lalu klik <strong>Susun Syarah Kitab</strong> untuk menguraikan maksud penulis, istilah sulit, kaidah bahasa, dan hubungan pembahasan.
        </div>
      ) : (
        <div className="space-y-4">
          {/* Original Source Separation Badge */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#0B0D14] border border-slate-200 dark:border-white/[0.08] space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                <BookOpen className="w-3.5 h-3.5" />
                <span>
                  {result.sourceRef.isFromDocument
                    ? `Kutipan Asli Kitab: ${result.sourceRef.documentTitle ?? ''}${result.sourceRef.pageNumber ? ` · Hal ${result.sourceRef.pageNumber}` : ''}`
                    : 'Teks Asli Pengguna (Input Langsung)'}
                </span>
              </span>
              {result.sourceRef.isFromDocument && result.sourceRef.docId && result.sourceRef.pageNumber && onViewSource && (
                <button
                  type="button"
                  onClick={() => onViewSource(result.sourceRef.docId!, result.sourceRef.pageNumber!)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-500/10 border border-blue-500/25 text-[10px] font-medium text-blue-600 dark:text-blue-300 hover:bg-blue-500/20"
                >
                  <span>View Source</span>
                  <ExternalLink className="w-2.5 h-2.5" />
                </button>
              )}
            </div>
            <p dir="rtl" className="font-arabic text-xl text-slate-900 dark:text-zinc-50 leading-loose">
              {result.originalText}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.02] space-y-1.5">
              <h4 className="text-xs font-semibold text-indigo-600 dark:text-indigo-300">Maksud Penulis (Penjelasan AI)</h4>
              <p className="text-xs text-slate-700 dark:text-zinc-300 leading-relaxed">{result.authorIntent}</p>
            </div>
            <div className="p-4 rounded-xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.02] space-y-1.5">
              <h4 className="text-xs font-semibold text-violet-600 dark:text-violet-300">Makna Keseluruhan</h4>
              <p className="text-xs text-slate-700 dark:text-zinc-300 leading-relaxed">{result.overallMeaning}</p>
            </div>
          </div>

          {result.paragraphBreakdown.length > 0 && (
            <div className="space-y-2.5">
              <h4 className="text-xs font-semibold text-slate-900 dark:text-zinc-100">Uraian Per Penggalan / Paragraf</h4>
              {result.paragraphBreakdown.map((item, idx) => (
                <div key={idx} className="p-4 rounded-xl border border-slate-200 dark:border-white/[0.07] bg-slate-50/50 dark:bg-white/[0.02] space-y-2">
                  <p dir="rtl" className="font-arabic text-xl text-slate-900 dark:text-zinc-100 leading-loose border-r-2 border-indigo-500 pr-3">
                    {item.arabicExcerpt}
                  </p>
                  <p className="text-xs text-slate-700 dark:text-zinc-300 leading-relaxed">{item.explanation}</p>
                </div>
              ))}
            </div>
          )}

          {result.difficultTerms.length > 0 && (
            <div className="p-4 rounded-xl border border-slate-200 dark:border-white/[0.07] space-y-2">
              <h4 className="text-xs font-semibold text-slate-900 dark:text-zinc-100">Istilah Sulit</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {result.difficultTerms.map((t, i) => (
                  <div key={i} className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B0D14] border border-slate-200/70 dark:border-white/[0.06]">
                    <p dir="rtl" className="font-arabic text-lg text-indigo-600 dark:text-indigo-300">{t.term}</p>
                    <p className="text-xs text-slate-600 dark:text-zinc-300 mt-1">{t.explanation}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {result.grammarHighlights.length > 0 && (
              <div className="p-4 rounded-xl border border-slate-200 dark:border-white/[0.07] space-y-1.5">
                <h4 className="text-xs font-semibold text-slate-900 dark:text-zinc-100">Kaidah yang Digunakan</h4>
                <ul className="list-disc list-inside space-y-1 text-xs text-slate-600 dark:text-zinc-300">
                  {result.grammarHighlights.map((g, i) => <li key={i}>{g}</li>)}
                </ul>
              </div>
            )}
            {result.examples.length > 0 && (
              <div className="p-4 rounded-xl border border-slate-200 dark:border-white/[0.07] space-y-1.5">
                <h4 className="text-xs font-semibold text-slate-900 dark:text-zinc-100">Contoh Penerapan</h4>
                <ul className="list-disc list-inside space-y-1 text-xs text-slate-600 dark:text-zinc-300">
                  {result.examples.map((ex, i) => <li key={i}>{ex}</li>)}
                </ul>
              </div>
            )}
          </div>

          <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-800 dark:text-amber-200 flex items-start gap-2 leading-relaxed">
            <Info className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <strong>Pemisahan Sumber & Pengetahuan Eksternal: </strong>
              {result.externalKnowledgeNotice}
              {result.comparativeNote ? ` · Perbandingan: ${result.comparativeNote}` : ''}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
