import { useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  ChevronDown,
  ChevronRight,
  GitCompare,
  HelpCircle,
  Layers,
  Lightbulb,
  Loader2,
  Minimize2,
  RefreshCw,
  ScrollText,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  AnalysisInteractionItem,
  ExplanationDepth,
  FullAiAnalysis,
  InteractiveActionType,
} from '../../types';

function pageLabel(start: number, end: number): string {
  return start === end ? `hal. ${start}` : `hal. ${start}–${end}`;
}

export function PageCiteButton({
  pageStart,
  pageEnd,
  onJumpToReader,
}: {
  pageStart: number;
  pageEnd: number;
  onJumpToReader: (page?: number) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onJumpToReader(pageStart)}
      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-mono tabular-nums bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-500/25 transition-colors ml-1.5 whitespace-nowrap"
      title="Buka halaman di Document Reader"
    >
      <BookOpen className="w-2.5 h-2.5" />
      <span>{pageLabel(pageStart, pageEnd)}</span>
    </button>
  );
}

export function SummaryTabView({
  analysis,
  maxPages,
  busyAction,
  onRequestPageSummary,
  onJumpToReader,
}: {
  analysis: FullAiAnalysis;
  maxPages: number;
  busyAction: string | null;
  onRequestPageSummary: (pageStart: number, pageEnd: number, depth: ExplanationDepth) => void;
  onJumpToReader: (page?: number) => void;
}) {
  const [expandedCh, setExpandedCh] = useState<string | null>(
    analysis.chapterSummaries[0]?.chapterId ?? null
  );
  const [pStart, setPStart] = useState(1);
  const [pEnd, setPEnd] = useState(Math.min(3, Math.max(1, maxPages)));
  const [pDepth, setPDepth] = useState<ExplanationDepth>('menengah');

  const bs = analysis.bookSummary;

  return (
    <div className="space-y-8">
      {/* A. Ringkasan Keseluruhan Buku */}
      {bs && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
              Ringkasan Keseluruhan Buku
            </h3>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-zinc-400">
              Cakupan: {analysis.pagesCovered}/{analysis.totalPages} halaman
            </span>
          </div>

          <p className="text-sm sm:text-[15px] leading-relaxed text-slate-700 dark:text-zinc-300 max-w-prose">
            {bs.overview}
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
            <div className="rounded-lg border border-slate-200 dark:border-white/[0.07] bg-slate-50/70 dark:bg-white/[0.02] p-4">
              <p className="text-xs font-semibold text-slate-900 dark:text-zinc-200 mb-1.5">
                Tujuan Penulisan
              </p>
              <p className="text-sm text-slate-600 dark:text-zinc-300 leading-relaxed">
                {bs.purpose}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-white/[0.07] bg-slate-50/70 dark:bg-white/[0.02] p-4">
              <p className="text-xs font-semibold text-slate-900 dark:text-zinc-200 mb-1.5">
                Kesimpulan Keseluruhan
              </p>
              <p className="text-sm text-slate-600 dark:text-zinc-300 leading-relaxed">
                {bs.conclusion}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {bs.mainThemes.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-slate-900 dark:text-zinc-200 mb-2">
                  Tema Utama
                </p>
                <ul className="space-y-1.5 text-sm text-slate-700 dark:text-zinc-300">
                  {bs.mainThemes.map((t, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="text-indigo-500 mt-0.5">•</span>
                      <span>{t}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {bs.coreTopics.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-slate-900 dark:text-zinc-200 mb-2">
                  Pokok Pembahasan
                </p>
                <ul className="space-y-1.5 text-sm text-slate-700 dark:text-zinc-300">
                  {bs.coreTopics.map((t, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="text-blue-500 mt-0.5">•</span>
                      <span>{t}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
            <div className="rounded-lg border border-slate-200 dark:border-white/[0.07] p-4">
              <p className="text-xs font-semibold text-slate-900 dark:text-zinc-200 mb-1.5">
                Hubungan Antar Bab
              </p>
              <p className="text-sm text-slate-600 dark:text-zinc-300 leading-relaxed">
                {bs.chapterRelations}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-white/[0.07] p-4">
              <p className="text-xs font-semibold text-slate-900 dark:text-zinc-200 mb-1.5">
                Struktur Pemikiran Buku
              </p>
              <p className="text-sm text-slate-600 dark:text-zinc-300 leading-relaxed">
                {bs.thoughtStructure}
              </p>
            </div>
          </div>
        </section>
      )}

      {/* B & C. Ringkasan Per Bab & Per Subbab */}
      {analysis.chapterSummaries.length > 0 && (
        <section className="space-y-3 pt-6 border-t border-slate-200 dark:border-white/[0.06]">
          <h3 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
            Ringkasan Per Bab &amp; Subbab
          </h3>
          <div className="space-y-2.5">
            {analysis.chapterSummaries.map((ch) => {
              const isOpen = expandedCh === ch.chapterId;
              return (
                <div
                  key={ch.chapterId}
                  className="rounded-xl border border-slate-200 dark:border-white/[0.08] overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => setExpandedCh(isOpen ? null : ch.chapterId)}
                    className="w-full flex items-center justify-between gap-3 px-4 py-3.5 text-left bg-slate-50/70 dark:bg-white/[0.02] hover:bg-slate-100/80 dark:hover:bg-white/[0.04] transition-colors"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {isOpen ? (
                        <ChevronDown className="w-4 h-4 text-indigo-500 shrink-0" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                      )}
                      <span className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
                        {ch.title}
                      </span>
                    </div>
                    <span className="text-xs font-mono tabular-nums text-indigo-600 dark:text-indigo-400 shrink-0">
                      {pageLabel(ch.pageStart, ch.pageEnd)}
                    </span>
                  </button>

                  {isOpen && (
                    <div className="p-4 sm:p-5 space-y-4 bg-white dark:bg-[#101219] border-t border-slate-200 dark:border-white/[0.06]">
                      <div>
                        <p className="text-xs font-medium text-slate-500 dark:text-zinc-400 mb-1">
                          Pembahasan Utama
                        </p>
                        <p className="text-sm text-slate-700 dark:text-zinc-300 leading-relaxed">
                          {ch.mainDiscussion}
                        </p>
                      </div>

                      {ch.conceptExplanation && (
                        <div>
                          <p className="text-xs font-medium text-slate-500 dark:text-zinc-400 mb-1">
                            Penjelasan Konsep
                          </p>
                          <p className="text-sm text-slate-700 dark:text-zinc-300 leading-relaxed">
                            {ch.conceptExplanation}
                          </p>
                        </div>
                      )}

                      {ch.keyPoints.length > 0 && (
                        <div>
                          <p className="text-xs font-medium text-slate-500 dark:text-zinc-400 mb-1.5">
                            Poin Penting Bab
                          </p>
                          <ul className="space-y-1 text-sm text-slate-700 dark:text-zinc-300">
                            {ch.keyPoints.map((k, idx) => (
                              <li key={idx} className="flex items-start gap-2">
                                <span className="text-indigo-500">•</span>
                                <span>{k}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {ch.conclusion && (
                        <div className="rounded-lg bg-slate-50 dark:bg-white/[0.03] px-3.5 py-2.5 text-sm text-slate-700 dark:text-zinc-300">
                          <strong className="text-slate-900 dark:text-zinc-100">Kesimpulan Bab: </strong>
                          {ch.conclusion}
                        </div>
                      )}

                      {ch.subSections.length > 0 && (
                        <div className="pt-3 border-t border-slate-200 dark:border-white/[0.06] space-y-3">
                          <p className="text-xs font-semibold text-slate-900 dark:text-zinc-200">
                            Subbab ({ch.subSections.length})
                          </p>
                          {ch.subSections.map((sub, si) => (
                            <div
                              key={si}
                              className="pl-3.5 border-l-2 border-indigo-400/50 space-y-1.5"
                            >
                              <div className="flex flex-wrap items-center gap-1">
                                <h4 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                                  {sub.title}
                                </h4>
                                <PageCiteButton
                                  pageStart={sub.pageStart}
                                  pageEnd={sub.pageEnd}
                                  onJumpToReader={onJumpToReader}
                                />
                              </div>
                              <p className="text-xs sm:text-sm text-slate-700 dark:text-zinc-300 leading-relaxed">
                                {sub.summary}
                              </p>
                              <p className="text-xs text-slate-600 dark:text-zinc-400">
                                <strong>Gagasan Utama:</strong> {sub.mainIdea}
                              </p>
                              {sub.authorArgument && (
                                <p className="text-xs text-slate-600 dark:text-zinc-400">
                                  <strong>Argumen Penulis:</strong> {sub.authorArgument}
                                </p>
                              )}
                              {sub.importantTerms.length > 0 && (
                                <p className="text-xs text-slate-500 dark:text-zinc-400">
                                  <strong>Istilah:</strong> {sub.importantTerms.join(', ')}
                                </p>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* D. Ringkasan Per Halaman */}
      <section className="pt-6 border-t border-slate-200 dark:border-white/[0.06] space-y-3">
        <h3 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
          Ringkasan Per Halaman Tertentu
        </h3>
        <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.02] p-4 flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-[11px] font-medium text-slate-500 dark:text-zinc-400 mb-1">
              Dari Halaman
            </label>
            <input
              type="number"
              min={1}
              max={Math.max(1, maxPages)}
              value={pStart}
              onChange={(e) => {
                const v = Math.max(1, Number(e.target.value) || 1);
                setPStart(v);
                if (pEnd < v) setPEnd(v);
              }}
              className="w-24 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#12141C] px-3 py-1.5 text-xs font-mono text-slate-900 dark:text-zinc-100"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 dark:text-zinc-400 mb-1">
              Sampai Halaman
            </label>
            <input
              type="number"
              min={pStart}
              max={Math.min(Math.max(1, maxPages), pStart + 15)}
              value={pEnd}
              onChange={(e) => setPEnd(Math.max(pStart, Number(e.target.value) || pStart))}
              className="w-24 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#12141C] px-3 py-1.5 text-xs font-mono text-slate-900 dark:text-zinc-100"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 dark:text-zinc-400 mb-1">
              Tingkat Penjelasan
            </label>
            <select
              value={pDepth}
              onChange={(e) => setPDepth(e.target.value as ExplanationDepth)}
              className="rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#12141C] px-3 py-1.5 text-xs text-slate-900 dark:text-zinc-100"
            >
              <option value="mudah">Mudah</option>
              <option value="menengah">Menengah</option>
              <option value="mendalam">Mendalam</option>
            </select>
          </div>
          <button
            type="button"
            disabled={Boolean(busyAction)}
            onClick={() => onRequestPageSummary(pStart, pEnd, pDepth)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white"
          >
            {busyAction === 'page_summary' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>Ringkas Halaman</span>
          </button>
        </div>
        <p className="text-[11px] text-slate-500 dark:text-zinc-500">
          Hasil ringkasan halaman muncul pada tab <strong>Interaktif</strong> dan tersimpan otomatis di dokumen ini.
        </p>
      </section>
    </div>
  );
}

export function KeyPointsTabView({
  analysis,
  onJumpToReader,
}: {
  analysis: FullAiAnalysis;
  onJumpToReader: (page?: number) => void;
}) {
  const kp = analysis.keyPointExtractor;
  if (!kp) return <p className="text-sm text-slate-500 dark:text-zinc-400">Belum ada ekstraksi poin penting.</p>;

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <h3 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
          Poin Terpenting ({kp.keyPoints.length})
        </h3>
        <ol className="divide-y divide-slate-200 dark:divide-white/[0.06]">
          {kp.keyPoints.map((item, i) => (
            <li key={i} className="py-3 flex items-start gap-3">
              <span className="text-xs font-mono tabular-nums text-indigo-600 dark:text-indigo-400 pt-0.5 shrink-0">
                {String(i + 1).padStart(2, '0')}.
              </span>
              <div className="text-sm text-slate-700 dark:text-zinc-300 leading-relaxed">
                <span>{item.point}</span>
                <PageCiteButton pageStart={item.pageStart} pageEnd={item.pageEnd} onJumpToReader={onJumpToReader} />
              </div>
            </li>
          ))}
        </ol>
      </section>

      {kp.definitions.length > 0 && (
        <section className="space-y-3 pt-5 border-t border-slate-200 dark:border-white/[0.06]">
          <h3 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
            Definisi Penting
          </h3>
          <dl className="divide-y divide-slate-200 dark:divide-white/[0.06]">
            {kp.definitions.map((d, i) => (
              <div key={i} className="py-3 grid grid-cols-1 sm:grid-cols-12 gap-1 sm:gap-4">
                <dt className="sm:col-span-4 text-sm font-semibold text-slate-900 dark:text-zinc-100">
                  {d.term}
                  {d.arabicTerm && (
                    <span className="block font-arabic text-base font-normal text-indigo-600 dark:text-indigo-300" dir="rtl">
                      {d.arabicTerm}
                    </span>
                  )}
                </dt>
                <dd className="sm:col-span-8 text-sm text-slate-600 dark:text-zinc-300 leading-relaxed">
                  {d.definition}
                  <PageCiteButton pageStart={d.pageStart} pageEnd={d.pageEnd} onJumpToReader={onJumpToReader} />
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {kp.academicTerms.length > 0 && (
        <section className="space-y-3 pt-5 border-t border-slate-200 dark:border-white/[0.06]">
          <h3 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
            Istilah Akademik
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {kp.academicTerms.map((t, i) => (
              <div key={i} className="rounded-lg border border-slate-200 dark:border-white/[0.07] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                  <span className="text-sm font-semibold text-slate-900 dark:text-zinc-100">{t.term}</span>
                  <PageCiteButton pageStart={t.pageStart} pageEnd={t.pageEnd} onJumpToReader={onJumpToReader} />
                </div>
                <p className="text-xs text-slate-600 dark:text-zinc-300 leading-relaxed">{t.definition}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {kp.coreConcepts.length > 0 && (
        <section className="space-y-3 pt-5 border-t border-slate-200 dark:border-white/[0.06]">
          <h3 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
            Konsep Utama
          </h3>
          <div className="space-y-2.5">
            {kp.coreConcepts.map((c, i) => (
              <div key={i} className="rounded-lg bg-slate-50/70 dark:bg-white/[0.02] border border-slate-200 dark:border-white/[0.06] p-3.5">
                <span className="text-sm font-semibold text-slate-900 dark:text-zinc-100">{c.concept}</span>
                <PageCiteButton pageStart={c.pageStart} pageEnd={c.pageEnd} onJumpToReader={onJumpToReader} />
                <p className="text-xs sm:text-sm text-slate-600 dark:text-zinc-300 mt-1">{c.description}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {kp.quotesAndEvidence.length > 0 && (
        <section className="space-y-3 pt-5 border-t border-slate-200 dark:border-white/[0.06]">
          <h3 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
            Dalil &amp; Kutipan dalam Dokumen
          </h3>
          <div className="space-y-3">
            {kp.quotesAndEvidence.map((q, i) => (
              <blockquote
                key={i}
                className="rounded-xl border border-indigo-200/70 dark:border-indigo-500/20 bg-indigo-50/40 dark:bg-indigo-500/5 p-4 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="uppercase tracking-wider font-mono font-semibold text-indigo-700 dark:text-indigo-300">
                    {q.type}
                  </span>
                  <PageCiteButton pageStart={q.pageStart} pageEnd={q.pageEnd} onJumpToReader={onJumpToReader} />
                </div>
                <p
                  dir={q.isArabic ? 'rtl' : 'ltr'}
                  className={
                    q.isArabic
                      ? 'font-arabic text-lg text-slate-900 dark:text-zinc-100 leading-loose'
                      : 'text-sm italic text-slate-800 dark:text-zinc-200'
                  }
                >
                  {q.originalText}
                </p>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-zinc-300">{q.explanation}</p>
              </blockquote>
            ))}
          </div>
        </section>
      )}

      {kp.figuresAndEvents.length > 0 && (
        <section className="space-y-3 pt-5 border-t border-slate-200 dark:border-white/[0.06]">
          <h3 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
            Tokoh &amp; Peristiwa
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {kp.figuresAndEvents.map((f, i) => (
              <div key={i} className="rounded-lg border border-slate-200 dark:border-white/[0.07] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900 dark:text-zinc-100">{f.name}</span>
                  <PageCiteButton pageStart={f.pageStart} pageEnd={f.pageEnd} onJumpToReader={onJumpToReader} />
                </div>
                <p className="text-xs text-slate-600 dark:text-zinc-300 mt-1">{f.roleOrContext}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {kp.authorArguments.length > 0 && (
        <section className="space-y-3 pt-5 border-t border-slate-200 dark:border-white/[0.06]">
          <h3 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
            Argumen &amp; Pendapat Penulis
          </h3>
          <div className="space-y-2.5">
            {kp.authorArguments.map((arg, i) => (
              <div key={i} className="rounded-lg border border-slate-200 dark:border-white/[0.07] p-4 space-y-1">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="text-sm font-semibold text-slate-900 dark:text-zinc-100">{arg.claim}</p>
                  <PageCiteButton pageStart={arg.pageStart} pageEnd={arg.pageEnd} onJumpToReader={onJumpToReader} />
                </div>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-zinc-300 leading-relaxed">{arg.reasoning}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {kp.conclusions.length > 0 && (
        <section className="space-y-2 pt-5 border-t border-slate-200 dark:border-white/[0.06]">
          <h3 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
            Kesimpulan Penting
          </h3>
          <ul className="space-y-2">
            {kp.conclusions.map((c, i) => (
              <li key={i} className="text-sm text-slate-700 dark:text-zinc-300 flex items-start gap-2">
                <span className="text-indigo-500">•</span>
                <div>
                  <span>{c.point}</span>
                  <PageCiteButton pageStart={c.pageStart} pageEnd={c.pageEnd} onJumpToReader={onJumpToReader} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export function DeepExplanationTabView({
  analysis,
  onJumpToReader,
}: {
  analysis: FullAiAnalysis;
  onJumpToReader: (page?: number) => void;
}) {
  const [level, setLevel] = useState<ExplanationDepth>('mudah');
  const exp = analysis.deepExplanation;
  if (!exp) return <p className="text-sm text-slate-500 dark:text-zinc-400">Belum ada penjelasan bertingkat.</p>;

  const text = level === 'mudah' ? exp.easy : level === 'menengah' ? exp.medium : exp.deep;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            { id: 'mudah', label: 'Mudah (Pemula)' },
            { id: 'menengah', label: 'Menengah (Akademik)' },
            { id: 'mendalam', label: 'Mendalam (Analisis)' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setLevel(item.id)}
            className={`px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors ${
              level === item.id
                ? 'bg-indigo-600 border-indigo-600 text-white'
                : 'border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-white/[0.04]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <article className="max-w-prose space-y-3">
        <h3 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
          {level === 'mudah'
            ? 'Penjelasan Sederhana untuk Pemula'
            : level === 'menengah'
            ? 'Penjelasan Akademik dengan Contoh'
            : 'Analisis Mendalam & Hubungan Konsep'}
        </h3>
        <p className="text-sm sm:text-[15px] leading-relaxed text-slate-700 dark:text-zinc-300 whitespace-pre-line">
          {text}
        </p>
      </article>

      {exp.analogies.length > 0 && (
        <section className="pt-5 border-t border-slate-200 dark:border-white/[0.06] space-y-2.5">
          <h4 className="text-sm font-semibold text-slate-900 dark:text-zinc-100 flex items-center gap-1.5">
            <Lightbulb className="w-4 h-4 text-amber-500" />
            <span>Contoh &amp; Analogi Pendukung</span>
          </h4>
          <ul className="space-y-2">
            {exp.analogies.map((a, i) => (
              <li
                key={i}
                className="rounded-lg bg-amber-50/60 dark:bg-amber-500/5 border border-amber-200/70 dark:border-amber-500/20 px-4 py-3 text-sm text-slate-700 dark:text-zinc-300"
              >
                {a}
              </li>
            ))}
          </ul>
        </section>
      )}

      {exp.pageRefs.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 pt-2">
          <span className="text-xs text-slate-500 dark:text-zinc-400">Halaman rujukan:</span>
          {exp.pageRefs.map((p) => (
            <PageCiteButton key={p} pageStart={p} pageEnd={p} onJumpToReader={onJumpToReader} />
          ))}
        </div>
      )}
    </div>
  );
}

export function ArabicIslamicTabView({
  analysis,
  onJumpToReader,
}: {
  analysis: FullAiAnalysis;
  onJumpToReader: (page?: number) => void;
}) {
  const ar = analysis.arabicAnalysis;
  if (!ar) {
    return (
      <p className="text-sm text-slate-500 dark:text-zinc-400">
        Dokumen ini tidak terdeteksi mengandung teks Arab atau bahasan kitab Islam.
      </p>
    );
  }

  return (
    <div className="space-y-7">
      <div className="rounded-lg border border-indigo-200/70 dark:border-indigo-500/20 bg-indigo-50/40 dark:bg-indigo-500/5 px-4 py-3 text-xs text-indigo-800 dark:text-indigo-200">
        {ar.externalNotesDisclaimer}
      </div>

      {ar.bilingualPassages.length > 0 && (
        <section className="space-y-3">
          <h3 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
            Teks Arab Asli &amp; Penjelasan Indonesia
          </h3>
          <div className="space-y-3">
            {ar.bilingualPassages.map((b, i) => (
              <div
                key={i}
                className="grid grid-cols-1 md:grid-cols-2 gap-4 rounded-xl border border-slate-200 dark:border-white/[0.08] p-4 bg-slate-50/50 dark:bg-white/[0.02]"
              >
                <div dir="rtl" className="font-arabic text-xl leading-loose text-slate-900 dark:text-zinc-100 md:border-l md:border-slate-200 md:dark:border-white/[0.08] md:pl-4">
                  {b.arabicOriginal}
                </div>
                <div className="space-y-2 text-sm text-slate-700 dark:text-zinc-300 leading-relaxed">
                  <p>{b.indonesianExplanation}</p>
                  <PageCiteButton pageStart={b.pageStart} pageEnd={b.pageEnd} onJumpToReader={onJumpToReader} />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {ar.keyArabicTerms.length > 0 && (
        <section className="space-y-3 pt-5 border-t border-slate-200 dark:border-white/[0.06]">
          <h3 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
            Istilah Arab Kunci
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {ar.keyArabicTerms.map((t, i) => (
              <div key={i} className="rounded-lg border border-slate-200 dark:border-white/[0.07] p-3.5 space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <span dir="rtl" className="font-arabic text-lg text-indigo-700 dark:text-indigo-300">
                    {t.arabic}
                  </span>
                  <PageCiteButton pageStart={t.pageStart} pageEnd={t.pageEnd} onJumpToReader={onJumpToReader} />
                </div>
                <p className="text-xs font-mono text-slate-500 dark:text-zinc-400">
                  {t.transliteration} — {t.meaning}
                </p>
                <p className="text-xs sm:text-sm text-slate-700 dark:text-zinc-300">{t.explanation}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {ar.versesAndHadiths.length > 0 && (
        <section className="space-y-3 pt-5 border-t border-slate-200 dark:border-white/[0.06]">
          <h3 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
            Ayat, Hadits &amp; Dalil dalam Sumber
          </h3>
          <div className="space-y-3">
            {ar.versesAndHadiths.map((q, i) => (
              <div key={i} className="rounded-lg border border-slate-200 dark:border-white/[0.07] p-4 space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-mono uppercase font-semibold text-indigo-600 dark:text-indigo-400">{q.type}</span>
                  <PageCiteButton pageStart={q.pageStart} pageEnd={q.pageEnd} onJumpToReader={onJumpToReader} />
                </div>
                <p dir={q.isArabic ? 'rtl' : 'ltr'} className={q.isArabic ? 'font-arabic text-lg text-slate-900 dark:text-zinc-100' : 'text-sm italic text-slate-800 dark:text-zinc-200'}>
                  {q.originalText}
                </p>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-zinc-300">{q.explanation}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {ar.scholarOpinions.length > 0 && (
        <section className="space-y-3 pt-5 border-t border-slate-200 dark:border-white/[0.06]">
          <h3 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
            Pendapat Ulama dalam Sumber
          </h3>
          <div className="space-y-2.5">
            {ar.scholarOpinions.map((s, i) => (
              <div key={i} className="rounded-lg border border-slate-200 dark:border-white/[0.07] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900 dark:text-zinc-100">{s.scholar}</span>
                  <PageCiteButton pageStart={s.pageStart} pageEnd={s.pageEnd} onJumpToReader={onJumpToReader} />
                </div>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-zinc-300 mt-1">{s.opinion}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {(ar.discussionStructure || ar.interTopicRelations) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-4 border-t border-slate-200 dark:border-white/[0.06]">
          {ar.discussionStructure && (
            <div className="rounded-lg border border-slate-200 dark:border-white/[0.07] p-4">
              <p className="text-xs font-semibold text-slate-900 dark:text-zinc-200 mb-1.5">Struktur Pembahasan Kitab</p>
              <p className="text-sm text-slate-600 dark:text-zinc-300 leading-relaxed">{ar.discussionStructure}</p>
            </div>
          )}
          {ar.interTopicRelations && (
            <div className="rounded-lg border border-slate-200 dark:border-white/[0.07] p-4">
              <p className="text-xs font-semibold text-slate-900 dark:text-zinc-200 mb-1.5">Hubungan Antar Pembahasan</p>
              <p className="text-sm text-slate-600 dark:text-zinc-300 leading-relaxed">{ar.interTopicRelations}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function StudyReportTabView({ analysis }: { analysis: FullAiAnalysis }) {
  const rep = analysis.studyReport;
  if (!rep) return <p className="text-sm text-slate-500 dark:text-zinc-400">Study Report belum tersedia.</p>;
  const id = rep.documentIdentity;

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.02] p-5">
        <div className="flex items-center gap-2 mb-3">
          <ScrollText className="w-4 h-4 text-indigo-500" />
          <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
            Identitas &amp; Cakupan Dokumen
          </h3>
        </div>
        <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-3 text-xs">
          <div>
            <dt className="text-slate-500 dark:text-zinc-500">Judul</dt>
            <dd className="font-medium text-slate-900 dark:text-zinc-200 mt-0.5">{id.title}</dd>
          </div>
          <div>
            <dt className="text-slate-500 dark:text-zinc-500">Format</dt>
            <dd className="font-mono text-slate-900 dark:text-zinc-200 mt-0.5">{id.fileType}</dd>
          </div>
          <div>
            <dt className="text-slate-500 dark:text-zinc-500">Total Halaman</dt>
            <dd className="font-mono tabular-nums text-slate-900 dark:text-zinc-200 mt-0.5">{id.totalPages}</dd>
          </div>
          <div>
            <dt className="text-slate-500 dark:text-zinc-500">Cakupan Analisis</dt>
            <dd className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5">
              {id.coveragePercent}% ({id.analyzedBatches}/{id.totalBatches} bagian)
            </dd>
          </div>
          <div>
            <dt className="text-slate-500 dark:text-zinc-500">Bahasa / Arab</dt>
            <dd className="text-slate-900 dark:text-zinc-200 mt-0.5">
              {id.languages.join(', ').toUpperCase() || 'ID'} {id.hasArabic ? '(RTL)' : ''}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500 dark:text-zinc-500">Sumber OCR</dt>
            <dd className="text-slate-900 dark:text-zinc-200 mt-0.5">{id.ocrUsed ? 'Ya (Gemini OCR)' : 'Teks asli'}</dd>
          </div>
        </dl>
      </div>

      <section className="space-y-2 max-w-prose">
        <h3 className="text-base font-semibold text-slate-900 dark:text-zinc-100">Gambaran Umum</h3>
        <p className="text-sm text-slate-700 dark:text-zinc-300 leading-relaxed">{rep.overview}</p>
      </section>

      <section className="space-y-2 max-w-prose">
        <h3 className="text-base font-semibold text-slate-900 dark:text-zinc-100">Struktur Pembahasan</h3>
        <p className="text-sm text-slate-700 dark:text-zinc-300 leading-relaxed">{rep.discussionStructure}</p>
      </section>

      <section className="space-y-2 max-w-prose">
        <h3 className="text-base font-semibold text-slate-900 dark:text-zinc-100">Ringkasan Bab</h3>
        <p className="text-sm text-slate-700 dark:text-zinc-300 leading-relaxed">{rep.chapterOverview}</p>
      </section>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-lg border border-slate-200 dark:border-white/[0.07] p-4 space-y-2">
          <h4 className="text-xs font-semibold text-slate-900 dark:text-zinc-200">Konsep Penting</h4>
          <ul className="space-y-1 text-sm text-slate-700 dark:text-zinc-300">
            {rep.keyConcepts.map((c, i) => (
              <li key={i}>• {c}</li>
            ))}
          </ul>
        </div>
        <div className="rounded-lg border border-slate-200 dark:border-white/[0.07] p-4 space-y-2">
          <h4 className="text-xs font-semibold text-slate-900 dark:text-zinc-200">Istilah Akademik</h4>
          <div className="flex flex-wrap gap-1.5">
            {rep.academicTerms.map((t, i) => (
              <span
                key={i}
                className="px-2 py-0.5 rounded-md text-xs bg-slate-100 dark:bg-white/[0.06] text-slate-700 dark:text-zinc-200"
              >
                {t}
              </span>
            ))}
          </div>
        </div>
      </div>

      <section className="space-y-2 max-w-prose">
        <h3 className="text-base font-semibold text-slate-900 dark:text-zinc-100">Kesimpulan</h3>
        <p className="text-sm text-slate-700 dark:text-zinc-300 leading-relaxed">{rep.conclusion}</p>
      </section>

      {rep.furtherStudy.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
            Hal yang Perlu Dipelajari Lebih Lanjut
          </h3>
          <ul className="space-y-1.5 text-sm text-slate-700 dark:text-zinc-300">
            {rep.furtherStudy.map((f, i) => (
              <li key={i} className="flex items-start gap-2">
                <span className="text-indigo-500">→</span>
                <span>{f}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-black/25 p-4 text-xs text-slate-600 dark:text-zinc-400">
        <strong className="text-slate-800 dark:text-zinc-200">Catatan Pemisahan Sumber: </strong>
        {analysis.externalKnowledgeNote}
      </div>
    </div>
  );
}

export function InteractiveTabView({
  interactions,
  busyAction,
  onRunAction,
  onDeleteInteraction,
  onJumpToReader,
}: {
  interactions: AnalysisInteractionItem[];
  busyAction: string | null;
  onRunAction: (payload: {
    action: InteractiveActionType;
    topic?: string;
    conceptA?: string;
    conceptB?: string;
    depth?: ExplanationDepth;
  }) => void;
  onDeleteInteraction: (id: string) => void;
  onJumpToReader: (page?: number) => void;
}) {
  const [topic, setTopic] = useState('');
  const [conceptA, setConceptA] = useState('');
  const [conceptB, setConceptB] = useState('');
  const [depth, setDepth] = useState<ExplanationDepth>('menengah');

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.02] p-4 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-8">
            <label className="block text-[11px] font-medium text-slate-500 dark:text-zinc-400 mb-1">
              Topik / Bagian Materi (opsional untuk seluruh buku)
            </label>
            <input
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="Misal: Metode penelitian, pengertian i'rab, atau bab tertentu..."
              className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#12141C] px-3 py-2 text-xs text-slate-900 dark:text-zinc-100"
            />
          </div>
          <div className="sm:col-span-4">
            <label className="block text-[11px] font-medium text-slate-500 dark:text-zinc-400 mb-1">
              Tingkat Penjelasan
            </label>
            <select
              value={depth}
              onChange={(e) => setDepth(e.target.value as ExplanationDepth)}
              className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#12141C] px-3 py-2 text-xs text-slate-900 dark:text-zinc-100"
            >
              <option value="mudah">Mudah</option>
              <option value="menengah">Menengah</option>
              <option value="mendalam">Mendalam</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: 'reexplain', label: 'Penjelasan Ulang', icon: RefreshCw },
              { id: 'shorter', label: 'Lebih Singkat', icon: Minimize2 },
              { id: 'deeper', label: 'Lebih Mendalam', icon: Layers },
              { id: 'examples', label: 'Minta Contoh', icon: Lightbulb },
              { id: 'questions', label: 'Buat Pertanyaan', icon: HelpCircle },
            ] as const
          ).map((btn) => {
            const Icon = btn.icon;
            return (
              <button
                key={btn.id}
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => onRunAction({ action: btn.id, topic: topic.trim() || undefined, depth })}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#12141C] hover:border-indigo-400 text-slate-700 dark:text-zinc-200 disabled:opacity-50"
              >
                {busyAction === btn.id ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-500" />
                ) : (
                  <Icon className="w-3.5 h-3.5 text-indigo-500" />
                )}
                <span>{btn.label}</span>
              </button>
            );
          })}
        </div>

        <div className="pt-3 border-t border-slate-200 dark:border-white/[0.06] grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
          <div className="sm:col-span-4">
            <label className="block text-[11px] font-medium text-slate-500 dark:text-zinc-400 mb-1">
              Konsep A
            </label>
            <input
              type="text"
              value={conceptA}
              onChange={(e) => setConceptA(e.target.value)}
              placeholder="Misal: Kualitatif"
              className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#12141C] px-3 py-2 text-xs text-slate-900 dark:text-zinc-100"
            />
          </div>
          <div className="sm:col-span-4">
            <label className="block text-[11px] font-medium text-slate-500 dark:text-zinc-400 mb-1">
              Konsep B
            </label>
            <input
              type="text"
              value={conceptB}
              onChange={(e) => setConceptB(e.target.value)}
              placeholder="Misal: Kuantitatif"
              className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#12141C] px-3 py-2 text-xs text-slate-900 dark:text-zinc-100"
            />
          </div>
          <div className="sm:col-span-4">
            <button
              type="button"
              disabled={Boolean(busyAction) || !conceptA.trim() || !conceptB.trim()}
              onClick={() =>
                onRunAction({
                  action: 'compare',
                  conceptA: conceptA.trim(),
                  conceptB: conceptB.trim(),
                  depth,
                })
              }
              className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white"
            >
              {busyAction === 'compare' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <GitCompare className="w-3.5 h-3.5" />
              )}
              <span>Bandingkan Konsep</span>
            </button>
          </div>
        </div>
      </div>

      {/* Saved Interactive Results */}
      {interactions.length === 0 ? (
        <p className="text-sm text-slate-500 dark:text-zinc-400 text-center py-8">
          Belum ada hasil interaksi. Pilih bab di panel kiri, ringkas halaman tertentu, atau gunakan tombol di atas.
        </p>
      ) : (
        <div className="space-y-4">
          {interactions.map((item) => (
            <article
              key={item.id}
              className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219] p-5 space-y-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-mono text-indigo-600 dark:text-indigo-400">
                    {item.promptSummary}
                  </p>
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-zinc-100 mt-0.5">
                    {item.title}
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={() => onDeleteInteraction(item.id)}
                  className="text-slate-400 hover:text-red-500 p-1"
                  aria-label="Hapus hasil interaksi"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              {item.notFoundInSource && (
                <div className="flex items-center gap-2 text-xs text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-500/30 px-3 py-2 rounded-lg">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>Sebagian atau seluruh informasi tidak ditemukan langsung dalam teks sumber dokumen.</span>
                </div>
              )}

              {item.arabicOriginal && (
                <div dir="rtl" className="font-arabic text-lg leading-loose bg-slate-50 dark:bg-black/30 rounded-lg p-3.5 border-r-2 border-indigo-500 text-slate-900 dark:text-zinc-100">
                  {item.arabicOriginal}
                </div>
              )}

              <p className="text-sm text-slate-700 dark:text-zinc-300 leading-relaxed whitespace-pre-line">
                {item.answer}
              </p>

              {item.sourceCitations.length > 0 && (
                <div className="flex flex-wrap items-center gap-1 pt-2">
                  <span className="text-[11px] text-slate-500 dark:text-zinc-400">Sumber:</span>
                  {item.sourceCitations.map((c, idx) => (
                    <PageCiteButton
                      key={idx}
                      pageStart={c.pageStart}
                      pageEnd={c.pageEnd}
                      onJumpToReader={onJumpToReader}
                    />
                  ))}
                </div>
              )}

              {item.externalNotes.length > 0 && (
                <div className="rounded-lg bg-slate-100/80 dark:bg-white/[0.03] px-3.5 py-2.5 text-xs text-slate-600 dark:text-zinc-400 space-y-1">
                  <p className="font-semibold text-slate-800 dark:text-zinc-200">Informasi Eksternal AI (di luar dokumen):</p>
                  {item.externalNotes.map((n, ni) => (
                    <p key={ni}>• {n}</p>
                  ))}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
