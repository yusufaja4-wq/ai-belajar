import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BarChart3,
  Clock,
  Layers,
  RefreshCcw,
  GitBranch,
  ClipboardCheck,
} from 'lucide-react';
import { fetchLearningStats } from '../lib/apiClient';
import { formatDuration } from '../utils/format';
import type { LearningDashboardStats, RouteId } from '../types';

interface LearningStatsPageProps {
  onNavigate: (route: RouteId) => void;
}

export function LearningStatsPage({ onNavigate }: LearningStatsPageProps) {
  const [stats, setStats] = useState<LearningDashboardStats | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetchLearningStats();
        setStats(res.stats);
      } catch {
        setStats(null);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  if (loading) {
    return <div className="py-12 text-center text-xs text-zinc-500">Memuat statistik belajar…</div>;
  }

  if (!stats) {
    return (
      <div className="rounded-xl border border-zinc-800 p-8 text-center text-xs text-zinc-400">
        Statistik belum dapat dimuat.
      </div>
    );
  }

  const maxSchedule = Math.max(1, ...stats.upcomingSchedule.map((u) => u.count));
  const masteryPct =
    stats.totalFlashcards > 0
      ? Math.round((stats.masteredCards / stats.totalFlashcards) * 100)
      : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100">
            Learning Statistics
          </h1>
          <p className="text-sm text-slate-600 dark:text-zinc-400 mt-1">
            Ringkasan nyata penguasaan hafalan SM-2, performa kuis/ujian, waktu belajar, dan topik yang perlu diperkuat.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('review')}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white shrink-0"
        >
          <RefreshCcw className="w-3.5 h-3.5" />
          <span>Review ({stats.dueTodayCards})</span>
        </button>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-white/[0.08] bg-[#101219] p-4 space-y-1">
          <p className="text-[11px] text-zinc-400 flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-indigo-400" /> Total Flashcard
          </p>
          <p className="text-2xl font-semibold font-mono text-zinc-100">{stats.totalFlashcards}</p>
          <p className="text-[11px] text-emerald-400">{stats.masteredCards} dikuasai ({masteryPct}%)</p>
        </div>

        <div className="rounded-xl border border-white/[0.08] bg-[#101219] p-4 space-y-1">
          <p className="text-[11px] text-zinc-400 flex items-center gap-1.5">
            <RefreshCcw className="w-3.5 h-3.5 text-amber-400" /> Perlu Diulang Hari Ini
          </p>
          <p className="text-2xl font-semibold font-mono text-amber-300">{stats.dueTodayCards}</p>
          <p className="text-[11px] text-zinc-500">{stats.overdueCards} terlambat · {stats.totalReviewsCount} review total</p>
        </div>

        <div className="rounded-xl border border-white/[0.08] bg-[#101219] p-4 space-y-1">
          <p className="text-[11px] text-zinc-400 flex items-center gap-1.5">
            <Award className="w-3.5 h-3.5 text-emerald-400" /> Rata-rata Nilai
          </p>
          <p className="text-2xl font-semibold font-mono text-zinc-100">
            {stats.totalAttempts > 0 ? `${stats.averageScorePercent}%` : '—'}
          </p>
          <p className="text-[11px] text-zinc-500">{stats.totalAttempts} kuis/ujian selesai</p>
        </div>

        <div className="rounded-xl border border-white/[0.08] bg-[#101219] p-4 space-y-1">
          <p className="text-[11px] text-zinc-400 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-blue-400" /> Waktu Belajar
          </p>
          <p className="text-2xl font-semibold font-mono text-zinc-100">
            {formatDuration(stats.totalStudySeconds)}
          </p>
          <p className="text-[11px] text-zinc-500">
            {stats.totalMindMaps} mind map · {stats.totalQuizCollections} paket soal
          </p>
        </div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Score History SVG Line/Bar Chart */}
        <section className="lg:col-span-7 rounded-2xl border border-white/[0.08] bg-[#101219] p-5 space-y-4">
          <h2 className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-indigo-400" /> Perkembangan Nilai Kuis &amp; Ujian
          </h2>
          {stats.scoreHistory.length === 0 ? (
            <div className="py-10 text-center text-xs text-zinc-500">
              Selesaikan satu kuis atau ujian untuk melihat grafik perkembangan nilai Anda.
            </div>
          ) : (
            <div className="flex items-end gap-2 h-44 pt-4">
              {stats.scoreHistory.map((item) => (
                <div key={item.id} className="flex-1 flex flex-col items-center gap-1.5 min-w-0">
                  <span className="text-[10px] font-mono text-indigo-300">{item.scorePercent}%</span>
                  <div className="w-full h-32 bg-zinc-900 rounded-t-md flex items-end overflow-hidden">
                    <div
                      className={`w-full rounded-t-md transition-all ${
                        item.scorePercent >= 80
                          ? 'bg-emerald-500'
                          : item.scorePercent >= 60
                          ? 'bg-indigo-500'
                          : 'bg-amber-500'
                      }`}
                      style={{ height: `${Math.max(6, item.scorePercent)}%` }}
                    />
                  </div>
                  <span className="text-[9px] text-zinc-500 truncate w-full text-center">
                    {new Date(item.completedAt).toLocaleDateString('id-ID', {
                      day: 'numeric',
                      month: 'short',
                    })}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Upcoming 7-Day SM-2 Schedule */}
        <section className="lg:col-span-5 rounded-2xl border border-white/[0.08] bg-[#101219] p-5 space-y-4">
          <h2 className="text-sm font-semibold text-zinc-100">Jadwal Review 7 Hari Ke Depan</h2>
          <div className="space-y-2.5">
            {stats.upcomingSchedule.map((row) => (
              <div key={row.label} className="flex items-center gap-3 text-xs">
                <span className="w-16 text-zinc-400 shrink-0">{row.label}</span>
                <div className="flex-1 h-2.5 rounded-full bg-zinc-900 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-violet-500 to-indigo-500"
                    style={{ width: `${Math.round((row.count / maxSchedule) * 100)}%` }}
                  />
                </div>
                <span className="w-8 text-right font-mono text-zinc-200">{row.count}</span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Weak Topics & Quick Navigation */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-7 rounded-2xl border border-white/[0.08] bg-[#101219] p-5 space-y-3">
          <h2 className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400" /> Materi yang Masih Lemah
          </h2>
          {stats.weakTopics.length === 0 ? (
            <p className="text-xs text-zinc-500">Belum ada catatan topik lemah dari hasil evaluasi.</p>
          ) : (
            <div className="space-y-2">
              {stats.weakTopics.map((wt) => (
                <div
                  key={wt.topic}
                  className="flex items-center justify-between px-3 py-2 rounded-lg bg-[#161923] border border-zinc-800 text-xs"
                >
                  <span className="text-zinc-200">{wt.topic}</span>
                  <span className="font-mono text-amber-300">{wt.count}x muncul</span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="lg:col-span-5 rounded-2xl border border-white/[0.08] bg-[#101219] p-5 space-y-3">
          <h2 className="text-sm font-semibold text-zinc-100">Akses Cepat Alat Belajar</h2>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('mindmap')}
              className="p-3 rounded-xl border border-zinc-800 bg-[#151822] hover:border-indigo-500/50 text-left space-y-1"
            >
              <GitBranch className="w-4 h-4 text-violet-400" />
              <p className="text-xs font-medium text-zinc-200">Mind Maps</p>
              <p className="text-[10px] text-zinc-500">{stats.totalMindMaps} tersimpan</p>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('quiz')}
              className="p-3 rounded-xl border border-zinc-800 bg-[#151822] hover:border-indigo-500/50 text-left space-y-1"
            >
              <ClipboardCheck className="w-4 h-4 text-indigo-400" />
              <p className="text-xs font-medium text-zinc-200">Quiz &amp; Exams</p>
              <p className="text-[10px] text-zinc-500">{stats.totalQuizCollections} paket</p>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
