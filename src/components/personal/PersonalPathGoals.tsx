import { useState } from 'react';
import {
  CheckCircle2,
  Circle,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  createGoalApi,
  deleteGoalApi,
  deleteLearningPathApi,
  generateLearningPathApi,
  toggleLearningPathStageApi,
  updateGoalApi,
} from '../../lib/apiClient';
import type { LearningPathResult, StudyDocument, StudyGoal } from '../../types';

interface PathProps {
  paths: LearningPathResult[];
  documents: StudyDocument[];
  onPathsChange: (items: LearningPathResult[]) => void;
  onNotify: (type: 'success' | 'info' | 'error', text: string) => void;
}

export function LearningPathPanel({ paths, documents, onPathsChange, onNotify }: PathProps) {
  const readyDocs = documents.filter((d) => d.processingStatus === 'completed' || (d.totalPages ?? 0) > 0);
  const [subject, setSubject] = useState('Ilmu Nahwu');
  const [targetLevel, setTargetLevel] = useState('Mampu meng-i\'rab teks kitab dasar secara mandiri');
  const [docId, setDocId] = useState('');
  const [loading, setLoading] = useState(false);

  const handleGenerate = async () => {
    if (!subject.trim() || !targetLevel.trim()) {
      onNotify('info', 'Mata pelajaran dan target belajar wajib diisi.');
      return;
    }
    setLoading(true);
    try {
      const res = await generateLearningPathApi({
        subject: subject.trim(),
        targetLevel: targetLevel.trim(),
        docId: docId || null,
      });
      onPathsChange([res.item, ...paths]);
      onNotify('success', `Jalur belajar "${res.item.title}" berhasil dibuat.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal membuat jalur belajar.');
    } finally {
      setLoading(false);
    }
  };

  const handleToggleStage = async (pathId: string, order: number, completed: boolean) => {
    try {
      const res = await toggleLearningPathStageApi(pathId, order, completed);
      onPathsChange(paths.map((p) => (p.id === pathId ? res.item : p)));
    } catch {
      onNotify('error', 'Gagal memperbarui progres tahap.');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteLearningPathApi(id);
      onPathsChange(paths.filter((p) => p.id !== id));
      onNotify('success', 'Jalur belajar dihapus.');
    } catch {
      onNotify('error', 'Gagal menghapus jalur belajar.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-indigo-500/30 bg-[#10121C] p-5 space-y-3">
        <h2 className="text-sm font-semibold text-zinc-100">AI Learning Path Generator</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          <input
            type="text"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Mata pelajaran / kitab..."
            className="rounded-lg border border-zinc-700 bg-[#161923] px-3 py-2 text-xs text-zinc-100"
          />
          <input
            type="text"
            value={targetLevel}
            onChange={(e) => setTargetLevel(e.target.value)}
            placeholder="Target penguasaan..."
            className="rounded-lg border border-zinc-700 bg-[#161923] px-3 py-2 text-xs text-zinc-100"
          />
          <select
            value={docId}
            onChange={(e) => setDocId(e.target.value)}
            className="rounded-lg border border-zinc-700 bg-[#161923] px-3 py-2 text-xs text-zinc-100"
          >
            <option value="">Umum (tanpa dokumen)</option>
            {readyDocs.map((d) => (
              <option key={d.id} value={d.id}>{d.title}</option>
            ))}
          </select>
        </div>
        <div className="flex justify-end">
          <button
            type="button"
            disabled={loading}
            onClick={() => void handleGenerate()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-gradient-to-r from-violet-600 to-indigo-600 text-white disabled:opacity-50"
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            <span>{loading ? 'Merancang Kurikulum…' : 'Buat Learning Path'}</span>
          </button>
        </div>
      </div>

      {paths.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-700 p-8 text-center text-xs text-zinc-400">
          Belum ada jalur belajar tersimpan.
        </div>
      ) : (
        <div className="space-y-4">
          {paths.map((lp) => {
            const doneCount = lp.stages.filter((s) => s.completed).length;
            const pct = lp.stages.length > 0 ? Math.round((doneCount / lp.stages.length) * 100) : 0;
            return (
              <section key={lp.id} className="rounded-2xl border border-white/[0.08] bg-[#101219] p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-base font-semibold text-zinc-100">{lp.title}</h3>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      {lp.subject} · {lp.currentLevel} → {lp.targetLevel} · <span className="font-mono text-indigo-300">{pct}% selesai</span>
                    </p>
                    <p className="text-xs text-zinc-400 mt-1">{lp.rationale}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDelete(lp.id)}
                    className="p-1.5 text-zinc-500 hover:text-red-400"
                    aria-label="Hapus jalur belajar"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <div className="w-full h-2 rounded-full bg-zinc-900 overflow-hidden">
                  <div className="h-full bg-gradient-to-r from-violet-500 to-emerald-500 transition-all" style={{ width: `${pct}%` }} />
                </div>

                <div className="space-y-2.5">
                  {lp.stages.map((st) => (
                    <div
                      key={st.order}
                      className={`rounded-xl border p-3.5 space-y-1.5 ${
                        st.completed ? 'border-emerald-500/30 bg-emerald-500/5' : 'border-white/[0.06] bg-[#151822]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => void handleToggleStage(lp.id, st.order, !st.completed)}
                        className="w-full flex items-start gap-2.5 text-left"
                      >
                        {st.completed ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
                        ) : (
                          <Circle className="w-4 h-4 text-zinc-500 mt-0.5 shrink-0" />
                        )}
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-semibold text-zinc-100">
                            Tahap {st.order}: {st.title}{' '}
                            <span className="font-mono text-[10px] text-indigo-300">({st.difficulty} · {st.estimatedMinutes} mnt)</span>
                          </p>
                          <p className="text-[11px] text-zinc-400 mt-0.5">{st.description}</p>
                        </div>
                      </button>
                      <p className="text-[11px] text-zinc-400 pl-6">
                        <strong className="text-zinc-300">Target:</strong> {st.targetOutcome}
                      </p>
                      {st.prerequisites.length > 0 && (
                        <p className="text-[10px] text-zinc-500 pl-6">Prasyarat: {st.prerequisites.join(', ')}</p>
                      )}
                      {st.evaluationChecklist.length > 0 && (
                        <p className="text-[10px] text-zinc-400 pl-6">Evaluasi: {st.evaluationChecklist.join(' · ')}</p>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface GoalsProps {
  goals: StudyGoal[];
  onGoalsChange: (items: StudyGoal[]) => void;
  onNotify: (type: 'success' | 'info' | 'error', text: string) => void;
}

export function GoalsPanel({ goals, onGoalsChange, onNotify }: GoalsProps) {
  const defaultDeadline = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('Nahwu');
  const [targetValue, setTargetValue] = useState(10);
  const [unit, setUnit] = useState('bab');
  const [deadline, setDeadline] = useState(defaultDeadline);

  const handleAdd = async () => {
    if (!title.trim()) {
      onNotify('info', 'Judul target belajar wajib diisi.');
      return;
    }
    try {
      const res = await createGoalApi({
        title: title.trim(),
        subject: subject.trim() || 'Umum',
        targetValue,
        currentValue: 0,
        unit: unit.trim() || 'sesi',
        deadline,
      });
      onGoalsChange([res.item, ...goals]);
      setTitle('');
      onNotify('success', 'Target belajar baru ditambahkan.');
    } catch {
      onNotify('error', 'Gagal menambah target.');
    }
  };

  const handleUpdateProgress = async (g: StudyGoal, val: number) => {
    try {
      const res = await updateGoalApi(g.id, {
        currentValue: val,
        status: val >= g.targetValue ? 'completed' : 'active',
      });
      onGoalsChange(goals.map((x) => (x.id === g.id ? res.item : x)));
    } catch {
      onNotify('error', 'Gagal memperbarui progres.');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteGoalApi(id);
      onGoalsChange(goals.filter((g) => g.id !== id));
      onNotify('success', 'Target dihapus.');
    } catch {
      onNotify('error', 'Gagal menghapus target.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-white/[0.08] bg-[#101219] p-4 space-y-3">
        <h2 className="text-xs font-semibold text-zinc-100">Buat Target Belajar Baru</h2>
        <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Contoh: Khatam Jurumiyah"
            className="sm:col-span-2 rounded-lg border border-zinc-700 bg-[#161923] px-3 py-2 text-xs text-zinc-100"
          />
          <input
            type="text"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Mapel"
            className="rounded-lg border border-zinc-700 bg-[#161923] px-3 py-2 text-xs text-zinc-100"
          />
          <div className="flex gap-1.5">
            <input
              type="number"
              min={1}
              value={targetValue}
              onChange={(e) => setTargetValue(Math.max(1, Number(e.target.value) || 1))}
              className="w-20 rounded-lg border border-zinc-700 bg-[#161923] px-2 py-2 text-xs text-zinc-100"
            />
            <input
              type="text"
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              placeholder="unit"
              className="flex-1 rounded-lg border border-zinc-700 bg-[#161923] px-2 py-2 text-xs text-zinc-100"
            />
          </div>
          <div className="flex gap-1.5">
            <input
              type="date"
              value={deadline}
              onChange={(e) => setDeadline(e.target.value)}
              className="flex-1 rounded-lg border border-zinc-700 bg-[#161923] px-2 py-2 text-xs text-zinc-100"
            />
            <button
              type="button"
              onClick={() => void handleAdd()}
              className="inline-flex items-center px-3 py-2 text-xs font-medium rounded-lg bg-indigo-600 text-white shrink-0"
              aria-label="Tambah target"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {goals.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-700 p-8 text-center text-xs text-zinc-400">
          Belum ada target belajar. Tetapkan target pertama Anda di atas.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {goals.map((g) => {
            const pct = g.targetValue > 0 ? Math.min(100, Math.round((g.currentValue / g.targetValue) * 100)) : 0;
            return (
              <div
                key={g.id}
                className={`rounded-xl border p-4 space-y-3 ${
                  g.status === 'completed' ? 'border-emerald-500/30 bg-emerald-500/5' : 'border-white/[0.08] bg-[#101219]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-zinc-100">{g.title}</p>
                    <p className="text-[11px] text-zinc-400">{g.subject} · Deadline {g.deadline}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDelete(g.id)}
                    className="p-1 text-zinc-500 hover:text-red-400"
                    aria-label="Hapus target"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-mono">
                    <span className="text-zinc-400">
                      {g.currentValue} / {g.targetValue} {g.unit}
                    </span>
                    <span className={g.status === 'completed' ? 'text-emerald-400' : 'text-indigo-300'}>{pct}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-zinc-900 overflow-hidden">
                    <div
                      className={`h-full transition-all ${g.status === 'completed' ? 'bg-emerald-500' : 'bg-indigo-500'}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <input
                    type="range"
                    min={0}
                    max={g.targetValue}
                    value={g.currentValue}
                    onChange={(e) => void handleUpdateProgress(g, Number(e.target.value))}
                    className="flex-1 accent-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      void handleUpdateProgress(g, g.status === 'completed' ? 0 : g.targetValue)
                    }
                    className="px-2.5 py-1 text-[11px] rounded-lg border border-zinc-700 text-zinc-200 hover:bg-zinc-800 shrink-0"
                  >
                    {g.status === 'completed' ? 'Ulangi' : 'Selesai'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
