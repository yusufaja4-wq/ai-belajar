import { useState } from 'react';
import {
  Search,
  FolderPlus,
  Folder,
  LayoutGrid,
  List,
  Trash2,
  FileText,
  Upload,
  ExternalLink,
  BookOpen,
  Edit3,
  Check,
  X,
} from 'lucide-react';
import { ASSET_PATHS } from '../data/initialData';
import { SafeImage } from '../components/ui/SafeImage';
import { EmptyState } from '../components/ui/EmptyState';
import { ConfirmModal } from '../components/ui/ConfirmModal';
import { DocumentStatusBadge } from '../components/ui/DocumentStatusBadge';
import { formatBytes, formatRelativeDate } from '../utils/format';
import type {
  DocumentCategory,
  LibraryFolder,
  RouteId,
  StudyDocument,
} from '../types';

const CATEGORIES: ('Semua' | DocumentCategory)[] = [
  'Semua',
  'Kitab Klasik',
  'Tafsir & Hadits',
  'Fiqih & Ushul',
  'Bahasa Arab',
  'Sains & Teknologi',
  'Umum',
];

interface LibraryPageProps {
  documents: StudyDocument[];
  folders: LibraryFolder[];
  onAddFolder: (name: string) => void;
  onDeleteFolder: (id: string) => void;
  onUpdateDocument: (id: string, patch: Partial<StudyDocument>) => void;
  onDeleteDocument: (id: string) => void;
  onOpenDocument: (docId: string, route: RouteId) => void;
  onNavigate: (route: RouteId) => void;
  onNotify: (type: 'success' | 'info', text: string) => void;
}

export function LibraryPage({
  documents,
  folders,
  onAddFolder,
  onDeleteFolder,
  onUpdateDocument,
  onDeleteDocument,
  onOpenDocument,
  onNavigate,
  onNotify,
}: LibraryPageProps) {
  const [query, setQuery] = useState('');
  const [activeFolderId, setActiveFolderId] = useState<string>('all');
  const [activeCategory, setActiveCategory] = useState<'Semua' | DocumentCategory>('Semua');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('list');
  const [newFolderName, setNewFolderName] = useState('');
  const [showFolderInput, setShowFolderInput] = useState(false);
  const [deleteDocId, setDeleteDocId] = useState<string | null>(null);
  const [deleteFolderId, setDeleteFolderId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const filtered = documents.filter((doc) => {
    if (activeFolderId !== 'all') {
      if (activeFolderId === 'none' && doc.folderId !== null) return false;
      if (activeFolderId !== 'none' && doc.folderId !== activeFolderId) return false;
    }
    if (activeCategory !== 'Semua' && doc.category !== activeCategory) return false;
    const q = query.trim().toLowerCase();
    if (q) {
      return (
        doc.title.toLowerCase().includes(q) ||
        doc.fileName.toLowerCase().includes(q) ||
        doc.category.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const handleCreateFolder = () => {
    if (!newFolderName.trim()) return;
    onAddFolder(newFolderName.trim());
    setNewFolderName('');
    setShowFolderInput(false);
    onNotify('success', 'Folder baru berhasil dibuat.');
  };

  return (
    <div className="space-y-6">
      {/* Header banner */}
      <section className="relative overflow-hidden rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-[#0B0D14]">
        <div className="absolute inset-0">
          <SafeImage
            src={ASSET_PATHS.libraryCover}
            alt="Rak koleksi kitab dan buku akademik"
            fallbackTitle="Perpustakaan Pribadi"
            className="w-full h-full object-cover object-center opacity-40"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#090A0F]/95 via-[#090A0F]/85 to-[#090A0F]/50" />
        </div>
        <div className="relative z-10 px-6 py-7 sm:px-8 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
              Perpustakaan
            </h1>
            <p className="text-sm text-zinc-300 mt-1">
              Kelola kitab, dokumen kuliah, folder koleksi, kategori, dan pencarian materi secara terpusat.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowFolderInput((s) => !s)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-white whitespace-nowrap"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span>Folder Baru</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('upload')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Upload Materi</span>
            </button>
          </div>
        </div>
      </section>

      {showFolderInput && (
        <div className="flex flex-wrap items-center gap-2 p-4 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219]">
          <input
            type="text"
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleCreateFolder()}
            placeholder="Nama folder baru (misal: Tafsir Jalalain)..."
            className="flex-1 min-w-[200px] rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#161923] px-3 py-2 text-sm text-slate-900 dark:text-zinc-100"
          />
          <button
            type="button"
            onClick={handleCreateFolder}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white"
          >
            Simpan Folder
          </button>
          <button
            type="button"
            onClick={() => setShowFolderInput(false)}
            className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-300"
          >
            Batal
          </button>
        </div>
      )}

      {/* Search & Controls */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 dark:text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari judul buku, nama file, atau kategori..."
            className="w-full pl-10 pr-4 py-2 text-sm rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#12141C] text-slate-900 dark:text-zinc-100"
          />
        </div>

        <div className="flex items-center gap-2">
          <select
            value={activeCategory}
            onChange={(e) => setActiveCategory(e.target.value as 'Semua' | DocumentCategory)}
            aria-label="Filter kategori"
            className="rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#12141C] px-3 py-2 text-xs text-slate-900 dark:text-zinc-100"
          >
            {CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat === 'Semua' ? 'Semua Kategori' : cat}
              </option>
            ))}
          </select>

          <div className="inline-flex p-1 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#12141C]">
            <button
              type="button"
              onClick={() => setViewMode('list')}
              aria-label="Tampilan daftar"
              className={`p-1.5 rounded-md ${
                viewMode === 'list'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-500 dark:text-zinc-400'
              }`}
            >
              <List className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-label="Tampilan grid"
              className={`p-1.5 rounded-md ${
                viewMode === 'grid'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-500 dark:text-zinc-400'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Main layout: Folders sidebar + Books */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <aside className="lg:col-span-3 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219] p-3 space-y-1">
          <p className="px-2.5 py-1.5 text-[11px] font-medium text-slate-500 dark:text-zinc-500">
            Folder Koleksi
          </p>
          <button
            type="button"
            onClick={() => setActiveFolderId('all')}
            className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition-colors ${
              activeFolderId === 'all'
                ? 'bg-indigo-50 text-indigo-700 font-semibold dark:bg-indigo-500/15 dark:text-indigo-200'
                : 'text-slate-600 hover:bg-slate-100 dark:text-zinc-400 dark:hover:bg-white/[0.04]'
            }`}
          >
            <span>Semua Dokumen</span>
            <span className="font-mono tabular-nums">{documents.length}</span>
          </button>

          {folders.map((folder) => {
            const count = documents.filter((d) => d.folderId === folder.id).length;
            return (
              <div
                key={folder.id}
                className={`flex items-center justify-between rounded-lg transition-colors ${
                  activeFolderId === folder.id
                    ? 'bg-indigo-50 dark:bg-indigo-500/15'
                    : 'hover:bg-slate-100 dark:hover:bg-white/[0.04]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setActiveFolderId(folder.id)}
                  className={`flex-1 flex items-center gap-2 px-2.5 py-2 text-xs text-left min-w-0 ${
                    activeFolderId === folder.id
                      ? 'text-indigo-700 font-semibold dark:text-indigo-200'
                      : 'text-slate-600 dark:text-zinc-400'
                  }`}
                >
                  <Folder className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{folder.name}</span>
                </button>
                <div className="flex items-center gap-1 pr-2 shrink-0">
                  <span className="text-[11px] font-mono tabular-nums text-slate-400">
                    {count}
                  </span>
                  <button
                    type="button"
                    onClick={() => setDeleteFolderId(folder.id)}
                    aria-label={`Hapus folder ${folder.name}`}
                    className="p-1 text-slate-400 hover:text-red-500"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })}

          <button
            type="button"
            onClick={() => setActiveFolderId('none')}
            className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition-colors ${
              activeFolderId === 'none'
                ? 'bg-indigo-50 text-indigo-700 font-semibold dark:bg-indigo-500/15 dark:text-indigo-200'
                : 'text-slate-600 hover:bg-slate-100 dark:text-zinc-400 dark:hover:bg-white/[0.04]'
            }`}
          >
            <span>Tanpa Folder</span>
            <span className="font-mono tabular-nums">
              {documents.filter((d) => !d.folderId).length}
            </span>
          </button>
        </aside>

        {/* Document items */}
        <section className="lg:col-span-9">
          {filtered.length === 0 ? (
            <EmptyState
              icon={FileText}
              title="Tidak ada materi ditemukan"
              description="Coba ubah filter folder/kategori atau unggah dokumen baru ke perpustakaan."
              action={
                <button
                  type="button"
                  onClick={() => onNavigate('upload')}
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 text-white"
                >
                  Upload Materi
                </button>
              }
            />
          ) : viewMode === 'list' ? (
            <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219] overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[600px]">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-white/[0.06] text-[11px] font-medium text-slate-500 dark:text-zinc-500">
                    <th className="py-3 px-4">Judul Dokumen</th>
                    <th className="py-3 px-3">Kategori</th>
                    <th className="py-3 px-3">Folder</th>
                    <th className="py-3 px-3 text-right">Ukuran</th>
                    <th className="py-3 px-3 text-right">Progress</th>
                    <th className="py-3 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-white/[0.06] text-xs">
                  {filtered.map((doc) => (
                    <tr
                      key={doc.id}
                      className="hover:bg-slate-50 dark:hover:bg-white/[0.02] transition-colors"
                    >
                      <td className="py-3.5 px-4 max-w-[260px]">
                        {renamingId === doc.id ? (
                          <div className="flex items-center gap-1">
                            <input
                              type="text"
                              value={renameDraft}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && renameDraft.trim()) {
                                  onUpdateDocument(doc.id, { title: renameDraft.trim() });
                                  setRenamingId(null);
                                  onNotify('success', 'Judul dokumen diperbarui.');
                                }
                              }}
                              className="w-full rounded border border-indigo-400 bg-white dark:bg-[#161923] px-2 py-1 text-xs text-slate-900 dark:text-zinc-100"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                if (renameDraft.trim()) {
                                  onUpdateDocument(doc.id, { title: renameDraft.trim() });
                                  onNotify('success', 'Judul dokumen diperbarui.');
                                }
                                setRenamingId(null);
                              }}
                              aria-label="Simpan nama"
                              className="p-1 text-indigo-500"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setRenamingId(null)}
                              aria-label="Batal"
                              className="p-1 text-slate-400"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onOpenDocument(doc.id, 'reader')}
                            className="font-semibold text-slate-900 dark:text-zinc-100 hover:text-indigo-600 dark:hover:text-indigo-400 text-left truncate block w-full"
                          >
                            {doc.title}
                          </button>
                        )}
                        <div className="flex flex-wrap items-center gap-2 mt-1">
                          <span className="text-[11px] font-mono text-slate-500 dark:text-zinc-500">
                            {doc.fileType}
                            {doc.totalPages ? ` · ${doc.totalPages} hal.` : ''}
                            {' · '}
                            {formatRelativeDate(doc.uploadedAt)}
                          </span>
                          <DocumentStatusBadge
                            status={doc.processingStatus}
                            ocrStatus={doc.ocrStatus}
                          />
                        </div>
                      </td>
                      <td className="py-3.5 px-3 text-slate-600 dark:text-zinc-300 whitespace-nowrap">
                        {doc.category}
                      </td>
                      <td className="py-3.5 px-3">
                        <select
                          aria-label={`Pindahkan folder untuk ${doc.title}`}
                          value={doc.folderId ?? ''}
                          onChange={(e) =>
                            onUpdateDocument(doc.id, {
                              folderId: e.target.value || null,
                            })
                          }
                          className="rounded-md border border-slate-200 dark:border-zinc-700 bg-transparent text-xs text-slate-700 dark:text-zinc-300 px-2 py-1"
                        >
                          <option value="">Tanpa Folder</option>
                          {folders.map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-zinc-400 whitespace-nowrap">
                        {formatBytes(doc.fileSizeBytes)}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-zinc-300 whitespace-nowrap">
                        {doc.progress}%
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onOpenDocument(doc.id, 'reader')}
                            aria-label="Baca di Document Reader"
                            title="Baca di Document Reader"
                            className="p-1.5 rounded-md text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-500/10"
                          >
                            <BookOpen className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenDocument(doc.id, 'analysis')}
                            aria-label="Buka di Analisis Materi"
                            title="Analisis Materi"
                            className="p-1.5 rounded-md text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-slate-100 dark:hover:bg-white/[0.06]"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingId(doc.id);
                              setRenameDraft(doc.title);
                            }}
                            aria-label="Ubah nama dokumen"
                            title="Ubah nama"
                            className="p-1.5 rounded-md text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06]"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteDocId(doc.id)}
                            aria-label="Hapus dokumen"
                            title="Hapus"
                            className="p-1.5 rounded-md text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
              {filtered.map((doc) => (
                <article
                  key={doc.id}
                  className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219] p-5 flex flex-col justify-between gap-4 hover:border-indigo-400/50 transition-colors"
                >
                  <div>
                    <p className="text-[11px] text-slate-500 dark:text-zinc-400 mb-1">
                      {doc.category} · <span className="font-mono">{doc.fileType}</span>
                      {doc.isSample ? ' · Contoh' : ''}
                    </p>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100 line-clamp-2">
                      {doc.title}
                    </h3>
                    <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-zinc-500 mt-1.5">
                      {formatBytes(doc.fileSizeBytes)} · Progress {doc.progress}%
                    </p>
                  </div>
                  <div className="flex items-center justify-between pt-3 border-t border-slate-200 dark:border-white/[0.06]">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => onOpenDocument(doc.id, 'reader')}
                        className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                      >
                        Baca Dokumen
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenDocument(doc.id, 'analysis')}
                        className="text-xs text-slate-500 dark:text-zinc-400 hover:underline"
                      >
                        Analisis
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setDeleteDocId(doc.id)}
                      aria-label="Hapus dokumen"
                      className="p-1.5 text-slate-400 hover:text-red-500"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>

      <ConfirmModal
        open={Boolean(deleteDocId)}
        title="Hapus dokumen dari Perpustakaan?"
        description="Dokumen akan dihapus dari penyimpanan lokal browser Anda."
        confirmLabel="Hapus Dokumen"
        destructive
        onCancel={() => setDeleteDocId(null)}
        onConfirm={() => {
          if (deleteDocId) {
            onDeleteDocument(deleteDocId);
            onNotify('success', 'Dokumen berhasil dihapus.');
          }
          setDeleteDocId(null);
        }}
      />

      <ConfirmModal
        open={Boolean(deleteFolderId)}
        title="Hapus folder ini?"
        description="Dokumen di dalam folder tidak akan terhapus dan akan dipindahkan ke kategori Tanpa Folder."
        confirmLabel="Hapus Folder"
        destructive
        onCancel={() => setDeleteFolderId(null)}
        onConfirm={() => {
          if (deleteFolderId) {
            onDeleteFolder(deleteFolderId);
            if (activeFolderId === deleteFolderId) setActiveFolderId('all');
            onNotify('info', 'Folder dihapus.');
          }
          setDeleteFolderId(null);
        }}
      />
    </div>
  );
}
