import { useState } from 'react';
import { History, Search, Trash2 } from 'lucide-react';
import { EmptyState } from '../components/ui/EmptyState';
import { ConfirmModal } from '../components/ui/ConfirmModal';
import { formatDateTime, formatDuration } from '../utils/format';
import type { ActivityRecord, ActivityType, QuizAttempt } from '../types';

const TYPE_LABELS: Record<'all' | ActivityType, string> = {
  all: 'Semua',
  upload: 'Upload',
  baca: 'Baca',
  catatan: 'Catatan',
  chat: 'Study Chat',
  arab: 'Bahasa Arab',
  mindmap: 'Mind Map',
  flashcard: 'Flashcard',
  quiz: 'Quiz & Exam',
  perpustakaan: 'Perpustakaan',
  pengaturan: 'Pengaturan',
};

const FILTER_TYPES: ('all' | ActivityType)[] = [
  'all',
  'upload',
  'catatan',
  'chat',
  'arab',
  'flashcard',
  'quiz',
  'mindmap',
];

interface HistoryPageProps {
  activities: ActivityRecord[];
  quizAttempts: QuizAttempt[];
  onClearActivities: () => void;
  onNotify: (type: 'info', text: string) => void;
}

export function HistoryPage({
  activities,
  quizAttempts,
  onClearActivities,
  onNotify,
}: HistoryPageProps) {
  const [filterType, setFilterType] = useState<'all' | ActivityType>('all');
  const [query, setQuery] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  const filtered = activities.filter((act) => {
    if (filterType !== 'all' && act.type !== filterType) return false;
    const q = query.trim().toLowerCase();
    if (q) {
      return (
        act.title.toLowerCase().includes(q) ||
        act.description.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100">
            Riwayat Belajar
          </h1>
          <p className="text-sm text-slate-600 dark:text-zinc-400 mt-1">
            Catatan kronologis aktivitas belajar, unggahan dokumen, dan hasil evaluasi yang Anda lakukan.
          </p>
        </div>

        <button
          type="button"
          disabled={activities.length === 0}
          onClick={() => setConfirmClear(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-zinc-700 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-40 whitespace-nowrap self-start sm:self-auto"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>Hapus Riwayat</span>
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-[#12141C] border border-slate-200 dark:border-white/[0.06] overflow-x-auto">
          {FILTER_TYPES.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setFilterType(t)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                filterType === t
                  ? 'bg-white dark:bg-indigo-600 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-zinc-400'
              }`}
            >
              {TYPE_LABELS[t]}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-slate-400 dark:text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari aktivitas..."
            className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#12141C] text-slate-900 dark:text-zinc-100"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-8">
          {filtered.length === 0 ? (
            <EmptyState
              icon={History}
              title="Belum ada riwayat aktivitas"
              description="Setiap aktivitas seperti mengunggah dokumen, menyimpan ringkasan, latihan flashcard, dan menyelesaikan ujian akan tercatat di sini."
            />
          ) : (
            <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219] divide-y divide-slate-200 dark:divide-white/[0.06]">
              {filtered.map((act) => (
                <div key={act.id} className="px-5 py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400 mb-0.5">
                      {TYPE_LABELS[act.type]}
                    </p>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                      {act.title}
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-zinc-400 mt-0.5">
                      {act.description}
                    </p>
                  </div>
                  <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-zinc-500 whitespace-nowrap shrink-0">
                    {formatDateTime(act.timestamp)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <aside className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219] p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
            Ringkasan Hasil Quiz &amp; Exam
          </h2>
          {quizAttempts.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              Belum ada evaluasi yang diselesaikan.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-white/[0.06]">
              {quizAttempts.map((att) => (
                <div key={att.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 dark:text-zinc-100 truncate">
                      {att.topic}
                    </p>
                    <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-zinc-500 mt-0.5">
                      {formatDuration(att.durationSeconds)} ·{' '}
                      {new Date(att.completedAt).toLocaleDateString('id-ID')}
                    </p>
                  </div>
                  <span className="text-sm font-mono tabular-nums font-semibold text-indigo-600 dark:text-indigo-400">
                    {att.score}/{att.total}
                  </span>
                </div>
              ))}
            </div>
          )}
        </aside>
      </div>

      <ConfirmModal
        open={confirmClear}
        title="Hapus seluruh log riwayat aktivitas?"
        description="Tindakan ini hanya menghapus catatan aktivitas, tidak menghapus dokumen atau ringkasan Anda."
        confirmLabel="Hapus Riwayat"
        destructive
        onCancel={() => setConfirmClear(false)}
        onConfirm={() => {
          onClearActivities();
          setConfirmClear(false);
          onNotify('info', 'Riwayat aktivitas dibersihkan.');
        }}
      />
    </div>
  );
}
