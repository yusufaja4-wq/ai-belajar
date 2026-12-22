import { AlertTriangle, Award, CheckCircle2, Compass, Loader2, RefreshCw, Sparkles, Target } from 'lucide-react';
import type { TutorEvaluationResult } from '../../types';

interface TutorEvaluationCardProps {
  evaluation: TutorEvaluationResult | null;
  evaluating: boolean;
  onEvaluate: () => void;
  canEvaluate: boolean;
}

export function TutorEvaluationCard({
  evaluation,
  evaluating,
  onEvaluate,
  canEvaluate,
}: TutorEvaluationCardProps) {
  if (evaluating) {
    return (
      <div className="p-6 rounded-2xl border border-indigo-500/30 bg-indigo-500/5 flex flex-col items-center justify-center text-center gap-3">
        <Loader2 className="w-6 h-6 text-indigo-400 animate-spin" />
        <div>
          <p className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
            Menyusun Evaluasi Akademik…
          </p>
          <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
            Profesor AI sedang meninjau seluruh transkrip percakapan sesi ini.
          </p>
        </div>
      </div>
    );
  }

  if (!evaluation) {
    return (
      <div className="p-5 rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-zinc-100">
            <Award className="w-4 h-4 text-violet-400" />
            <span>Evaluasi Pemahaman Sesi</span>
          </div>
          <p className="text-xs text-slate-500 dark:text-zinc-400">
            Buat evaluasi objektif berdasarkan pertanyaan, jawaban, dan kesalahan selama sesi berlangsung.
          </p>
        </div>
        <button
          type="button"
          disabled={!canEvaluate}
          onClick={onEvaluate}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>Buat Evaluasi AI</span>
        </button>
      </div>
    );
  }

  const score = evaluation.masteryScore;
  const scoreColor =
    score === null
      ? 'text-zinc-400'
      : score >= 80
      ? 'text-emerald-400'
      : score >= 60
      ? 'text-blue-400'
      : 'text-amber-400';

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219] overflow-hidden">
      <div className="p-5 border-b border-slate-200 dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-4 bg-gradient-to-r from-violet-600/10 via-transparent to-blue-600/10">
        <div className="flex items-center gap-4 min-w-0">
          <div className="w-16 h-16 rounded-2xl border border-white/[0.1] bg-[#0B0D14] flex flex-col items-center justify-center shrink-0">
            <span className={`text-xl font-bold tabular-nums leading-none ${scoreColor}`}>
              {score !== null ? score : '—'}
            </span>
            <span className="text-[10px] text-zinc-500 mt-0.5">/ 100</span>
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h4 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                Hasil Evaluasi Sesi
              </h4>
              <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 border border-indigo-500/25">
                {evaluation.understandingLevel}
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-zinc-400 mt-1 leading-relaxed">
              {evaluation.summary}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onEvaluate}
          disabled={!canEvaluate}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 text-xs font-medium text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 whitespace-nowrap shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Evaluasi Ulang</span>
        </button>
      </div>

      <div className="p-5 space-y-4">
        {evaluation.rationale && (
          <p className="text-[11px] text-slate-500 dark:text-zinc-400 leading-relaxed bg-slate-50 dark:bg-white/[0.02] border border-slate-200/70 dark:border-white/[0.05] rounded-xl p-3">
            <strong className="text-slate-700 dark:text-zinc-300">Dasar Penilaian: </strong>
            {evaluation.rationale}
          </p>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {evaluation.strengths.length > 0 && (
            <div className="p-3.5 rounded-xl bg-emerald-500/5 border border-emerald-500/20">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 mb-2">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Poin Dikuasai / Kekuatan</span>
              </div>
              <ul className="space-y-1.5 text-xs text-slate-700 dark:text-zinc-300 list-disc list-inside">
                {evaluation.strengths.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          )}

          {evaluation.correctAnswers.length > 0 && (
            <div className="p-3.5 rounded-xl bg-blue-500/5 border border-blue-500/20">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-blue-700 dark:text-blue-300 mb-2">
                <Award className="w-3.5 h-3.5" />
                <span>Jawaban Tepat</span>
              </div>
              <ul className="space-y-1.5 text-xs text-slate-700 dark:text-zinc-300 list-disc list-inside">
                {evaluation.correctAnswers.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          )}

          {evaluation.misconceptions.length > 0 && (
            <div className="p-3.5 rounded-xl bg-amber-500/5 border border-amber-500/20">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300 mb-2">
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>Kesalahan / Miskonsepsi</span>
              </div>
              <ul className="space-y-1.5 text-xs text-slate-700 dark:text-zinc-300 list-disc list-inside">
                {evaluation.misconceptions.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          )}

          {evaluation.conceptsToReview.length > 0 && (
            <div className="p-3.5 rounded-xl bg-violet-500/5 border border-violet-500/20">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-violet-700 dark:text-violet-300 mb-2">
                <Target className="w-3.5 h-3.5" />
                <span>Materi Perlu Diulang</span>
              </div>
              <ul className="space-y-1.5 text-xs text-slate-700 dark:text-zinc-300 list-disc list-inside">
                {evaluation.conceptsToReview.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {evaluation.nextRecommendations.length > 0 && (
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/[0.06]">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-zinc-200 mb-2">
              <Compass className="w-3.5 h-3.5 text-indigo-400" />
              <span>Rekomendasi Sesi Berikutnya</span>
            </div>
            <ul className="space-y-1.5 text-xs text-slate-600 dark:text-zinc-300 list-disc list-inside">
              {evaluation.nextRecommendations.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
