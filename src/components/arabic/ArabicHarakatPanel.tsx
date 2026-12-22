import { useState } from 'react';
import { AlertCircle, CheckCircle2, Copy, Loader2, Save, Sparkles } from 'lucide-react';
import { generateArabicHarakatApi, updateArabicAnalysisHarakatApi } from '../../lib/apiClient';
import type { HarakatResult } from '../../types';

interface ArabicHarakatPanelProps {
  initialText: string;
  analysisId?: string | null;
  onHarakatSaved?: (vocalizedText: string) => void;
  onNotify: (type: 'success' | 'info' | 'error', text: string) => void;
}

export function ArabicHarakatPanel({
  initialText,
  analysisId,
  onHarakatSaved,
  onNotify,
}: ArabicHarakatPanelProps) {
  const [sourceText, setSourceText] = useState(initialText);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<HarakatResult | null>(null);
  const [editedVocalized, setEditedVocalized] = useState('');

  const handleGenerate = async () => {
    const clean = sourceText.trim();
    if (!clean) {
      onNotify('info', 'Masukkan teks Arab tanpa harakat terlebih dahulu.');
      return;
    }
    setLoading(true);
    try {
      const res = await generateArabicHarakatApi(clean);
      setResult(res.harakat);
      setEditedVocalized(res.harakat.vocalizedText);
      onNotify('success', 'Pemberian harakat otomatis selesai. Anda dapat mengedit hasilnya.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memberi harakat.');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!analysisId || !editedVocalized.trim()) {
      onHarakatSaved?.(editedVocalized.trim());
      onNotify('success', 'Perubahan harakat diterapkan pada tampilan aktif.');
      return;
    }
    setSaving(true);
    try {
      await updateArabicAnalysisHarakatApi(analysisId, editedVocalized.trim());
      onHarakatSaved?.(editedVocalized.trim());
      onNotify('success', 'Teks berharakat yang telah diedit berhasil disimpan.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menyimpan edit harakat.');
    } finally {
      setSaving(false);
    }
  };

  const handleCopy = () => {
    void navigator.clipboard.writeText(editedVocalized || result?.vocalizedText || '');
    onNotify('success', 'Teks berharakat disalin ke clipboard.');
  };

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400">
          Teks Arab Asli (Gundul / Sebagian Berharakat)
        </label>
        <textarea
          dir="rtl"
          rows={3}
          value={sourceText}
          onChange={(e) => setSourceText(e.target.value)}
          placeholder="اكتب النص العربي بدون تشكيل هنا..."
          className="w-full font-arabic text-xl leading-loose rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#0B0D14] text-slate-900 dark:text-zinc-100 p-4"
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => void handleGenerate()}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-medium"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            <span>Beri Harakat Otomatis (AI)</span>
          </button>
          {initialText && sourceText !== initialText && (
            <button
              type="button"
              onClick={() => setSourceText(initialText)}
              className="text-xs text-indigo-500 hover:underline"
            >
              Pakai teks aktif
            </button>
          )}
        </div>
      </div>

      {result && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#0B0D14] border border-slate-200 dark:border-white/[0.08]">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400 mb-2">
                Sebelum Harakat (Asli)
              </p>
              <p dir="rtl" className="font-arabic text-2xl text-slate-800 dark:text-zinc-200 leading-loose whitespace-pre-wrap">
                {result.originalText}
              </p>
            </div>

            <div className="p-4 rounded-xl bg-indigo-500/5 border border-indigo-500/25 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                  Sesudah Harakat (Dapat Diedit)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] border border-slate-200 dark:border-zinc-700 hover:bg-white dark:hover:bg-zinc-800 text-slate-600 dark:text-zinc-300"
                  >
                    <Copy className="w-3 h-3" />
                    <span>Salin</span>
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSaveEdit()}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] bg-indigo-600 hover:bg-indigo-500 text-white"
                  >
                    <Save className="w-3 h-3" />
                    <span>{saving ? 'Menyimpan…' : 'Simpan Edit'}</span>
                  </button>
                </div>
              </div>
              <textarea
                dir="rtl"
                rows={4}
                value={editedVocalized}
                onChange={(e) => setEditedVocalized(e.target.value)}
                className="w-full font-arabic text-2xl text-slate-900 dark:text-zinc-50 leading-loose bg-white dark:bg-[#0B0D14] rounded-lg border border-indigo-500/25 p-3"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs">
            {result.skeletonPreserved ? (
              <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Susunan huruf dan kata asli terjaga persis.
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-amber-600 dark:text-amber-300">
                <AlertCircle className="w-3.5 h-3.5" />
                Terdeteksi sedikit perbedaan susunan huruf dibanding teks asli — mohon periksa kembali hasil edit.
              </span>
            )}
          </div>

          {result.alternatives.length > 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] p-4 space-y-3">
              <h4 className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                Alternatif Bacaan Harakat & Perbedaan Makna
              </h4>
              <div className="space-y-2.5">
                {result.alternatives.map((alt, idx) => (
                  <div key={idx} className="p-3 rounded-lg bg-slate-50 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/[0.06] space-y-1.5">
                    <div className="flex flex-wrap items-center gap-3" dir="rtl">
                      <span className="font-arabic text-lg text-indigo-600 dark:text-indigo-300">{alt.optionA}</span>
                      <span dir="ltr" className="text-[10px] text-slate-400">vs</span>
                      <span className="font-arabic text-lg text-violet-600 dark:text-violet-300">{alt.optionB}</span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-zinc-300 leading-relaxed">{alt.differenceExplanation}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {result.grammarNotes.length > 0 && (
            <div className="p-4 rounded-xl border border-slate-200 dark:border-white/[0.08] space-y-2">
              <h4 className="text-xs font-semibold text-slate-900 dark:text-zinc-100">Pertimbangan Kaidah Nahwu & Sharaf</h4>
              <ul className="space-y-1 text-xs text-slate-600 dark:text-zinc-300 list-disc list-inside">
                {result.grammarNotes.map((n, i) => (
                  <li key={i}>{n}</li>
                ))}
              </ul>
            </div>
          )}

          <p className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-xl p-3 leading-relaxed">
            <strong>Catatan Akurasi: </strong>{result.disclaimer}
          </p>
        </div>
      )}
    </div>
  );
}
