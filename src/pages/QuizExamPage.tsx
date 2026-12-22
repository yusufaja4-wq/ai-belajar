import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  FileText,
  Loader2,
  Mic,
  Play,
  Printer,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  deleteQuizApi,
  fetchExamAttempts,
  fetchQuizCollections,
  fetchQuizDetail,
  generateQuizApi,
  saveExamDraftApi,
  submitQuizAttemptApi,
} from '../lib/apiClient';
import { exportQuizOrExamDocx } from '../lib/learningExports';
import { formatDuration, formatRelativeDate } from '../utils/format';
import type {
  ArabicLearningFocus,
  ExamAttemptResult,
  ExamMode,
  LearningQuizQuestion,
  QuizAttempt,
  QuizCollection,
  QuizCollectionSummary,
  QuizDifficulty,
  QuizQuestion,
  QuizQuestionType,
  StudyDocument,
  UserQuestionAnswer,
} from '../types';

const QUESTION_TYPE_LABELS: Record<QuizQuestionType, string> = {
  multiple_choice: 'Pilihan Ganda',
  true_false: 'Benar / Salah',
  short_answer: 'Isian Singkat',
  matching: 'Menjodohkan',
  open_ended: 'Pertanyaan Terbuka',
  case_study: 'Analisis Kasus',
};

const ARABIC_FOCUS_LABELS: Record<ArabicLearningFocus, string> = {
  none: 'Umum (Non-khusus Arab)',
  arabic_tasrif: 'Latihan Tasrif',
  arabic_irab: "Latihan I'rab",
  arabic_nahwu: 'Kuis Nahwu',
  arabic_sharaf: 'Kuis Sharaf',
  arabic_translate: 'Latihan Terjemah',
  arabic_kitab: 'Memahami Teks Kitab',
  arabic_definition: 'Definisi Arab',
};

const DIFF_LABELS: Record<QuizDifficulty, string> = {
  easy: 'Easy',
  medium: 'Medium',
  hard: 'Hard',
  expert: 'Expert',
};

interface QuizExamPageProps {
  questions: QuizQuestion[];
  attempts: QuizAttempt[];
  documents?: StudyDocument[];
  onAddQuestion: (q: QuizQuestion) => void;
  onRecordAttempt: (att: QuizAttempt) => void;
  onViewSource?: (docId: string, pageNumber: number) => void;
  onOpenTutor?: () => void;
  onNotify: (type: 'success' | 'info' | 'error', text: string) => void;
}

export function QuizExamPage({
  documents = [],
  onViewSource,
  onOpenTutor,
  onNotify,
}: QuizExamPageProps) {
  const readyDocs = useMemo(
    () => documents.filter((d) => d.processingStatus === 'completed' || (d.totalPages ?? 0) > 0),
    [documents]
  );

  const [phase, setPhase] = useState<'hub' | 'running' | 'result'>('hub');
  const [collections, setCollections] = useState<QuizCollectionSummary[]>([]);
  const [attempts, setAttempts] = useState<ExamAttemptResult[]>([]);
  const [activeCollection, setActiveCollection] = useState<QuizCollection | null>(null);
  const [activeResult, setActiveResult] = useState<ExamAttemptResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  // Generator state
  const [genKind, setGenKind] = useState<'quiz' | 'exam'>('quiz');
  const [genDocId, setGenDocId] = useState('');
  const [genChapter, setGenChapter] = useState('');
  const [genFolder, setGenFolder] = useState('Umum');
  const [genCount, setGenCount] = useState(6);
  const [genDiff, setGenDiff] = useState<QuizDifficulty>('medium');
  const [genTypes, setGenTypes] = useState<QuizQuestionType[]>([
    'multiple_choice',
    'true_false',
    'short_answer',
    'open_ended',
  ]);
  const [genArabicFocus, setGenArabicFocus] = useState<ArabicLearningFocus>('none');
  const [genDuration, setGenDuration] = useState(15);
  const [genText, setGenText] = useState('');
  const [generating, setGenerating] = useState(false);

  // Running exam state
  const [examMode, setExamMode] = useState<ExamMode>('exam');
  const [randomize, setRandomize] = useState(false);
  const [questionOrder, setQuestionOrder] = useState<string[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, UserQuestionAnswer>>({});
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState(900);
  const [submitting, setSubmitting] = useState(false);
  const autosaveRef = useRef<number | null>(null);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [colsRes, attRes] = await Promise.all([fetchQuizCollections(), fetchExamAttempts()]);
      setCollections(colsRes.items);
      setAttempts(attRes.items);
    } catch {
      onNotify('error', 'Gagal memuat koleksi kuis & ujian.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!genDocId && readyDocs[0]?.id) setGenDocId(readyDocs[0].id);
  }, [readyDocs, genDocId]);

  const orderedQuestions = useMemo(() => {
    if (!activeCollection) return [] as LearningQuizQuestion[];
    const byId = new Map(activeCollection.questions.map((q) => [q.id, q]));
    const ordered = questionOrder.map((id) => byId.get(id)).filter(Boolean) as LearningQuizQuestion[];
    return ordered.length > 0 ? ordered : activeCollection.questions;
  }, [activeCollection, questionOrder]);

  const currentQ = orderedQuestions[currentIdx] ?? null;

  // Timer tick
  useEffect(() => {
    if (phase !== 'running') return;
    const t = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1);
      if (examMode === 'timed_exam' || examMode === 'exam') {
        setRemainingSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
      }
    }, 1000);
    return () => window.clearInterval(t);
  }, [phase, examMode]);

  // Auto-submit on timed exam end
  useEffect(() => {
    if (phase === 'running' && examMode === 'timed_exam' && remainingSeconds === 0 && !submitting) {
      void handleSubmit();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remainingSeconds, phase, examMode]);

  // Debounced autosave draft
  useEffect(() => {
    if (phase !== 'running' || !activeCollection) return;
    if (autosaveRef.current) window.clearTimeout(autosaveRef.current);
    autosaveRef.current = window.setTimeout(() => {
      void saveExamDraftApi(activeCollection.id, {
        examMode,
        questionOrder,
        answers,
        elapsedSeconds,
        remainingSeconds,
      }).catch(() => {});
    }, 1500);
    return () => {
      if (autosaveRef.current) window.clearTimeout(autosaveRef.current);
    };
  }, [phase, activeCollection, answers, examMode, questionOrder, elapsedSeconds, remainingSeconds]);

  const toggleType = (t: QuizQuestionType) => {
    setGenTypes((prev) =>
      prev.includes(t) ? (prev.length > 1 ? prev.filter((x) => x !== t) : prev) : [...prev, t]
    );
  };

  const handleGenerate = async () => {
    if (!genDocId && !genText.trim()) {
      onNotify('info', 'Pilih dokumen yang sudah diproses atau masukkan teks materi.');
      return;
    }
    setGenerating(true);
    try {
      const res = await generateQuizApi({
        kind: genKind,
        docId: genDocId || null,
        chapterFilter: genChapter.trim() || null,
        customText: genText.trim() || null,
        count: genCount,
        difficulty: genDiff,
        questionTypes: genTypes,
        arabicFocus: genArabicFocus,
        durationMinutes: genDuration,
        folder: genFolder.trim() || 'Umum',
      });
      setCollections((prev) => [
        {
          id: res.item.id,
          title: res.item.title,
          folder: res.item.folder,
          kind: res.item.kind,
          documentTitle: res.item.documentTitle,
          difficulty: res.item.difficulty,
          questionCount: res.item.questions.length,
          durationMinutes: res.item.durationMinutes,
          createdAt: res.item.createdAt,
          updatedAt: res.item.updatedAt,
        },
        ...prev,
      ]);
      setActiveCollection(res.item);
      onNotify('success', `${res.item.kind === 'exam' ? 'Ujian' : 'Kuis'} "${res.item.title}" siap dikerjakan (${res.item.questions.length} soal).`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal membuat kuis/ujian AI.');
    } finally {
      setGenerating(false);
    }
  };

  const startCollection = async (id: string, modeOverride?: ExamMode) => {
    try {
      const res = await fetchQuizDetail(id);
      const col = res.item;
      setActiveCollection(col);

      const useMode = modeOverride ?? (col.kind === 'exam' ? examMode : 'practice');
      setExamMode(useMode);

      if (res.draft && res.draft.questionOrder.length > 0 && !modeOverride) {
        setQuestionOrder(res.draft.questionOrder);
        setAnswers(res.draft.answers || {});
        setElapsedSeconds(res.draft.elapsedSeconds || 0);
        setRemainingSeconds(res.draft.remainingSeconds || col.durationMinutes * 60);
        onNotify('info', 'Melanjutkan jawaban draft tersimpan otomatis.');
      } else {
        const order = col.questions.map((q) => q.id);
        if (randomize) {
          for (let i = order.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [order[i], order[j]] = [order[j], order[i]];
          }
        }
        setQuestionOrder(order);
        setAnswers({});
        setElapsedSeconds(0);
        setRemainingSeconds(col.durationMinutes * 60);
      }

      setCurrentIdx(0);
      setPhase('running');
    } catch {
      onNotify('error', 'Gagal membuka soal.');
    }
  };

  const handleSubmit = async () => {
    if (!activeCollection || submitting) return;
    setSubmitting(true);
    try {
      const res = await submitQuizAttemptApi(activeCollection.id, {
        examMode,
        durationSeconds: elapsedSeconds,
        answers,
      });
      setActiveResult(res.attempt);
      setAttempts((prev) => [res.attempt, ...prev]);
      setPhase('result');
      onNotify('success', `Penilaian selesai — Nilai akhir: ${res.attempt.finalScorePercent}/100.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menilai jawaban.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteCollection = async (id: string) => {
    try {
      await deleteQuizApi(id);
      setCollections((prev) => prev.filter((c) => c.id !== id));
      if (activeCollection?.id === id) setActiveCollection(null);
      onNotify('success', 'Koleksi soal dihapus.');
    } catch {
      onNotify('error', 'Gagal menghapus koleksi soal.');
    }
  };

  const handleCopyCollection = async (id: string) => {
    try {
      const res = await fetchQuizDetail(id);
      const txt =
        `${res.item.title}\n\n` +
        res.item.questions
          .map(
            (q, i) =>
              `${i + 1}. ${q.question}${q.arabicText ? `\n${q.arabicText}` : ''}${
                q.options ? `\n${q.options.map((o, idx) => `${String.fromCharCode(65 + idx)}. ${o}`).join('\n')}` : ''
              }\nKunci: ${q.expectedAnswer}\nPembahasan: ${q.explanation}`
          )
          .join('\n\n');
      await navigator.clipboard.writeText(txt);
      onNotify('success', 'Soal & kunci jawaban disalin.');
    } catch {
      onNotify('error', 'Gagal menyalin soal.');
    }
  };

  const handleExportDocx = async (id: string) => {
    try {
      const res = await fetchQuizDetail(id);
      await exportQuizOrExamDocx(res.item);
      onNotify('success', 'Berhasil diekspor ke Word (.docx).');
    } catch {
      onNotify('error', 'Gagal mengekspor ke Word (.docx).');
    }
  };

  const filteredCols = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return collections;
    return collections.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.folder.toLowerCase().includes(q) ||
        (c.documentTitle || '').toLowerCase().includes(q)
    );
  }, [collections, searchQuery]);

  // ---- Render Running Exam / Quiz ----
  if (phase === 'running' && activeCollection && currentQ) {
    const ans = answers[currentQ.id] || {};
    const rightChoices =
      currentQ.type === 'matching' && currentQ.matchingPairs
        ? currentQ.matchingPairs.map((p) => p.right).sort()
        : [];

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs text-indigo-400 font-medium">
              {activeCollection.title} · {examMode.replace('_', ' ').toUpperCase()}
            </p>
            <h1 className="text-lg font-semibold text-zinc-100">
              Soal {currentIdx + 1} dari {orderedQuestions.length}
            </h1>
          </div>
          <div className="flex items-center gap-3 text-xs font-mono">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-700 bg-[#12141C] text-zinc-200">
              <Clock className="w-3.5 h-3.5 text-indigo-400" />
              {examMode === 'timed_exam' || examMode === 'exam'
                ? formatDuration(remainingSeconds)
                : formatDuration(elapsedSeconds)}
            </span>
            <button
              type="button"
              onClick={() => setPhase('hub')}
              className="px-3 py-1.5 rounded-lg border border-zinc-700 text-zinc-400 hover:text-zinc-200"
            >
              Simpan &amp; Keluar
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <section className="lg:col-span-8 rounded-2xl border border-white/[0.08] bg-[#101219] p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
              <span>
                {QUESTION_TYPE_LABELS[currentQ.type]} · {currentQ.topic} · {DIFF_LABELS[currentQ.difficulty]}
              </span>
              {currentQ.pageRef && (
                <span className="font-mono text-indigo-300">Sumber hal. {currentQ.pageRef}</span>
              )}
            </div>

            <h2 className="text-base font-semibold text-zinc-100 leading-relaxed">{currentQ.question}</h2>

            {currentQ.arabicText && (
              <p
                dir="rtl"
                className="font-arabic text-2xl text-zinc-100 p-4 rounded-xl bg-[#0B0D14] border border-white/[0.06] text-right"
              >
                {currentQ.arabicText}
              </p>
            )}

            {(currentQ.type === 'multiple_choice' || currentQ.type === 'true_false') &&
              currentQ.options && (
                <div className="space-y-2">
                  {currentQ.options.map((opt, idx) => {
                    const selected = ans.selectedIndex === idx;
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() =>
                          setAnswers((prev) => ({
                            ...prev,
                            [currentQ.id]: { ...prev[currentQ.id], selectedIndex: idx },
                          }))
                        }
                        className={`w-full text-left px-4 py-3 rounded-xl border text-sm flex items-center gap-3 transition-colors ${
                          selected
                            ? 'border-indigo-500 bg-indigo-500/15 text-indigo-100 font-medium'
                            : 'border-white/[0.08] text-zinc-300 hover:bg-white/[0.03]'
                        }`}
                      >
                        <span className="font-mono text-xs w-6 h-6 rounded-md bg-zinc-800 flex items-center justify-center shrink-0">
                          {String.fromCharCode(65 + idx)}
                        </span>
                        <span>{opt}</span>
                      </button>
                    );
                  })}
                </div>
              )}

            {currentQ.type === 'matching' && currentQ.matchingPairs && (
              <div className="space-y-2.5">
                {currentQ.matchingPairs.map((pair, idx) => (
                  <div key={idx} className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-center">
                    <div className="px-3 py-2.5 rounded-lg bg-[#161923] border border-zinc-800 text-xs text-zinc-200">
                      {pair.left}
                    </div>
                    <select
                      value={ans.matchingMap?.[pair.left] || ''}
                      onChange={(e) =>
                        setAnswers((prev) => ({
                          ...prev,
                          [currentQ.id]: {
                            ...prev[currentQ.id],
                            matchingMap: {
                              ...(prev[currentQ.id]?.matchingMap || {}),
                              [pair.left]: e.target.value,
                            },
                          },
                        }))
                      }
                      className="px-3 py-2.5 rounded-lg bg-[#161923] border border-zinc-700 text-xs text-zinc-100"
                    >
                      <option value="">-- Pilih pasangan --</option>
                      {rightChoices.map((rc, rIdx) => (
                        <option key={rIdx} value={rc}>
                          {rc}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            )}

            {(currentQ.type === 'short_answer' ||
              currentQ.type === 'open_ended' ||
              currentQ.type === 'case_study') && (
              <div className="space-y-2">
                <textarea
                  rows={currentQ.type === 'short_answer' ? 2 : 5}
                  value={ans.textAnswer || ''}
                  onChange={(e) =>
                    setAnswers((prev) => ({
                      ...prev,
                      [currentQ.id]: { ...prev[currentQ.id], textAnswer: e.target.value },
                    }))
                  }
                  placeholder={
                    currentQ.type === 'short_answer'
                      ? 'Ketik jawaban singkat Anda...'
                      : 'Tulis analisis/jawaban terbuka Anda (dinilai dengan rubrik oleh AI)...'
                  }
                  className="w-full rounded-xl border border-zinc-700 bg-[#161923] p-3 text-sm text-zinc-100"
                />
                {currentQ.rubric && currentQ.rubric.length > 0 && (
                  <p className="text-[11px] text-zinc-500">
                    Rubrik penilaian: {currentQ.rubric.join(' · ')}
                  </p>
                )}
              </div>
            )}

            {examMode === 'practice' && (
              <details className="rounded-lg border border-indigo-500/30 bg-indigo-500/5 p-3 text-xs text-zinc-300">
                <summary className="cursor-pointer font-medium text-indigo-300">
                  Intip Pembahasan (Mode Practice)
                </summary>
                <p className="mt-2">Kunci: {currentQ.expectedAnswer}</p>
                <p className="mt-1 text-zinc-400">{currentQ.explanation}</p>
              </details>
            )}

            <div className="flex items-center justify-between pt-4 border-t border-white/[0.06]">
              <button
                type="button"
                disabled={currentIdx === 0}
                onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                className="px-4 py-2 text-xs rounded-lg border border-zinc-700 text-zinc-200 disabled:opacity-40"
              >
                Sebelumnya
              </button>
              {currentIdx < orderedQuestions.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setCurrentIdx((i) => i + 1)}
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white"
                >
                  Berikutnya
                </button>
              ) : (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleSubmit()}
                  className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-medium rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50"
                >
                  {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{submitting ? 'Menilai Rubrik AI…' : 'Submit & Nilai'}</span>
                </button>
              )}
            </div>
          </section>

          <aside className="lg:col-span-4 rounded-2xl border border-white/[0.08] bg-[#101219] p-5 space-y-4">
            <h3 className="text-xs font-semibold text-zinc-200">Navigasi Nomor Soal</h3>
            <div className="grid grid-cols-5 gap-2">
              {orderedQuestions.map((q, idx) => {
                const a = answers[q.id];
                const answered =
                  a?.selectedIndex !== undefined ||
                  Boolean(a?.textAnswer?.trim()) ||
                  (a?.matchingMap && Object.keys(a.matchingMap).length > 0);
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setCurrentIdx(idx)}
                    className={`h-9 rounded-lg text-xs font-mono border ${
                      idx === currentIdx
                        ? 'border-indigo-400 bg-indigo-600 text-white'
                        : answered
                        ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                        : 'border-zinc-700 text-zinc-400'
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-zinc-500">Jawaban tersimpan otomatis di server.</p>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleSubmit()}
              className="w-full py-2 text-xs font-medium rounded-lg border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10"
            >
              {submitting ? 'Menilai…' : 'Kumpulkan Sekarang'}
            </button>
          </aside>
        </div>
      </div>
    );
  }

  // ---- Render Smart Grading Result ----
  if (phase === 'result' && activeResult && activeCollection) {
    return (
      <div className="space-y-6">
        <section className="rounded-2xl border border-white/[0.08] bg-[#101219] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs text-indigo-400 font-medium">Smart Grading &amp; Evaluation</p>
            <h1 className="text-3xl font-bold font-mono text-zinc-100 mt-1">
              {activeResult.finalScorePercent} / 100
            </h1>
            <p className="text-xs text-zinc-400 mt-1">
              {activeResult.correctCount} benar · {activeResult.wrongCount} perlu perbaikan ·{' '}
              {formatDuration(activeResult.durationSeconds)} · penilai: {activeResult.gradingModel}
            </p>
          </div>
          <div className="flex flex-wrap gap-2 no-print">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs rounded-lg border border-zinc-700 text-zinc-200"
            >
              <Printer className="w-3.5 h-3.5" /> Cetak PDF
            </button>
            <button
              type="button"
              onClick={() => setPhase('hub')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 text-white"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Kembali
            </button>
          </div>
        </section>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="rounded-xl border border-white/[0.08] bg-[#101219] p-4 space-y-2">
            <h3 className="text-xs font-semibold text-zinc-200">Ringkasan Evaluasi</h3>
            <p className="text-xs text-zinc-400 leading-relaxed">{activeResult.overallSummary}</p>
          </div>
          <div className="rounded-xl border border-white/[0.08] bg-[#101219] p-4 space-y-2">
            <h3 className="text-xs font-semibold text-amber-300">Analisis Kelemahan</h3>
            {activeResult.weakTopics.length === 0 ? (
              <p className="text-xs text-zinc-500">Tidak ada kelemahan signifikan terdeteksi.</p>
            ) : (
              <ul className="list-disc list-inside text-xs text-zinc-300 space-y-1">
                {activeResult.weakTopics.map((t, i) => (
                  <li key={i}>{t}</li>
                ))}
              </ul>
            )}
          </div>
          <div className="rounded-xl border border-white/[0.08] bg-[#101219] p-4 space-y-2">
            <h3 className="text-xs font-semibold text-emerald-300">Rekomendasi Belajar</h3>
            <ul className="list-disc list-inside text-xs text-zinc-300 space-y-1">
              {activeResult.studyRecommendations.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
          </div>
        </div>

        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-zinc-100">Pembahasan Per Soal</h2>
          {activeCollection.questions.map((q, idx) => {
            const d = activeResult.gradedDetails.find((g) => g.questionId === q.id);
            const ok = d?.isCorrect;
            return (
              <div
                key={q.id}
                className="rounded-xl border border-white/[0.08] bg-[#101219] p-4 space-y-2"
              >
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm font-semibold text-zinc-100">
                    {idx + 1}. {q.question}
                  </p>
                  <span
                    className={`inline-flex items-center gap-1 text-xs font-mono shrink-0 ${
                      ok ? 'text-emerald-400' : 'text-red-400'
                    }`}
                  >
                    {ok ? <CheckCircle2 className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
                    {d?.score ?? 0}/100
                  </span>
                </div>
                {q.arabicText && (
                  <p dir="rtl" className="font-arabic text-lg text-indigo-300 text-right">
                    {q.arabicText}
                  </p>
                )}
                <p className="text-xs text-zinc-300">{d?.feedback}</p>
                {d?.rubricBreakdown && d.rubricBreakdown.length > 0 && (
                  <div className="pt-2 grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {d.rubricBreakdown.map((rb, rIdx) => (
                      <div key={rIdx} className="rounded-lg bg-[#161923] p-2.5 text-[11px]">
                        <p className="font-semibold text-indigo-300">
                          {rb.criterion} ({rb.score}/100)
                        </p>
                        <p className="text-zinc-400 mt-0.5">{rb.note}</p>
                      </div>
                    ))}
                  </div>
                )}
                {q.pageRef && activeCollection.docId && onViewSource && (
                  <button
                    type="button"
                    onClick={() => onViewSource(activeCollection.docId!, q.pageRef!)}
                    className="no-print inline-flex items-center gap-1 text-[11px] text-indigo-400 hover:underline pt-1"
                  >
                    <ExternalLink className="w-3 h-3" /> Buka Sumber (hal. {q.pageRef})
                  </button>
                )}
              </div>
            );
          })}
        </section>
      </div>
    );
  }

  // ---- Main Hub (Generator + Collections + Recent Attempts) ----
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100">
            Quiz &amp; Exams
          </h1>
          <p className="text-sm text-slate-600 dark:text-zinc-400 mt-1">
            Pembuat kuis &amp; simulasi ujian AI (6 tipe soal, 4 tingkat kesulitan, fokus bahasa Arab, penilaian rubrik).
          </p>
        </div>
        {onOpenTutor && (
          <button
            type="button"
            onClick={onOpenTutor}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-indigo-500/40 bg-indigo-500/10 text-indigo-300 hover:bg-indigo-500/20 shrink-0"
          >
            <Mic className="w-3.5 h-3.5" />
            <span>Oral Exam (Live AI Tutor)</span>
          </button>
        )}
      </div>

      {/* Generator Panel */}
      <section className="rounded-2xl border border-indigo-500/30 bg-white dark:bg-[#10121C] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-zinc-100">AI Quiz &amp; Exam Generator</h2>
          <div className="inline-flex p-1 rounded-lg bg-[#161923] border border-zinc-800 text-xs">
            {(['quiz', 'exam'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setGenKind(k)}
                className={`px-3 py-1 rounded-md ${
                  genKind === k ? 'bg-indigo-600 text-white' : 'text-zinc-400'
                }`}
              >
                {k === 'quiz' ? 'Kuis' : 'Ujian'}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="block text-[11px] text-zinc-400 mb-1">Sumber Dokumen</label>
            <select
              value={genDocId}
              onChange={(e) => setGenDocId(e.target.value)}
              className="w-full rounded-lg border border-zinc-700 bg-[#161923] px-3 py-2 text-xs text-zinc-100"
            >
              <option value="">Teks bebas / manual</option>
              {readyDocs.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title} ({d.totalPages || 1} hal.)
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-zinc-400 mb-1">Tingkat Kesulitan</label>
            <select
              value={genDiff}
              onChange={(e) => setGenDiff(e.target.value as QuizDifficulty)}
              className="w-full rounded-lg border border-zinc-700 bg-[#161923] px-3 py-2 text-xs text-zinc-100"
            >
              {(['easy', 'medium', 'hard', 'expert'] as QuizDifficulty[]).map((d) => (
                <option key={d} value={d}>
                  {DIFF_LABELS[d]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-zinc-400 mb-1">Fokus Bahasa Arab (Opsional)</label>
            <select
              value={genArabicFocus}
              onChange={(e) => setGenArabicFocus(e.target.value as ArabicLearningFocus)}
              className="w-full rounded-lg border border-zinc-700 bg-[#161923] px-3 py-2 text-xs text-zinc-100"
            >
              {(Object.keys(ARABIC_FOCUS_LABELS) as ArabicLearningFocus[]).map((k) => (
                <option key={k} value={k}>
                  {ARABIC_FOCUS_LABELS[k]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-zinc-400 mb-1">Filter Bab (Opsional)</label>
            <input
              type="text"
              value={genChapter}
              onChange={(e) => setGenChapter(e.target.value)}
              placeholder="Kosongkan untuk seluruh buku"
              className="w-full rounded-lg border border-zinc-700 bg-[#161923] px-3 py-2 text-xs text-zinc-100"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">Jumlah Soal</label>
              <input
                type="number"
                min={3}
                max={20}
                value={genCount}
                onChange={(e) => setGenCount(Math.max(3, Math.min(20, Number(e.target.value) || 6)))}
                className="w-full rounded-lg border border-zinc-700 bg-[#161923] px-3 py-2 text-xs text-zinc-100"
              />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">Durasi (mnt)</label>
              <input
                type="number"
                min={1}
                max={180}
                value={genDuration}
                onChange={(e) => setGenDuration(Math.max(1, Math.min(180, Number(e.target.value) || 15)))}
                className="w-full rounded-lg border border-zinc-700 bg-[#161923] px-3 py-2 text-xs text-zinc-100"
              />
            </div>
          </div>
          <div>
            <label className="block text-[11px] text-zinc-400 mb-1">Folder / Mapel</label>
            <input
              type="text"
              value={genFolder}
              onChange={(e) => setGenFolder(e.target.value)}
              className="w-full rounded-lg border border-zinc-700 bg-[#161923] px-3 py-2 text-xs text-zinc-100"
            />
          </div>
        </div>

        <div>
          <p className="text-[11px] text-zinc-400 mb-1.5">Jenis Soal</p>
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(QUESTION_TYPE_LABELS) as QuizQuestionType[]).map((t) => {
              const active = genTypes.includes(t);
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => toggleType(t)}
                  className={`px-3 py-1 rounded-lg text-[11px] border transition-colors ${
                    active
                      ? 'border-indigo-500 bg-indigo-500/20 text-indigo-200'
                      : 'border-zinc-700 text-zinc-400'
                  }`}
                >
                  {QUESTION_TYPE_LABELS[t]}
                </button>
              );
            })}
          </div>
        </div>

        {!genDocId && (
          <textarea
            rows={3}
            value={genText}
            onChange={(e) => setGenText(e.target.value)}
            placeholder="Tempel materi atau teks kitab Arab di sini..."
            className="w-full rounded-lg border border-zinc-700 bg-[#161923] p-3 text-xs text-zinc-100"
          />
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-xs text-zinc-400">
            <input
              type="checkbox"
              checked={randomize}
              onChange={(e) => setRandomize(e.target.checked)}
            />
            Acak urutan soal saat mulai
          </label>
          <button
            type="button"
            disabled={generating}
            onClick={() => void handleGenerate()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white disabled:opacity-50"
          >
            {generating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            <span>{generating ? 'Menyusun Soal AI…' : `Generate ${genKind === 'exam' ? 'Ujian' : 'Kuis'}`}</span>
          </button>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Collections */}
        <section className="lg:col-span-8 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-zinc-100">Koleksi Kuis &amp; Ujian</h2>
            <div className="relative w-52">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-2 text-zinc-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari koleksi..."
                className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-zinc-800 bg-[#12141C] text-xs text-zinc-100"
              />
            </div>
          </div>

          {loading ? (
            <p className="text-xs text-zinc-500">Memuat koleksi…</p>
          ) : filteredCols.length === 0 ? (
            <div className="rounded-xl border border-dashed border-zinc-700 p-8 text-center text-xs text-zinc-400">
              Belum ada kuis/ujian tersimpan. Gunakan generator AI di atas untuk membuat paket soal pertama Anda.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredCols.map((c) => (
                <div
                  key={c.id}
                  className="rounded-xl border border-white/[0.08] bg-[#101219] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-semibold text-zinc-100 truncate">{c.title}</p>
                    <p className="text-[11px] text-zinc-400">
                      {c.kind === 'exam' ? 'Ujian' : 'Kuis'} · {c.folder} · {DIFF_LABELS[c.difficulty]} ·{' '}
                      {c.questionCount} soal · {c.durationMinutes} mnt
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void startCollection(c.id, 'practice')}
                      className="px-2.5 py-1.5 text-[11px] rounded-lg border border-zinc-700 text-zinc-200 hover:bg-zinc-800"
                    >
                      Practice
                    </button>
                    <button
                      type="button"
                      onClick={() => void startCollection(c.id, 'timed_exam')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-medium rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white"
                    >
                      <Play className="w-3 h-3" /> Timed
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExportDocx(c.id)}
                      className="p-1.5 rounded-lg border border-zinc-700 text-zinc-300 hover:bg-zinc-800"
                      title="Export Word (.docx)"
                      aria-label="Export Word"
                    >
                      <FileText className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopyCollection(c.id)}
                      className="p-1.5 rounded-lg border border-zinc-700 text-zinc-300 hover:bg-zinc-800"
                      title="Salin Soal & Kunci"
                      aria-label="Salin soal"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteCollection(c.id)}
                      className="p-1.5 rounded-lg border border-zinc-700 text-zinc-400 hover:text-red-400"
                      aria-label="Hapus koleksi"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Recent Graded Attempts */}
        <aside className="lg:col-span-4 rounded-xl border border-white/[0.08] bg-[#101219] p-4 space-y-3">
          <h2 className="text-sm font-semibold text-zinc-100">Riwayat Nilai Terakhir</h2>
          {attempts.length === 0 ? (
            <p className="text-xs text-zinc-500">Belum ada hasil ujian dinilai.</p>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {attempts.slice(0, 8).map((att) => (
                <button
                  key={att.id}
                  type="button"
                  onClick={async () => {
                    try {
                      const d = await fetchQuizDetail(att.collectionId);
                      setActiveCollection(d.item);
                      setActiveResult(att);
                      setPhase('result');
                    } catch {
                      onNotify('info', 'Paket soal asli telah dihapus.');
                    }
                  }}
                  className="w-full py-2.5 flex items-center justify-between gap-2 text-left hover:bg-white/[0.02]"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-zinc-200 truncate">{att.collectionTitle}</p>
                    <p className="text-[10px] text-zinc-500">
                      {formatRelativeDate(att.completedAt)} · {att.correctCount}/{att.totalQuestions}
                    </p>
                  </div>
                  <span className="text-sm font-mono font-semibold text-indigo-300 shrink-0">
                    {att.finalScorePercent}
                  </span>
                </button>
              ))}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
