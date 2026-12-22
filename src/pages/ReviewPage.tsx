import { useEffect, useMemo, useState } from 'react';
import { CalendarClock, CheckCircle2, RotateCw, AlertTriangle, Layers } from 'lucide-react';
import { fetchSpacedFlashcards, reviewSpacedFlashcardApi } from '../lib/apiClient';
import type { Sm2Rating, SpacedFlashcard } from '../types';

function formatInterval(days: number, rating: Sm2Rating): string {
  if (rating === 'again' || days === 0) return '10 menit';
  if (days === 1) return '1 hari';
  if (days < 30) return `${days} hari`;
  const months = Math.round(days / 30);
  return `${months} bln`;
}

interface ReviewPageProps {
  onOpenFlashcards: () => void;
  onNotify: (type: 'success' | 'info' | 'error', text: string) => void;
}

export function ReviewPage({ onOpenFlashcards, onNotify }: ReviewPageProps) {
  const [cards, setCards] = useState<SpacedFlashcard[]>([]);
  const [loading, setLoading] = useState(true);
  const [flipped, setFlipped] = useState(false);
  const [ratingBusy, setRatingBusy] = useState(false);
  const [sessionReviewed, setSessionReviewed] = useState(0);

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetchSpacedFlashcards();
      setCards(res.items);
    } catch {
      onNotify('error', 'Gagal memuat jadwal review SM-2.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stats = useMemo(() => {
    const dueQueue = cards
      .filter((c) => c.isDueToday || c.sm2.status === 'new')
      .sort((a, b) => new Date(a.sm2.dueDate).getTime() - new Date(b.sm2.dueDate).getTime());
    const overdueCount = cards.filter((c) => c.isOverdue).length;
    const masteredCount = cards.filter((c) => c.sm2.status === 'mastered').length;
    const upcoming = cards
      .filter((c) => !c.isDueToday && c.sm2.status !== 'new')
      .sort((a, b) => new Date(a.sm2.dueDate).getTime() - new Date(b.sm2.dueDate).getTime())
      .slice(0, 6);
    return { dueQueue, overdueCount, masteredCount, upcoming };
  }, [cards]);

  const current = stats.dueQueue[0] ?? null;

  const handleRate = async (rating: Sm2Rating) => {
    if (!current || ratingBusy) return;
    setRatingBusy(true);
    try {
      const res = await reviewSpacedFlashcardApi(current.id, rating, 15);
      setCards((prev) => prev.map((c) => (c.id === current.id ? res.item : c)));
      setFlipped(false);
      setSessionReviewed((n) => n + 1);
      onNotify(
        'success',
        `Tersimpan (${rating.toUpperCase()}) — jadwal ulang: ${formatInterval(res.item.sm2.intervalDays, rating)}.`
      );
    } catch {
      onNotify('error', 'Gagal menyimpan penilaian review.');
    } finally {
      setRatingBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100">
            Review (Spaced Repetition SM-2)
          </h1>
          <p className="text-sm text-slate-600 dark:text-zinc-400 mt-1">
            Sistem pengulangan terjadwal otomatis berdasarkan algoritma SM-2 agar hafalan tidak mudah terlupakan.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenFlashcards}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-zinc-700 bg-[#12141C] text-zinc-200 hover:bg-zinc-800"
        >
          <Layers className="w-3.5 h-3.5" />
          <span>Kelola Flashcards</span>
        </button>
      </div>

      {/* Summary metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-white/[0.08] bg-[#101219] p-4">
          <p className="text-[11px] text-zinc-400 flex items-center gap-1.5">
            <CalendarClock className="w-3.5 h-3.5 text-indigo-400" /> Harus Dipelajari Hari Ini
          </p>
          <p className="text-2xl font-semibold font-mono text-zinc-100 mt-1">{stats.dueQueue.length}</p>
        </div>
        <div className="rounded-xl border border-white/[0.08] bg-[#101219] p-4">
          <p className="text-[11px] text-zinc-400 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-400" /> Terlambat (Overdue)
          </p>
          <p className="text-2xl font-semibold font-mono text-amber-300 mt-1">{stats.overdueCount}</p>
        </div>
        <div className="rounded-xl border border-white/[0.08] bg-[#101219] p-4">
          <p className="text-[11px] text-zinc-400 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> Sudah Dikuasai
          </p>
          <p className="text-2xl font-semibold font-mono text-emerald-300 mt-1">{stats.masteredCount}</p>
        </div>
        <div className="rounded-xl border border-white/[0.08] bg-[#101219] p-4">
          <p className="text-[11px] text-zinc-400">Direview Sesi Ini</p>
          <p className="text-2xl font-semibold font-mono text-indigo-300 mt-1">{sessionReviewed}</p>
        </div>
      </div>

      {loading ? (
        <div className="py-12 text-center text-xs text-zinc-500">Menghitung jadwal SM-2…</div>
      ) : current ? (
        <div className="max-w-2xl mx-auto space-y-5">
          <div className="perspective-1200">
            <button
              type="button"
              onClick={() => setFlipped((f) => !f)}
              className="w-full text-left focus:outline-none"
            >
              <div
                className={`relative w-full min-h-[290px] transition-transform duration-500 transform-style-3d ${
                  flipped ? 'rotate-y-180' : ''
                }`}
              >
                <div className="absolute inset-0 backface-hidden rounded-2xl border border-white/[0.1] bg-[#11131C] p-8 flex flex-col justify-between">
                  <div className="flex items-center justify-between text-xs text-zinc-400">
                    <span>{current.deck}</span>
                    <span className="font-mono">
                      Rep: {current.sm2.repetition} · EF: {current.sm2.easeFactor}
                    </span>
                  </div>
                  <div className="text-center space-y-3 my-4">
                    <p className="text-xl font-semibold text-zinc-100">{current.front}</p>
                    {current.arabicText && (
                      <p dir="rtl" className="font-arabic text-2xl text-indigo-300">
                        {current.arabicText}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center justify-center gap-1.5 text-xs text-zinc-500">
                    <RotateCw className="w-3.5 h-3.5" /> Klik untuk membuka jawaban &amp; nilai ingatan
                  </div>
                </div>

                <div className="absolute inset-0 backface-hidden rotate-y-180 rounded-2xl border border-indigo-500/40 bg-[#15182C] p-8 flex flex-col justify-between">
                  <div className="text-xs text-indigo-300">Jawaban</div>
                  <div className="text-center space-y-3 my-4">
                    <p className="text-lg font-medium text-zinc-100">{current.back}</p>
                    {current.explanation && (
                      <p className="text-xs text-zinc-400 leading-relaxed">{current.explanation}</p>
                    )}
                  </div>
                  <div className="text-center text-xs text-zinc-400">
                    Pilih tingkat kemudahan mengingat di bawah
                  </div>
                </div>
              </div>
            </button>
          </div>

          {flipped ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {(
                [
                  { id: 'again', label: 'Again', cls: 'border-red-500/40 bg-red-500/10 text-red-300 hover:bg-red-500/20' },
                  { id: 'hard', label: 'Hard', cls: 'border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20' },
                  { id: 'good', label: 'Good', cls: 'border-indigo-500/40 bg-indigo-500/15 text-indigo-200 hover:bg-indigo-500/25' },
                  { id: 'easy', label: 'Easy', cls: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25' },
                ] as const
              ).map((btn) => (
                <button
                  key={btn.id}
                  type="button"
                  disabled={ratingBusy}
                  onClick={() => void handleRate(btn.id)}
                  className={`py-3 px-3 rounded-xl border text-center transition-colors ${btn.cls}`}
                >
                  <p className="text-sm font-semibold">{btn.label}</p>
                  <p className="text-[11px] opacity-80 font-mono mt-0.5">
                    {formatInterval(current.previewIntervals?.[btn.id] ?? 0, btn.id)}
                  </p>
                </button>
              ))}
            </div>
          ) : (
            <div className="text-center">
              <button
                type="button"
                onClick={() => setFlipped(true)}
                className="px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium"
              >
                Tampilkan Jawaban
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-10 text-center space-y-2">
          <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto" />
          <p className="text-base font-semibold text-zinc-100">Semua kartu hari ini sudah selesai!</p>
          <p className="text-xs text-zinc-400">
            Tambahkan kartu baru dari dokumen Anda atau kembali saat jadwal berikutnya tiba.
          </p>
        </div>
      )}

      {/* Next upcoming schedule */}
      {stats.upcoming.length > 0 && (
        <section className="rounded-xl border border-white/[0.08] bg-[#101219] p-5 space-y-3">
          <h2 className="text-sm font-semibold text-zinc-100">Jadwal Pengulangan Berikutnya</h2>
          <div className="divide-y divide-white/[0.06]">
            {stats.upcoming.map((c) => (
              <div key={c.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <p className="text-zinc-200 truncate">{c.front}</p>
                  <p className="text-[11px] text-zinc-500">{c.deck} · interval {c.sm2.intervalDays} hari</p>
                </div>
                <span className="font-mono text-[11px] text-indigo-300 shrink-0">
                  {new Date(c.sm2.dueDate).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
