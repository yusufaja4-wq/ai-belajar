import { useState } from 'react';
import { BookMarked, Plus, Search, Trash2, Edit3, Save, X, Sparkles } from 'lucide-react';
import { createId } from '../store/useAppState';
import { EmptyState } from '../components/ui/EmptyState';
import { ConfirmModal } from '../components/ui/ConfirmModal';
import { formatRelativeDate } from '../utils/format';
import type { StudyDocument, SummaryNote } from '../types';

interface SummaryPageProps {
  summaries: SummaryNote[];
  documents: StudyDocument[];
  onUpsert: (note: SummaryNote, isNew: boolean) => void;
  onDelete: (id: string) => void;
  onOpenAnalyzer?: () => void;
  onNotify: (type: 'success' | 'info', text: string) => void;
}

export function SummaryPage({
  summaries,
  documents,
  onUpsert,
  onDelete,
  onOpenAnalyzer,
  onNotify,
}: SummaryPageProps) {
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(summaries[0]?.id ?? null);
  const [editingNote, setEditingNote] = useState<SummaryNote | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [takeawayInput, setTakeawayInput] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);

  const filtered = summaries.filter((s) => {
    const q = query.toLowerCase();
    return (
      s.title.toLowerCase().includes(q) ||
      s.subject.toLowerCase().includes(q) ||
      s.content.toLowerCase().includes(q)
    );
  });

  const activeNote =
    filtered.find((s) => s.id === selectedId) ?? filtered[0] ?? null;

  const startCreate = () => {
    setIsCreating(true);
    setEditingNote({
      id: createId('sum'),
      documentId: documents[0]?.id ?? null,
      title: '',
      subject: '',
      content: '',
      keyTakeaways: [],
      updatedAt: new Date().toISOString(),
    });
    setTakeawayInput('');
  };

  const startEdit = (note: SummaryNote) => {
    setIsCreating(false);
    setEditingNote({ ...note, keyTakeaways: [...note.keyTakeaways] });
    setTakeawayInput('');
  };

  const handleSave = () => {
    if (!editingNote || !editingNote.title.trim()) {
      onNotify('info', 'Judul ringkasan wajib diisi.');
      return;
    }
    const clean: SummaryNote = {
      ...editingNote,
      title: editingNote.title.trim(),
      subject: editingNote.subject.trim() || 'Umum',
      updatedAt: new Date().toISOString(),
      isSample: false,
    };
    onUpsert(clean, isCreating);
    setSelectedId(clean.id);
    setEditingNote(null);
    onNotify('success', isCreating ? 'Ringkasan pelajaran ditambahkan.' : 'Ringkasan diperbarui.');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100">
            Ringkasan Pelajaran
          </h1>
          <p className="text-sm text-slate-600 dark:text-zinc-400 mt-1">
            Himpunan intisari bab dan catatan terstruktur dari materi yang Anda pelajari.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          {onOpenAnalyzer && (
            <button
              type="button"
              onClick={onOpenAnalyzer}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-indigo-300 dark:border-indigo-500/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-500/10 transition-colors whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Ringkas via AI</span>
            </button>
          )}
          <button
            type="button"
            onClick={startCreate}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Buat Ringkasan</span>
          </button>
        </div>
      </div>

      {/* Search */}
      <div className="relative max-w-md">
        <Search className="w-4 h-4 text-slate-400 dark:text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Cari judul, mata pelajaran, atau isi ringkasan..."
          className="w-full pl-10 pr-4 py-2 text-sm rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#12141C] text-slate-900 dark:text-zinc-100"
        />
      </div>

      {editingNote ? (
        <section className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219] p-6 space-y-5">
          <div className="flex items-center justify-between gap-4 border-b border-slate-200 dark:border-white/[0.06] pb-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
              {isCreating ? 'Ringkasan Pelajaran Baru' : 'Edit Ringkasan Pelajaran'}
            </h2>
            <button
              type="button"
              onClick={() => setEditingNote(null)}
              className="p-1.5 rounded-md text-slate-400 hover:text-slate-900 dark:hover:text-white"
              aria-label="Tutup editor"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1.5">
                Judul Ringkasan
              </label>
              <input
                type="text"
                value={editingNote.title}
                onChange={(e) => setEditingNote({ ...editingNote, title: e.target.value })}
                placeholder="Misal: Intisari Bab Fi'il Madhi & Mudhari'"
                className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#161923] px-3 py-2 text-sm text-slate-900 dark:text-zinc-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1.5">
                Mata Pelajaran / Topik
              </label>
              <input
                type="text"
                value={editingNote.subject}
                onChange={(e) => setEditingNote({ ...editingNote, subject: e.target.value })}
                placeholder="Misal: Nahwu Dasar"
                className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#161923] px-3 py-2 text-sm text-slate-900 dark:text-zinc-100"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1.5">
              Dokumen Terkait (Opsional)
            </label>
            <select
              value={editingNote.documentId ?? ''}
              onChange={(e) =>
                setEditingNote({ ...editingNote, documentId: e.target.value || null })
              }
              className="w-full max-w-md rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#161923] px-3 py-2 text-sm text-slate-900 dark:text-zinc-100"
            >
              <option value="">Tidak dikaitkan</option>
              {documents.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1.5">
              Isi Ringkasan
            </label>
            <textarea
              rows={6}
              value={editingNote.content}
              onChange={(e) => setEditingNote({ ...editingNote, content: e.target.value })}
              placeholder="Tuliskan intisari pelajaran secara padat dan jelas..."
              className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#161923] p-3.5 text-sm text-slate-900 dark:text-zinc-100 leading-relaxed"
            />
          </div>

          <div className="space-y-2.5">
            <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400">
              Poin Kunci
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={takeawayInput}
                onChange={(e) => setTakeawayInput(e.target.value)}
                placeholder="Tambahkan satu poin kunci..."
                className="flex-1 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#161923] px-3 py-2 text-sm text-slate-900 dark:text-zinc-100"
              />
              <button
                type="button"
                onClick={() => {
                  if (!takeawayInput.trim()) return;
                  setEditingNote({
                    ...editingNote,
                    keyTakeaways: [...editingNote.keyTakeaways, takeawayInput.trim()],
                  });
                  setTakeawayInput('');
                }}
                className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 whitespace-nowrap"
              >
                Tambah Poin
              </button>
            </div>
            {editingNote.keyTakeaways.length > 0 && (
              <ul className="space-y-1.5">
                {editingNote.keyTakeaways.map((item, idx) => (
                  <li
                    key={idx}
                    className="flex items-center justify-between gap-2 text-xs text-slate-700 dark:text-zinc-300 bg-slate-100/70 dark:bg-white/[0.03] px-3 py-2 rounded-lg"
                  >
                    <span>{item}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setEditingNote({
                          ...editingNote,
                          keyTakeaways: editingNote.keyTakeaways.filter((_, i) => i !== idx),
                        })
                      }
                      className="text-slate-400 hover:text-red-500"
                      aria-label="Hapus poin"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200 dark:border-white/[0.06]">
            <button
              type="button"
              onClick={() => setEditingNote(null)}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Simpan Ringkasan</span>
            </button>
          </div>
        </section>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={BookMarked}
          title={query ? 'Tidak ada ringkasan yang cocok' : 'Belum ada ringkasan pelajaran'}
          description={
            query
              ? 'Coba ubah kata kunci pencarian Anda.'
              : 'Buat ringkasan pelajaran pertama Anda untuk merangkum bab penting dari kitab atau perkuliahan.'
          }
          action={
            <button
              type="button"
              onClick={startCreate}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white"
            >
              Buat Ringkasan
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Summary list */}
          <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219] divide-y divide-slate-200 dark:divide-white/[0.06] overflow-hidden">
            {filtered.map((note) => {
              const isSelected = activeNote?.id === note.id;
              return (
                <button
                  key={note.id}
                  type="button"
                  onClick={() => setSelectedId(note.id)}
                  className={`w-full text-left px-5 py-4 transition-colors ${
                    isSelected
                      ? 'bg-indigo-50/80 dark:bg-indigo-500/10'
                      : 'hover:bg-slate-50 dark:hover:bg-white/[0.02]'
                  }`}
                >
                  <p className="text-[11px] text-slate-500 dark:text-zinc-400 mb-1">
                    {note.subject} · {formatRelativeDate(note.updatedAt)}
                    {note.isSample ? ' · Contoh' : ''}
                  </p>
                  <h3
                    className={`text-sm font-semibold truncate ${
                      isSelected
                        ? 'text-indigo-700 dark:text-indigo-300'
                        : 'text-slate-900 dark:text-zinc-100'
                    }`}
                  >
                    {note.title}
                  </h3>
                </button>
              );
            })}
          </div>

          {/* Detail reader */}
          {activeNote && (
            <article className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219] p-6 sm:p-8 space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 dark:border-white/[0.06] pb-5">
                <div>
                  <p className="text-xs text-indigo-600 dark:text-indigo-400 font-medium mb-1">
                    {activeNote.subject}
                    {activeNote.isSample ? ' · Catatan Contoh' : ''}
                  </p>
                  <h2 className="text-xl font-semibold text-slate-900 dark:text-zinc-100">
                    {activeNote.title}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-zinc-500 mt-1">
                    Diperbarui {formatRelativeDate(activeNote.updatedAt)}
                    {activeNote.documentId && (
                      <>
                        {' · '}
                        <span>
                          {documents.find((d) => d.id === activeNote.documentId)?.title ?? 'Dokumen terkait'}
                        </span>
                      </>
                    )}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => startEdit(activeNote)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(activeNote.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-zinc-700 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Hapus</span>
                  </button>
                </div>
              </div>

              <div className="max-w-prose">
                <p className="text-sm sm:text-[15px] text-slate-700 dark:text-zinc-300 leading-relaxed whitespace-pre-line">
                  {activeNote.content}
                </p>
              </div>

              {activeNote.keyTakeaways.length > 0 && (
                <div className="pt-5 border-t border-slate-200 dark:border-white/[0.06] space-y-3">
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-zinc-200">
                    Poin Kunci
                  </h3>
                  <ul className="space-y-2">
                    {activeNote.keyTakeaways.map((pt, idx) => (
                      <li
                        key={idx}
                        className="flex items-baseline gap-3 text-sm text-slate-700 dark:text-zinc-300"
                      >
                        <span className="font-mono text-xs text-indigo-600 dark:text-indigo-400 shrink-0">
                          {String(idx + 1).padStart(2, '0')}.
                        </span>
                        <span>{pt}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </article>
          )}
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Hapus ringkasan pelajaran?"
        description="Ringkasan ini akan dihapus permanen dari penyimpanan lokal browser Anda."
        confirmLabel="Hapus"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            onDelete(deleteTarget);
            onNotify('success', 'Ringkasan pelajaran dihapus.');
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
