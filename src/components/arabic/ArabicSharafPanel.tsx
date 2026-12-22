import { useState } from 'react';
import { Loader2, Search, Sparkles } from 'lucide-react';
import { analyzeArabicSharafApi } from '../../lib/apiClient';
import type { SharafAnalysisResult } from '../../types';

interface ArabicSharafPanelProps {
  suggestedWords: string[];
  contextText: string;
  onNotify: (type: 'success' | 'info' | 'error', text: string) => void;
}

export function ArabicSharafPanel({
  suggestedWords,
  contextText,
  onNotify,
}: ArabicSharafPanelProps) {
  const [wordInput, setWordInput] = useState(suggestedWords[0] || '');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<SharafAnalysisResult | null>(null);
  const [activeTable, setActiveTable] = useState<'istilahi' | 'lughawi'>('istilahi');

  const handleAnalyze = async (target?: string) => {
    const clean = (target ?? wordInput).trim();
    if (!clean) {
      onNotify('info', 'Masukkan kata Arab terlebih dahulu untuk analisis sharaf.');
      return;
    }
    if (target) setWordInput(target);
    setLoading(true);
    try {
      const res = await analyzeArabicSharafApi(clean, contextText);
      setResult(res.sharaf);
      onNotify('success', 'Analisis sharaf dan tabel tasrif selesai.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menganalisis sharaf.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            dir="rtl"
            value={wordInput}
            onChange={(e) => setWordInput(e.target.value)}
            placeholder="كَتَبَ / عِلْمٌ / مُعَلِّمٌ"
            className="w-full font-arabic text-lg rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#0B0D14] text-slate-900 dark:text-zinc-100 pl-9 pr-4 py-2"
          />
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void handleAnalyze()}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-medium whitespace-nowrap shrink-0"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
          <span>Analisis Sharaf & Tasrif</span>
        </button>
      </div>

      {suggestedWords.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5" dir="rtl">
          <span dir="ltr" className="text-[11px] text-slate-500 dark:text-zinc-400 ml-1">
            Kata cepat:
          </span>
          {suggestedWords.slice(0, 12).map((w, idx) => (
            <button
              key={`${w}-${idx}`}
              type="button"
              onClick={() => void handleAnalyze(w)}
              className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] hover:border-indigo-500/50 font-arabic text-base text-slate-800 dark:text-zinc-100"
            >
              {w}
            </button>
          ))}
        </div>
      )}

      {!result ? (
        <div className="p-8 rounded-xl border border-dashed border-slate-300 dark:border-white/[0.1] text-center text-xs text-slate-500 dark:text-zinc-400">
          Pilih salah satu kata dari teks analisis atau ketik kata Arab untuk melihat akar kata, wazan, bentuk turunan, Tasrif Istilahi, dan Tasrif Lughawi (14 dhamir).
        </div>
      ) : (
        <div className="space-y-5">
          {/* Core Identity */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0B0D14] border border-slate-200 dark:border-white/[0.07]">
              <p className="text-[10px] text-slate-500">Kata Target</p>
              <p dir="rtl" className="font-arabic text-2xl text-slate-900 dark:text-zinc-50 mt-0.5">{result.inputWord}</p>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0B0D14] border border-slate-200 dark:border-white/[0.07]">
              <p className="text-[10px] text-slate-500">Akar Kata (Jadzr)</p>
              <p dir="rtl" className="font-arabic text-2xl text-indigo-600 dark:text-indigo-300 mt-0.5">{result.root}</p>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0B0D14] border border-slate-200 dark:border-white/[0.07]">
              <p className="text-[10px] text-slate-500">Wazan</p>
              <p dir="rtl" className="font-arabic text-2xl text-violet-600 dark:text-violet-300 mt-0.5">{result.wazan}</p>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0B0D14] border border-slate-200 dark:border-white/[0.07]">
              <p className="text-[10px] text-slate-500">Kelas Kata</p>
              <p className="text-sm font-semibold text-slate-900 dark:text-zinc-100 mt-1">{result.wordClass}</p>
            </div>
          </div>

          {/* Forms Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
            {[
              ['Fi\'il Madhi', result.forms.fiilMadhi],
              ['Fi\'il Mudhari\'', result.forms.fiilMudhari],
              ['Fi\'il Amr', result.forms.fiilAmr],
              ['Fi\'il Nahy', result.forms.fiilNahy],
              ['Mashdar', result.forms.mashdar],
              ['Isim Fa\'il', result.forms.isimFail],
              ['Isim Maf\'ul', result.forms.isimMaful],
              ['Isim Zaman/Makan', result.forms.isimZamanMakan],
              ['Isim Alat', result.forms.isimAlat],
              ['Mufrad', result.forms.mufrad],
              ['Mutsanna', result.forms.mutsanna],
              ['Jamak', result.forms.jamak],
            ].map(([label, val]) => (
              <div
                key={label}
                className="p-3 rounded-xl border border-slate-200 dark:border-white/[0.06] bg-white dark:bg-white/[0.02]"
              >
                <p className="text-[10px] text-slate-500 dark:text-zinc-400">{label}</p>
                <p dir="rtl" className="font-arabic text-lg text-slate-900 dark:text-zinc-100 mt-0.5">
                  {val || '—'}
                </p>
              </div>
            ))}
          </div>

          {result.morphologicalChanges && (
            <div className="p-3.5 rounded-xl bg-indigo-500/5 border border-indigo-500/20 text-xs text-slate-700 dark:text-zinc-300 leading-relaxed">
              <strong className="text-indigo-700 dark:text-indigo-300">Perubahan Morfologi (I&apos;lal / Ziyadah / Bentuk): </strong>
              {result.morphologicalChanges}
            </div>
          )}

          {/* Tasrif Tables */}
          <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] overflow-hidden">
            <div className="flex items-center gap-1 p-2 border-b border-slate-200 dark:border-white/[0.06] bg-slate-50 dark:bg-white/[0.02]">
              <button
                type="button"
                onClick={() => setActiveTable('istilahi')}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg ${
                  activeTable === 'istilahi'
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-600 dark:text-zinc-400 hover:bg-slate-200/60 dark:hover:bg-white/[0.05]'
                }`}
              >
                Tasrif Istilahi
              </button>
              <button
                type="button"
                onClick={() => setActiveTable('lughawi')}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg ${
                  activeTable === 'lughawi'
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-600 dark:text-zinc-400 hover:bg-slate-200/60 dark:hover:bg-white/[0.05]'
                }`}
              >
                Tasrif Lughawi (14 Dhamir)
              </button>
            </div>

            <div className="overflow-x-auto">
              {activeTable === 'istilahi' ? (
                <table className="w-full text-xs">
                  <thead className="bg-slate-50/70 dark:bg-white/[0.02] text-slate-500 dark:text-zinc-400">
                    <tr>
                      <th className="text-left px-4 py-2.5 font-medium">Shighah / Istilah</th>
                      <th className="text-right px-4 py-2.5 font-medium">Bentuk Arab</th>
                      <th className="text-left px-4 py-2.5 font-medium">Makna</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-white/[0.05]">
                    {result.tasrifIstilahi.map((row, idx) => (
                      <tr key={idx}>
                        <td className="px-4 py-2.5 font-medium text-slate-800 dark:text-zinc-200">{row.term}</td>
                        <td dir="rtl" className="px-4 py-2.5 font-arabic text-xl text-slate-900 dark:text-zinc-50 text-right">{row.arabic}</td>
                        <td className="px-4 py-2.5 text-slate-600 dark:text-zinc-400">{row.meaning}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <table className="w-full text-xs">
                  <thead className="bg-slate-50/70 dark:bg-white/[0.02] text-slate-500 dark:text-zinc-400">
                    <tr>
                      <th className="text-right px-4 py-2.5 font-medium">Dhamir</th>
                      <th className="text-left px-4 py-2.5 font-medium">Keterangan</th>
                      <th className="text-right px-4 py-2.5 font-medium">Madhi</th>
                      <th className="text-right px-4 py-2.5 font-medium">Mudhari&apos;</th>
                      <th className="text-right px-4 py-2.5 font-medium">Amr</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-white/[0.05]">
                    {result.tasrifLughawi.map((row, idx) => (
                      <tr key={idx}>
                        <td dir="rtl" className="px-4 py-2 font-arabic text-lg text-indigo-600 dark:text-indigo-300 text-right">{row.dhamir}</td>
                        <td className="px-4 py-2 text-slate-600 dark:text-zinc-400">{row.label}</td>
                        <td dir="rtl" className="px-4 py-2 font-arabic text-lg text-slate-900 dark:text-zinc-100 text-right">{row.madhi}</td>
                        <td dir="rtl" className="px-4 py-2 font-arabic text-lg text-slate-900 dark:text-zinc-100 text-right">{row.mudhari}</td>
                        <td dir="rtl" className="px-4 py-2 font-arabic text-lg text-slate-900 dark:text-zinc-100 text-right">{row.amr}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          {result.caveat && (
            <p className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-xl p-3">
              {result.caveat}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
