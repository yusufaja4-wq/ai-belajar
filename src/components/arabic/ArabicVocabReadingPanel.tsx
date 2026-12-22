import { useEffect, useRef, useState } from 'react';
import {
  Layers,
  Loader2,
  Mic,
  Plus,
  RotateCcw,
  Search,
  Square,
  Star,
  Trash2,
} from 'lucide-react';
import {
  addArabicVocabApi,
  deleteArabicVocabApi,
  evaluateReadingPracticeApi,
  fetchArabicVocabApi,
  fetchReadingPracticeLogsApi,
  toggleArabicVocabFavoriteApi,
} from '../../lib/apiClient';
import { createId } from '../../store/useAppState';
import type { ArabicVocabItem, FlashcardItem, ReadingPracticeResult } from '../../types';

// ---- Vocabulary Builder Panel ----

interface ArabicVocabPanelProps {
  onAddFlashcard: (card: FlashcardItem) => void;
  onNotify: (type: 'success' | 'info' | 'error', text: string) => void;
}

export function ArabicVocabPanel({ onAddFlashcard, onNotify }: ArabicVocabPanelProps) {
  const [vocab, setVocab] = useState<ArabicVocabItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [adding, setAdding] = useState(false);
  const [wordInput, setWordInput] = useState('');
  const [search, setSearch] = useState('');
  const [onlyFav, setOnlyFav] = useState(false);

  useEffect(() => {
    setLoading(true);
    fetchArabicVocabApi()
      .then((res) => setVocab(res.vocab))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const handleAdd = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!wordInput.trim()) return;
    setAdding(true);
    try {
      const res = await addArabicVocabApi({ word: wordInput.trim(), enrichWithAi: true });
      setVocab(res.vocab);
      setWordInput('');
      onNotify('success', 'Kosakata Arab berhasil diperkaya AI dan disimpan.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menambah kosakata.');
    } finally {
      setAdding(false);
    }
  };

  const handleFav = async (id: string) => {
    try {
      const res = await toggleArabicVocabFavoriteApi(id);
      setVocab((prev) => prev.map((v) => (v.id === id ? res.item : v)));
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal mengubah favorit.');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteArabicVocabApi(id);
      setVocab((prev) => prev.filter((v) => v.id !== id));
      onNotify('success', 'Kosakata dihapus.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menghapus kosakata.');
    }
  };

  const handleToFlashcard = (item: ArabicVocabItem) => {
    onAddFlashcard({
      id: createId('fc'),
      deck: 'Kosakata Arab',
      front: `${item.vocalized} (${item.transliteration || item.word})`,
      back: `${item.meaning}${item.root && item.root !== '—' ? ` · Akar: ${item.root}` : ''}${item.exampleArabic ? `\nContoh: ${item.exampleArabic} — ${item.exampleMeaning}` : ''}`,
      arabicHint: item.root !== '—' ? item.root : undefined,
      mastery: 'baru',
      isSample: false,
    });
    onNotify('success', `"${item.word}" dikirim ke dek Flashcard Kosakata Arab.`);
  };

  const filtered = vocab.filter((v) => {
    if (onlyFav && !v.favorite) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      v.word.includes(q) ||
      v.vocalized.includes(q) ||
      v.meaning.toLowerCase().includes(q) ||
      v.root.includes(q)
    );
  });

  return (
    <div className="space-y-5">
      <form onSubmit={(e) => void handleAdd(e)} className="flex flex-col sm:flex-row gap-2.5">
        <input
          type="text"
          dir="rtl"
          value={wordInput}
          onChange={(e) => setWordInput(e.target.value)}
          placeholder="أضف مفردة جديدة… (mis. حِكْمَةٌ)"
          className="flex-1 font-arabic text-lg rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#0B0D14] text-slate-900 dark:text-zinc-100 px-4 py-2"
        />
        <button
          type="submit"
          disabled={adding || !wordInput.trim()}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-medium whitespace-nowrap"
        >
          {adding ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
          <span>Tambah & Analisis AI</span>
        </button>
      </form>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari kosakata atau arti…"
            className="w-full text-xs rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#0B0D14] pl-8 pr-3 py-2 text-slate-900 dark:text-zinc-100"
          />
        </div>
        <button
          type="button"
          onClick={() => setOnlyFav((f) => !f)}
          className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border ${
            onlyFav
              ? 'border-amber-500/50 bg-amber-500/15 text-amber-600 dark:text-amber-300'
              : 'border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-300'
          }`}
        >
          <Star className="w-3.5 h-3.5" fill={onlyFav ? 'currentColor' : 'none'} />
          <span>Favorit</span>
        </button>
      </div>

      {loading ? (
        <div className="p-8 text-center text-xs text-slate-500">Memuat kosakata…</div>
      ) : filtered.length === 0 ? (
        <div className="p-8 rounded-xl border border-dashed border-slate-300 dark:border-white/[0.1] text-center text-xs text-slate-500 dark:text-zinc-400">
          Belum ada kosakata tersimpan. Tambahkan kata di atas atau klik <strong>Simpan Kosakata</strong> dari tab Word Translation.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filtered.map((item) => (
            <div
              key={item.id}
              className="p-4 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/50 dark:bg-white/[0.02] space-y-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p dir="rtl" className="font-arabic text-2xl text-slate-900 dark:text-zinc-50 leading-tight">
                    {item.vocalized}
                  </p>
                  <p className="text-xs font-medium text-indigo-600 dark:text-indigo-300 mt-0.5">
                    {item.transliteration} · {item.wordType}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    aria-label="Favorit"
                    onClick={() => void handleFav(item.id)}
                    className={`p-1.5 rounded-lg ${item.favorite ? 'text-amber-400' : 'text-slate-400 hover:text-amber-400'}`}
                  >
                    <Star className="w-3.5 h-3.5" fill={item.favorite ? 'currentColor' : 'none'} />
                  </button>
                  <button
                    type="button"
                    aria-label="Kirim ke Flashcard"
                    title="Kirim ke Flashcard"
                    onClick={() => handleToFlashcard(item)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-400"
                  >
                    <Layers className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Hapus kosakata"
                    onClick={() => void handleDelete(item.id)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-red-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <p className="text-xs text-slate-800 dark:text-zinc-200 font-medium">{item.meaning}</p>

              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-zinc-400">
                {item.root && item.root !== '—' && (
                  <span>Akar: <strong dir="rtl" className="font-arabic text-sm text-slate-700 dark:text-zinc-200">{item.root}</strong></span>
                )}
                {item.synonyms.length > 0 && <span>Sinonim: {item.synonyms.slice(0, 3).join('، ')}</span>}
                {item.antonyms.length > 0 && <span>Antonim: {item.antonyms.slice(0, 2).join('، ')}</span>}
              </div>

              {item.derivatives.length > 0 && (
                <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                  Turunan: <span dir="rtl" className="font-arabic text-sm text-slate-700 dark:text-zinc-200">{item.derivatives.slice(0, 4).join('، ')}</span>
                </p>
              )}

              {item.exampleArabic && (
                <div className="pt-2 border-t border-slate-200/70 dark:border-white/[0.06] space-y-0.5">
                  <p dir="rtl" className="font-arabic text-base text-slate-800 dark:text-zinc-200">{item.exampleArabic}</p>
                  <p className="text-[11px] text-slate-500 dark:text-zinc-400">{item.exampleMeaning}</p>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---- Arabic Reading Practice Panel ----

interface ArabicReadingPracticePanelProps {
  initialText: string;
  onNotify: (type: 'success' | 'info' | 'error', text: string) => void;
}

export function ArabicReadingPracticePanel({
  initialText,
  onNotify,
}: ArabicReadingPracticePanelProps) {
  const [targetText, setTargetText] = useState(
    initialText || 'الْعِلْمُ نُورٌ يُضِيءُ طَرِيقَ الْحَيَاةِ'
  );
  const [recording, setRecording] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [result, setResult] = useState<ReadingPracticeResult | null>(null);
  const [logs, setLogs] = useState<ReadingPracticeResult[]>([]);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    fetchReadingPracticeLogsApi()
      .then((res) => setLogs(res.logs.slice(0, 5)))
      .catch(() => {});
  }, []);

  const startRecording = async () => {
    if (!targetText.trim()) {
      onNotify('info', 'Isi teks Arab yang akan dibaca terlebih dahulu.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 200) {
          onNotify('info', 'Rekaman terlalu singkat. Coba baca kalimat dengan jelas.');
          return;
        }
        setEvaluating(true);
        try {
          const res = await evaluateReadingPracticeApi(targetText.trim(), blob);
          setResult(res.result);
          setLogs((prev) => [res.result, ...prev].slice(0, 5));
          onNotify('success', 'Evaluasi bacaan suara selesai.');
        } catch (err) {
          onNotify('error', err instanceof Error ? err.message : 'Gagal mengevaluasi rekaman.');
        } finally {
          setEvaluating(false);
        }
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      setResult(null);
    } catch {
      onNotify('error', 'Izin mikrofon ditolak atau perangkat audio tidak tersedia.');
    }
  };

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    setRecording(false);
  };

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400">
          Teks Arab untuk Latihan Membaca
        </label>
        <textarea
          dir="rtl"
          rows={3}
          value={targetText}
          onChange={(e) => setTargetText(e.target.value)}
          className="w-full font-arabic text-2xl leading-loose rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#0B0D14] text-slate-900 dark:text-zinc-50 p-4"
        />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        {!recording ? (
          <button
            type="button"
            disabled={evaluating}
            onClick={() => void startRecording()}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 disabled:opacity-50 text-white text-xs font-medium"
          >
            {evaluating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mic className="w-4 h-4" />}
            <span>{evaluating ? 'Mengevaluasi Bacaan…' : 'Mulai Rekam Bacaan'}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={stopRecording}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-medium animate-pulse"
          >
            <Square className="w-4 h-4" />
            <span>Selesai & Nilai Bacaan</span>
          </button>
        )}

        {result && (
          <button
            type="button"
            onClick={() => setResult(null)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs text-slate-600 dark:text-zinc-300"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Latihan Ulang</span>
          </button>
        )}
      </div>

      {result && (
        <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#0B0D14] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h4 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                Hasil Evaluasi Membaca
              </h4>
              <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">{result.feedback}</p>
            </div>
            <div className="px-4 py-2 rounded-xl border border-indigo-500/30 bg-indigo-500/10 text-center shrink-0">
              <span className="text-xl font-bold text-indigo-600 dark:text-indigo-300 tabular-nums">
                {result.accuracyPercent !== null ? `${result.accuracyPercent}%` : '—'}
              </span>
              <span className="block text-[10px] text-slate-500">Kesesuaian Kata</span>
            </div>
          </div>

          {result.transcribedText && (
            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/[0.06]">
              <p className="text-[10px] text-slate-500 mb-1">Yang Terdengar dari Rekaman Anda:</p>
              <p dir="rtl" className="font-arabic text-xl text-slate-900 dark:text-zinc-50 leading-loose">
                {result.transcribedText}
              </p>
            </div>
          )}

          {result.missedOrDifferentWords.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-amber-600 dark:text-amber-300">
                Kata yang Berbeda / Terlewat:
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {result.missedOrDifferentWords.map((w, i) => (
                  <div key={i} className="p-2.5 rounded-lg bg-amber-500/5 border border-amber-500/20 text-xs">
                    <div className="flex items-center gap-2" dir="rtl">
                      <span className="font-arabic text-base text-emerald-500">{w.expected}</span>
                      <span dir="ltr" className="text-[10px] text-slate-400">→</span>
                      <span className="font-arabic text-base text-amber-500">{w.heard || '—'}</span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-zinc-300 mt-1">{w.note}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          <p className="text-[11px] text-slate-500 dark:text-zinc-400 bg-slate-100 dark:bg-white/[0.03] p-3 rounded-lg leading-relaxed">
            <strong>Keterbatasan Transparan: </strong>{result.limitationNote}
          </p>
        </div>
      )}

      {logs.length > 0 && !result && (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-slate-700 dark:text-zinc-300">Riwayat Latihan Terakhir</p>
          {logs.slice(0, 3).map((l, idx) => (
            <div key={idx} className="p-3 rounded-lg border border-slate-200 dark:border-white/[0.06] bg-slate-50/40 dark:bg-white/[0.02] flex items-center justify-between gap-3 text-xs">
              <span dir="rtl" className="font-arabic text-base truncate text-slate-800 dark:text-zinc-200">
                {l.targetText}
              </span>
              <span className="text-indigo-500 font-semibold tabular-nums shrink-0">
                {l.accuracyPercent !== null ? `${l.accuracyPercent}%` : '—'}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
