import { useState } from 'react';
import {
  AlertTriangle,
  Loader2,
  RefreshCcw,
  Sparkles,
  CheckCircle2,
  TrendingUp,
} from 'lucide-react';
import { refreshDailyBriefApi, runWeaknessDetectorApi } from '../../lib/apiClient';
import type { DailyAssistantBrief, RouteId, WeaknessReport } from '../../types';

interface DailyReviewProps {
  dailyBrief: DailyAssistantBrief | null;
  weaknessReport: WeaknessReport | null;
  dueFlashcards: number;
  onBriefUpdated: (b: DailyAssistantBrief) => void;
  onWeaknessUpdated: (r: WeaknessReport) => void;
  onNavigate: (route: RouteId) => void;
  onNotify: (type: 'success' | 'info' | 'error', text: string) => void;
}

export function DailyReviewPanel({
  dailyBrief,
  weaknessReport,
  dueFlashcards,
  onBriefUpdated,
  onWeaknessUpdated,
  onNavigate,
  onNotify,
}: DailyReviewProps) {
  const [loadingBrief, setLoadingBrief] = useState(false);
  const [loadingWeak, setLoadingWeak] = useState(false);

  const handleRefreshBrief = async () => {
    setLoadingBrief(true);
    try {
      const res = await refreshDailyBriefApi();
      onBriefUpdated(res.brief);
      onNotify('success', 'Ringkasan AI Daily Study Assistant diperbarui.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal membuat ringkasan harian.');
    } finally {
      setLoadingBrief(false);
    }
  };

  const handleRunWeakness = async () => {
    setLoadingWeak(true);
    try {
      const res = await runWeaknessDetectorApi();
      onWeaknessUpdated(res.report);
      onNotify('success', 'Analisis Weakness Detector & Adaptive Learning selesai.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menjalankan analisis kelemahan.');
    } finally {
      setLoadingWeak(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* AI Daily Study Assistant */}
      <section className="rounded-2xl border border-indigo-500/30 bg-[#10121C] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">AI Daily Study Assistant</h2>
            <p className="text-xs text-zinc-400">
              Agenda hari ini, pengingat target, pertanyaan harian, dan evaluasi otomatis dari progres nyata Anda.
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => onNavigate('review')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
            >
              <RefreshCcw className="w-3.5 h-3.5" /> SM-2 Review ({dueFlashcards})
            </button>
            <button
              type="button"
              disabled={loadingBrief}
              onClick={() => void handleRefreshBrief()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-indigo-600 text-white disabled:opacity-50"
            >
              {loadingBrief ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              <span>{dailyBrief ? 'Perbarui' : 'Buat Ringkasan Harian'}</span>
            </button>
          </div>
        </div>

        {dailyBrief ? (
          <div className="space-y-3">
            <p className="text-sm font-medium text-indigo-200">{dailyBrief.greeting}</p>
            <p className="text-xs text-zinc-300 leading-relaxed">{dailyBrief.agendaSummary}</p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="rounded-xl bg-[#161923] border border-zinc-800 p-3.5 space-y-1.5">
                <h3 className="text-[11px] font-semibold text-indigo-300">Pertanyaan Harian</h3>
                <p className="text-xs text-zinc-100">{dailyBrief.dailyQuestion}</p>
                <p className="text-[11px] text-zinc-400">Petunjuk: {dailyBrief.dailyQuestionHint}</p>
              </div>
              <div className="rounded-xl bg-[#161923] border border-zinc-800 p-3.5 space-y-1.5">
                <h3 className="text-[11px] font-semibold text-emerald-300">Saran Materi &amp; Evaluasi</h3>
                <p className="text-xs text-zinc-200">{dailyBrief.suggestedMaterial}</p>
                <p className="text-[11px] text-zinc-400">{dailyBrief.dailyEvaluation}</p>
              </div>
            </div>

            {dailyBrief.goalReminders.length > 0 && (
              <div className="text-xs text-zinc-300">
                <span className="font-semibold text-amber-300">Pengingat Target:</span>{' '}
                {dailyBrief.goalReminders.join(' · ')}
              </div>
            )}
            <p className="text-xs italic text-zinc-400">&ldquo;{dailyBrief.encouragement}&rdquo;</p>
          </div>
        ) : (
          <p className="text-xs text-zinc-500">Klik &ldquo;Buat Ringkasan Harian&rdquo; untuk memulai evaluasi hari ini.</p>
        )}
      </section>

      {/* AI Weakness Detector & Adaptive Learning */}
      <section className="rounded-2xl border border-white/[0.08] bg-[#101219] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400" /> AI Weakness Detector &amp; Adaptive Learning
            </h2>
            <p className="text-xs text-zinc-400">
              Menganalisis sinyal nyata dari Kuis/Ujian, lapse SM-2 Flashcard, dan evaluasi Live AI Tutor.
            </p>
          </div>
          <button
            type="button"
            disabled={loadingWeak}
            onClick={() => void handleRunWeakness()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-gradient-to-r from-amber-600 to-orange-600 text-white disabled:opacity-50"
          >
            {loadingWeak ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            <span>Analisis Kelemahan</span>
          </button>
        </div>

        {weaknessReport ? (
          <div className="space-y-3">
            <p className="text-xs text-zinc-300 bg-[#161923] rounded-xl p-3.5 leading-relaxed">
              {weaknessReport.summary}{' '}
              <span className="text-zinc-500">({weaknessReport.sourceSignalsCount} sinyal diperiksa · {weaknessReport.model})</span>
            </p>

            {weaknessReport.adaptiveRecommendations.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {weaknessReport.adaptiveRecommendations.map((item, i) => (
                  <div
                    key={i}
                    className={`rounded-xl border p-4 space-y-2 ${
                      item.status === 'weak'
                        ? 'border-amber-500/30 bg-amber-500/5'
                        : item.status === 'mastered'
                        ? 'border-emerald-500/30 bg-emerald-500/5'
                        : 'border-indigo-500/30 bg-indigo-500/5'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-zinc-100">{item.topic}</p>
                      <span className="inline-flex items-center gap-1 text-[10px] font-medium uppercase">
                        {item.status === 'mastered' ? (
                          <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                        ) : item.status === 'weak' ? (
                          <AlertTriangle className="w-3 h-3 text-amber-400" />
                        ) : (
                          <TrendingUp className="w-3 h-3 text-indigo-400" />
                        )}
                        {item.status}
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-400">{item.evidence}</p>
                    {item.status !== 'mastered' ? (
                      <>
                        <p className="text-xs text-zinc-200"><strong className="text-amber-300">Penjelasan sederhana:</strong> {item.simpleExplanation}</p>
                        <p className="text-[11px] text-zinc-300"><strong>Contoh:</strong> {item.example}</p>
                        <p className="text-[11px] text-zinc-300"><strong>Latihan tambahan:</strong> {item.extraPractice}</p>
                      </>
                    ) : (
                      <p className="text-xs text-emerald-200"><strong>Tantangan lanjutan:</strong> {item.nextChallenge}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <p className="text-xs text-zinc-500">
            Klik &ldquo;Analisis Kelemahan&rdquo; untuk mendeteksi materi yang perlu diperkuat atau siap dinaikkan tingkat kesulitannya.
          </p>
        )}
      </section>
    </div>
  );
}
