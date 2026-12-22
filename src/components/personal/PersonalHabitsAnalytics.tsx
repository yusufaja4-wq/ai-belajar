import { useState } from 'react';
import { Award, Flame, Plus, BarChart3, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { logStudySessionApi } from '../../lib/apiClient';
import type { HabitSummary, PersonalAnalytics, StudySessionLog } from '../../types';

interface HabitsProps {
  habits: HabitSummary;
  recentLogs: StudySessionLog[];
  onUpdated: (habits: HabitSummary, log: StudySessionLog) => void;
  onNotify: (type: 'success' | 'info' | 'error', text: string) => void;
}

export function HabitsPanel({ habits, recentLogs, onUpdated, onNotify }: HabitsProps) {
  const [subject, setSubject] = useState('Umum');
  const [topic, setTopic] = useState('');
  const [duration, setDuration] = useState(30);

  const handleLog = async () => {
    if (!topic.trim()) {
      onNotify('info', 'Topik sesi belajar wajib diisi.');
      return;
    }
    try {
      const res = await logStudySessionApi({
        subject: subject.trim() || 'Umum',
        topic: topic.trim(),
        durationMinutes: duration,
      });
      onUpdated(res.habits, res.item);
      setTopic('');
      onNotify('success', `Sesi belajar ${duration} menit dicatat!`);
    } catch {
      onNotify('error', 'Gagal mencatat sesi belajar.');
    }
  };

  const dailyPct = Math.min(
    100,
    Math.round((habits.todayStudyMinutes / Math.max(1, habits.dailyTargetMinutes)) * 100)
  );
  const weeklyPct = Math.min(
    100,
    Math.round((habits.weekSessions / Math.max(1, habits.weeklyTargetSessions)) * 100)
  );

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-white/[0.08] bg-[#101219] p-4">
          <p className="text-[11px] text-zinc-400 flex items-center gap-1.5">
            <Flame className="w-3.5 h-3.5 text-amber-400" /> Study Streak
          </p>
          <p className="text-2xl font-bold font-mono text-zinc-100 mt-1">{habits.currentStreakDays} hr</p>
          <p className="text-[10px] text-zinc-500">Terpanjang: {habits.longestStreakDays} hr</p>
        </div>
        <div className="rounded-xl border border-white/[0.08] bg-[#101219] p-4">
          <p className="text-[11px] text-zinc-400">Target Harian</p>
          <p className="text-2xl font-bold font-mono text-indigo-300 mt-1">{dailyPct}%</p>
          <p className="text-[10px] text-zinc-500">{habits.todayStudyMinutes}/{habits.dailyTargetMinutes} mnt</p>
        </div>
        <div className="rounded-xl border border-white/[0.08] bg-[#101219] p-4">
          <p className="text-[11px] text-zinc-400">Target Mingguan</p>
          <p className="text-2xl font-bold font-mono text-emerald-300 mt-1">{weeklyPct}%</p>
          <p className="text-[10px] text-zinc-500">{habits.weekSessions}/{habits.weeklyTargetSessions} sesi</p>
        </div>
        <div className="rounded-xl border border-white/[0.08] bg-[#101219] p-4">
          <p className="text-[11px] text-zinc-400">Konsistensi 30 Hari</p>
          <p className="text-2xl font-bold font-mono text-zinc-100 mt-1">{habits.consistencyPercent}%</p>
          <p className="text-[10px] text-zinc-500">{habits.totalSessions} sesi total</p>
        </div>
      </div>

      {/* 30-day activity heatmap */}
      <section className="rounded-2xl border border-white/[0.08] bg-[#101219] p-5 space-y-3">
        <h2 className="text-sm font-semibold text-zinc-100">Konsistensi 30 Hari Terakhir</h2>
        <div className="grid grid-cols-10 sm:grid-cols-15 gap-1.5">
          {habits.last30Days.map((d) => {
            const bg =
              d.minutes >= 60
                ? 'bg-emerald-500'
                : d.minutes >= 25
                ? 'bg-indigo-500'
                : d.minutes > 0
                ? 'bg-indigo-500/40'
                : 'bg-zinc-900';
            return (
              <div
                key={d.date}
                title={`${d.date}: ${d.minutes} mnt (${d.count} aktivitas)`}
                className={`h-7 rounded-md border border-white/[0.05] ${bg}`}
              />
            );
          })}
        </div>
      </section>

      {/* Log manual session */}
      <section className="rounded-xl border border-white/[0.08] bg-[#101219] p-4 space-y-3">
        <h2 className="text-xs font-semibold text-zinc-100">Catat Sesi Belajar Mandiri</h2>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
          <input
            type="text"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Mapel"
            className="rounded-lg border border-zinc-700 bg-[#161923] px-3 py-2 text-xs text-zinc-100"
          />
          <input
            type="text"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="Topik yang dipelajari..."
            className="sm:col-span-2 rounded-lg border border-zinc-700 bg-[#161923] px-3 py-2 text-xs text-zinc-100"
          />
          <div className="flex gap-2">
            <input
              type="number"
              min={1}
              max={480}
              value={duration}
              onChange={(e) => setDuration(Number(e.target.value) || 30)}
              className="w-20 rounded-lg border border-zinc-700 bg-[#161923] px-2 py-2 text-xs text-zinc-100"
            />
            <button
              type="button"
              onClick={() => void handleLog()}
              className="inline-flex items-center justify-center gap-1 flex-1 px-3 py-2 text-xs font-medium rounded-lg bg-indigo-600 text-white"
            >
              <Plus className="w-3.5 h-3.5" /> Catat
            </button>
          </div>
        </div>
        {recentLogs.length > 0 && (
          <div className="divide-y divide-white/[0.05] pt-2">
            {recentLogs.slice(0, 5).map((l) => (
              <div key={l.id} className="py-1.5 flex items-center justify-between text-[11px] text-zinc-400">
                <span className="truncate">{l.subject} — {l.topic}</span>
                <span className="font-mono shrink-0">{l.date} · {l.durationMinutes} mnt</span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Achievements */}
      <section className="rounded-2xl border border-white/[0.08] bg-[#101219] p-5 space-y-3">
        <h2 className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
          <Award className="w-4 h-4 text-amber-400" /> Achievement Nyata
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {habits.achievements.map((a) => (
            <div
              key={a.id}
              className={`rounded-xl border p-3.5 space-y-1 ${
                a.unlocked ? 'border-amber-500/40 bg-amber-500/10' : 'border-white/[0.06] bg-[#151822] opacity-70'
              }`}
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-zinc-100">{a.title}</span>
                <span className="font-mono text-[10px] text-amber-300">{a.progressLabel}</span>
              </div>
              <p className="text-[11px] text-zinc-400">{a.description}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

export function AnalyticsPanel({ analytics }: { analytics: PersonalAnalytics }) {
  const maxMin = Math.max(1, ...analytics.studyBySource.map((s) => s.minutes));

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-white/[0.08] bg-[#101219] p-4">
          <p className="text-[11px] text-zinc-400">Total Jam Belajar</p>
          <p className="text-2xl font-bold font-mono text-zinc-100 mt-1">{analytics.totalStudyHours} jam</p>
        </div>
        <div className="rounded-xl border border-white/[0.08] bg-[#101219] p-4">
          <p className="text-[11px] text-zinc-400">Progres Target</p>
          <p className="text-2xl font-bold font-mono text-emerald-300 mt-1">{analytics.goalsProgressPercent}%</p>
          <p className="text-[10px] text-zinc-500">{analytics.goalsCompleted}/{analytics.goalsTotal} selesai</p>
        </div>
        <div className="rounded-xl border border-white/[0.08] bg-[#101219] p-4">
          <p className="text-[11px] text-zinc-400">Rata-rata Nilai</p>
          <p className="text-2xl font-bold font-mono text-indigo-300 mt-1">
            {analytics.totalAttempts > 0 ? `${analytics.averageScorePercent}%` : '—'}
          </p>
          <p className="text-[10px] text-zinc-500">{analytics.totalAttempts} evaluasi</p>
        </div>
        <div className="rounded-xl border border-white/[0.08] bg-[#101219] p-4">
          <p className="text-[11px] text-zinc-400">Aset Belajar</p>
          <p className="text-2xl font-bold font-mono text-zinc-100 mt-1">{analytics.totalDocuments}</p>
          <p className="text-[10px] text-zinc-500">{analytics.arabicVocabCount} mufradat · {analytics.tutorSessionsCount} tutor</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="rounded-2xl border border-white/[0.08] bg-[#101219] p-5 space-y-3">
          <h2 className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-indigo-400" /> Perkembangan Nilai
          </h2>
          {analytics.skillTimeline.length === 0 ? (
            <p className="text-xs text-zinc-500 py-6 text-center">Belum ada riwayat nilai kuis/ujian.</p>
          ) : (
            <div className="flex items-end gap-2 h-40">
              {analytics.skillTimeline.map((pt, i) => (
                <div key={i} className="flex-1 flex flex-col items-center gap-1 min-w-0">
                  <span className="text-[10px] font-mono text-indigo-300">{pt.scorePercent}%</span>
                  <div className="w-full h-28 bg-zinc-900 rounded-t-md flex items-end overflow-hidden">
                    <div
                      className={`w-full rounded-t-md ${pt.scorePercent >= 80 ? 'bg-emerald-500' : pt.scorePercent >= 60 ? 'bg-indigo-500' : 'bg-amber-500'}`}
                      style={{ height: `${Math.max(8, pt.scorePercent)}%` }}
                    />
                  </div>
                  <span className="text-[9px] text-zinc-500 truncate w-full text-center">{pt.label}</span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-white/[0.08] bg-[#101219] p-5 space-y-3">
          <h2 className="text-sm font-semibold text-zinc-100">Distribusi Waktu Belajar (Menit)</h2>
          <div className="space-y-3 pt-2">
            {analytics.studyBySource.map((s) => (
              <div key={s.source} className="flex items-center gap-3 text-xs">
                <span className="w-28 text-zinc-400 shrink-0">{s.source}</span>
                <div className="flex-1 h-2.5 rounded-full bg-zinc-900 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-violet-500 to-indigo-500"
                    style={{ width: `${Math.round((s.minutes / maxMin) * 100)}%` }}
                  />
                </div>
                <span className="w-12 text-right font-mono text-zinc-200">{s.minutes}m</span>
              </div>
            ))}
          </div>
        </section>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <section className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4 space-y-2">
          <h3 className="text-xs font-semibold text-emerald-300 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5" /> Materi yang Sudah Dikuasai
          </h3>
          {analytics.masteredTopics.length === 0 ? (
            <p className="text-xs text-zinc-500">Belum ada materi mencapai ambang penguasaan tinggi.</p>
          ) : (
            <ul className="list-disc list-inside text-xs text-zinc-300 space-y-1">
              {analytics.masteredTopics.map((t, i) => <li key={i}>{t}</li>)}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-4 space-y-2">
          <h3 className="text-xs font-semibold text-amber-300 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5" /> Materi yang Masih Lemah
          </h3>
          {analytics.weakTopics.length === 0 ? (
            <p className="text-xs text-zinc-500">Belum ada topik lemah terdeteksi.</p>
          ) : (
            <ul className="list-disc list-inside text-xs text-zinc-300 space-y-1">
              {analytics.weakTopics.map((w, i) => <li key={i}>{w.topic} ({w.count}x sinyal)</li>)}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
