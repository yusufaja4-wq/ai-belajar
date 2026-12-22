import {
  ArrowRight,
  AudioLines,
  BarChart3,
  BookOpen,
  ClipboardCheck,
  FileSearch,
  GitBranch,
  Languages,
  Layers,
  MessageSquareText,
  RefreshCcw,
  Target,
  Upload,
} from 'lucide-react';
import { ASSET_PATHS } from '../data/initialData';
import { GREETINGS } from '../data/translations';
import { SafeImage } from '../components/ui/SafeImage';
import { EmptyState } from '../components/ui/EmptyState';
import { formatBytes, formatRelativeDate } from '../utils/format';
import type { AppState, RouteId } from '../types';

interface DashboardPageProps {
  state: AppState;
  studyMaterialCount: number;
  onNavigate: (route: RouteId) => void;
  onOpenDocument: (docId: string, route: RouteId) => void;
}

export function DashboardPage({
  state,
  studyMaterialCount,
  onNavigate,
  onOpenDocument,
}: DashboardPageProps) {
  const { settings, documents, flashcards, quizAttempts, activities } = state;
  const hour = new Date().getHours();
  const greetSet = GREETINGS[settings.language];
  const greetingText =
    hour < 11 ? greetSet.morning : hour < 17 ? greetSet.afternoon : greetSet.evening;

  const totalDocs = documents.length;
  const avgProgress =
    totalDocs > 0
      ? Math.round(documents.reduce((acc, d) => acc + d.progress, 0) / totalDocs)
      : 0;
  const masteredCards = flashcards.filter((c) => c.mastery === 'hafal').length;
  const recentDocs = [...documents]
    .sort(
      (a, b) =>
        new Date(b.lastOpenedAt ?? b.uploadedAt).getTime() -
        new Date(a.lastOpenedAt ?? a.uploadedAt).getTime()
    )
    .slice(0, 4);
  const recentActivities = activities.slice(0, 5);

  const quickTools: { id: RouteId; title: string; subtitle: string; icon: typeof Languages }[] = [
    {
      id: 'personal',
      title: 'Personal Learning',
      subtitle: 'Study planner, kalender, target, habit & weakness AI',
      icon: Target,
    },
    {
      id: 'chat',
      title: 'AI Study Chat',
      subtitle: 'Tanya jawab berbasis dokumen lengkap dengan kutipan halaman',
      icon: MessageSquareText,
    },
    {
      id: 'arabic',
      title: 'Arabic Academic Assistant',
      subtitle: "Terjemah kata, harakat, nahwu, sharaf & i'rab",
      icon: Languages,
    },
    {
      id: 'mindmap',
      title: 'Mind Map',
      subtitle: 'Susun peta konsep interaktif dan relasi bab materi',
      icon: GitBranch,
    },
    {
      id: 'flashcard',
      title: 'Flashcards',
      subtitle: `${masteredCards}/${flashcards.length} kartu ditandai hafal`,
      icon: Layers,
    },
    {
      id: 'review',
      title: 'Review (SRS)',
      subtitle: 'Pengulangan terjadwal cerdas algoritma SM-2',
      icon: RefreshCcw,
    },
    {
      id: 'quiz',
      title: 'Quiz & Exams',
      subtitle: 'Latihan adaptif, simulasi ujian & penilaian rubrik AI',
      icon: ClipboardCheck,
    },
    {
      id: 'stats',
      title: 'Learning Statistics',
      subtitle: 'Pantau tren nilai, topik lemah & jadwal review',
      icon: BarChart3,
    },
  ];

  return (
    <div className="space-y-8">
      {/* Hero section with bespoke architectural study visual */}
      <section className="relative overflow-hidden rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-[#0B0D14]">
        <div className="absolute inset-0">
          <SafeImage
            src={ASSET_PATHS.heroWorkspace}
            alt="Ruang studi akademik AI STUDY MASTER"
            fallbackTitle="AI STUDY MASTER"
            className="w-full h-full object-cover object-center opacity-55 dark:opacity-50"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#090A0F]/95 via-[#090A0F]/80 to-[#090A0F]/35" />
        </div>

        <div className="relative z-10 px-6 py-9 sm:px-10 sm:py-12 max-w-2xl">
          <p className="text-xs font-medium tracking-wide text-indigo-300 mb-2">
            Your Personal AI Professor
          </p>
          <h1 className="text-2xl sm:text-4xl font-semibold tracking-tight text-white leading-tight mb-3">
            {greetingText}, {settings.name}
          </h1>
          <p className="text-sm sm:text-[15px] text-zinc-300 leading-relaxed mb-7 max-w-xl">
            {greetSet.subtitle}
          </p>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('analysis')}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white transition-colors whitespace-nowrap shrink-0"
            >
              <BookOpen className="w-4 h-4" />
              <span>Mulai Belajar</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('tutor')}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-white backdrop-blur-xs transition-colors whitespace-nowrap shrink-0"
            >
              <AudioLines className="w-4 h-4" />
              <span>Bicara dengan Dosen AI</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('upload')}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg text-zinc-200 hover:text-white hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="w-4 h-4" />
              <span>Upload Materi</span>
            </button>
          </div>
        </div>
      </section>

      {/* Full-width 4-column metric strip */}
      <section aria-label="Statistik pembelajaran" className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-white/[0.08] rounded-xl bg-white dark:bg-[#101219] divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-white/[0.06]">
        <div className="px-5 py-4 sm:px-6 sm:py-5">
          <p className="text-xs text-slate-500 dark:text-zinc-400 mb-1.5">Total Dokumen</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-zinc-100">
            {totalDocs}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-zinc-500 mt-1">
            {state.folders.length} folder perpustakaan
          </p>
        </div>

        <div className="px-5 py-4 sm:px-6 sm:py-5 border-l border-slate-200 dark:border-white/[0.06] lg:border-l-0">
          <p className="text-xs text-slate-500 dark:text-zinc-400 mb-1.5">Total Materi</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-zinc-100">
            {studyMaterialCount}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-zinc-500 mt-1">
            {flashcards.length} flashcard tersimpan
          </p>
        </div>

        <div className="px-5 py-4 sm:px-6 sm:py-5">
          <p className="text-xs text-slate-500 dark:text-zinc-400 mb-1.5">Total Ringkasan</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-zinc-100">
            {state.summaries.length}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-zinc-500 mt-1">
            {quizAttempts.length} sesi evaluasi selesai
          </p>
        </div>

        <div className="px-5 py-4 sm:px-6 sm:py-5 border-l border-slate-200 dark:border-white/[0.06] lg:border-l-0">
          <p className="text-xs text-slate-500 dark:text-zinc-400 mb-1.5">Progress Belajar</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-zinc-100">
            {avgProgress}%
          </p>
          <div className="w-full h-1.5 bg-slate-200 dark:bg-zinc-800 rounded-full mt-2 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-violet-500 to-blue-500 rounded-full transition-all duration-300"
              style={{ width: `${avgProgress}%` }}
            />
          </div>
        </div>
      </section>

      {/* Main two-column workspace: Recent documents & Activity history */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Materi Terakhir Dipelajari */}
        <section className="lg:col-span-7 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
              Materi Terakhir Dipelajari
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('library')}
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap shrink-0"
            >
              <span>Lihat Perpustakaan</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {recentDocs.length === 0 ? (
            <EmptyState
              icon={FileSearch}
              title="Belum ada materi di perpustakaan"
              description="Unggah dokumen PDF, DOCX, PPTX, TXT, atau gambar halaman kitab untuk mulai menyusun catatan belajar Anda."
              action={
                <button
                  type="button"
                  onClick={() => onNavigate('upload')}
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white"
                >
                  Upload Materi Pertama
                </button>
              }
            />
          ) : (
            <div className="border border-slate-200 dark:border-white/[0.08] rounded-xl bg-white dark:bg-[#101219] divide-y divide-slate-200 dark:divide-white/[0.06] overflow-hidden">
              {recentDocs.map((doc) => (
                <div
                  key={doc.id}
                  className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-white/[0.02] transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => onOpenDocument(doc.id, 'analysis')}
                      className="text-sm font-semibold text-slate-900 dark:text-zinc-100 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors text-left truncate block w-full"
                    >
                      {doc.title}
                    </button>
                    <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span>{doc.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{doc.fileType}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{formatBytes(doc.fileSizeBytes)}</span>
                      {doc.isSample && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Contoh</span>
                        </>
                      )}
                    </p>
                  </div>

                  <div className="flex items-center gap-4 shrink-0">
                    <div className="flex items-center gap-2 min-w-[92px]">
                      <div className="w-16 h-1.5 bg-slate-200 dark:bg-zinc-800 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-indigo-500 rounded-full"
                          style={{ width: `${doc.progress}%` }}
                        />
                      </div>
                      <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-zinc-400">
                        {doc.progress}%
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenDocument(doc.id, 'analysis')}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-zinc-700/80 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
                    >
                      Buka
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Riwayat Aktivitas */}
        <section className="lg:col-span-5 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
              Riwayat Aktivitas
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap shrink-0"
            >
              <span>Selengkapnya</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="border border-slate-200 dark:border-white/[0.08] rounded-xl bg-white dark:bg-[#101219] divide-y divide-slate-200 dark:divide-white/[0.06]">
            {recentActivities.length === 0 ? (
              <p className="px-5 py-8 text-xs text-center text-slate-500 dark:text-zinc-400">
                Belum ada catatan aktivitas terbaru.
              </p>
            ) : (
              recentActivities.map((act) => (
                <div key={act.id} className="px-5 py-3.5">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="text-[13px] font-medium text-slate-900 dark:text-zinc-100 truncate">
                      {act.title}
                    </p>
                    <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-zinc-500 whitespace-nowrap shrink-0">
                      {formatRelativeDate(act.timestamp)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5 line-clamp-1">
                    {act.description}
                  </p>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Quick access learning instruments */}
      <section className="space-y-4">
        <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
          Instrumen Belajar
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {quickTools.map((tool) => {
            const Icon = tool.icon;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => onNavigate(tool.id)}
                className="group text-left p-5 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219] hover:border-indigo-400/60 dark:hover:border-indigo-500/40 transition-colors"
              >
                <div className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-white/[0.05] text-indigo-600 dark:text-indigo-400 flex items-center justify-center mb-4">
                  <Icon className="w-4.5 h-4.5" strokeWidth={1.7} />
                </div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100 group-hover:text-indigo-600 dark:group-hover:text-indigo-300 transition-colors mb-1">
                  {tool.title}
                </h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400 leading-relaxed">
                  {tool.subtitle}
                </p>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
