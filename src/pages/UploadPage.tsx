import { useRef, useState, type DragEvent } from 'react';
import {
  Upload,
  FileText,
  Image as ImageIcon,
  AlertCircle,
  Trash2,
  Folder,
  RefreshCw,
  BookOpen,
  Edit3,
  Check,
  X,
  ScanText,
} from 'lucide-react';
import { createId } from '../store/useAppState';
import { SectionNotice } from '../components/ui/SectionNotice';
import { DocumentStatusBadge } from '../components/ui/DocumentStatusBadge';
import { ConfirmModal } from '../components/ui/ConfirmModal';
import { uploadDocumentsWithProgress, type ServerDocumentJob } from '../lib/apiClient';
import { formatBytes } from '../utils/format';
import type {
  DocumentCategory,
  DocumentFileType,
  LibraryFolder,
  RouteId,
  StudyDocument,
} from '../types';

const ALLOWED_EXTENSIONS: Record<string, DocumentFileType> = {
  pdf: 'PDF',
  docx: 'DOCX',
  pptx: 'PPTX',
  txt: 'TXT',
  jpg: 'JPG',
  jpeg: 'JPG',
  png: 'PNG',
};

const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB
const MAX_BATCH_FILES = 10;

const CATEGORIES: DocumentCategory[] = [
  'Kitab Klasik',
  'Tafsir & Hadits',
  'Fiqih & Ushul',
  'Bahasa Arab',
  'Sains & Teknologi',
  'Umum',
];

interface UploadPageProps {
  folders: LibraryFolder[];
  documents: StudyDocument[];
  onRegisterUploadedJob: (job: ServerDocumentJob) => Promise<void>;
  onRetryDocument: (docId: string, forceOcr?: boolean) => Promise<void>;
  onUpdateDocument: (id: string, patch: Partial<StudyDocument>) => Promise<void> | void;
  onDeleteDocument: (id: string) => Promise<void> | void;
  onOpenDocument: (docId: string, route: RouteId) => void;
  onNavigate: (route: RouteId) => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

interface PendingFileItem {
  id: string;
  file: File;
  fileType: DocumentFileType;
  title: string;
  category: DocumentCategory;
  folderId: string | null;
  previewDataUrl?: string;
}

export function UploadPage({
  folders,
  documents,
  onRegisterUploadedJob,
  onRetryDocument,
  onUpdateDocument,
  onDeleteDocument,
  onOpenDocument,
  onNavigate,
  onNotify,
}: UploadPageProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadPercent, setUploadPercent] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingFileItem[]>([]);
  const [defaultCategory, setDefaultCategory] = useState<DocumentCategory>('Kitab Klasik');
  const [defaultFolder, setDefaultFolder] = useState<string>(folders[0]?.id ?? '');
  const [forceOcr, setForceOcr] = useState(false);

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const processSelection = async (fileList: FileList | File[]) => {
    setErrorMsg(null);
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const accepted: PendingFileItem[] = [];
    const errors: string[] = [];

    for (const file of files) {
      if (pending.length + accepted.length >= MAX_BATCH_FILES) {
        errors.push(`Maksimal ${MAX_BATCH_FILES} dokumen dalam satu antrean unggah.`);
        break;
      }
      const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
      const mappedType = ALLOWED_EXTENSIONS[ext];
      if (!mappedType) {
        errors.push(
          `"${file.name}" tidak didukung (gunakan PDF, DOCX, PPTX, TXT, JPG, atau PNG).`
        );
        continue;
      }
      if (file.size === 0) {
        errors.push(`"${file.name}" kosong.`);
        continue;
      }
      if (file.size > MAX_FILE_SIZE_BYTES) {
        errors.push(`"${file.name}" melebihi batas ukuran 50 MB.`);
        continue;
      }

      let previewDataUrl: string | undefined;
      if ((mappedType === 'JPG' || mappedType === 'PNG') && file.size <= 3 * 1024 * 1024) {
        try {
          previewDataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(new Error('Gagal membaca pratinjau'));
            reader.readAsDataURL(file);
          });
        } catch {
          previewDataUrl = undefined;
        }
      }

      accepted.push({
        id: createId('pnd'),
        file,
        fileType: mappedType,
        title: file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim() || file.name,
        category: defaultCategory,
        folderId: defaultFolder || null,
        previewDataUrl,
      });
    }

    if (errors.length > 0) setErrorMsg(errors.join(' '));
    if (accepted.length > 0) setPending((prev) => [...prev, ...accepted]);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    void processSelection(e.dataTransfer.files);
  };

  const handleUploadAll = async () => {
    if (pending.length === 0 || uploading) return;
    setErrorMsg(null);
    setUploading(true);
    setUploadPercent(0);

    try {
      const groupedByMeta = new Map<string, PendingFileItem[]>();
      for (const item of pending) {
        const key = `${item.category}::${item.folderId ?? ''}`;
        const list = groupedByMeta.get(key) ?? [];
        list.push(item);
        groupedByMeta.set(key, list);
      }

      let totalCreated = 0;
      const rejectedMsgs: string[] = [];
      const groups = Array.from(groupedByMeta.values());

      for (let g = 0; g < groups.length; g++) {
        const group = groups[g];
        const res = await uploadDocumentsWithProgress(
          group.map((i) => i.file),
          {
            category: group[0].category,
            folderId: group[0].folderId,
            titles: group.map((i) => i.title.trim() || i.file.name),
            forceOcr,
            onProgress: (pct) => {
              const overall = Math.round(((g + pct / 100) / groups.length) * 100);
              setUploadPercent(overall);
            },
          }
        );

        for (const job of res.documents) {
          await onRegisterUploadedJob(job);
          totalCreated++;
        }
        for (const rej of res.rejected) {
          rejectedMsgs.push(`${rej.fileName}: ${rej.reason}`);
        }
      }

      setPending([]);
      setUploadPercent(100);
      if (rejectedMsgs.length > 0) {
        setErrorMsg(rejectedMsgs.join(' | '));
      }
      if (totalCreated > 0) {
        onNotify(
          'success',
          `${totalCreated} dokumen berhasil diunggah dan sedang diproses mesin pembaca.`
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengunggah dokumen.';
      setErrorMsg(msg);
      onNotify('error', msg);
    } finally {
      setUploading(false);
    }
  };

  const handleConfirmRename = async (docId: string) => {
    const clean = renameDraft.trim();
    if (!clean) return;
    await onUpdateDocument(docId, { title: clean });
    setRenamingId(null);
    setRenameDraft('');
    onNotify('success', 'Judul dokumen diperbarui.');
  };

  const handleRetry = async (docId: string, withForceOcr = false) => {
    try {
      await onRetryDocument(docId, withForceOcr);
      onNotify('info', withForceOcr ? 'Memproses ulang dokumen dengan OCR…' : 'Melanjutkan pemrosesan dokumen…');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memulai ulang pemrosesan.');
    }
  };

  const recentUploads = documents.slice(0, 12);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100">
          Upload Materi
        </h1>
        <p className="text-sm text-slate-600 dark:text-zinc-400 mt-1">
          Unggah kitab, PDF panjang, PDF hasil scan, DOCX, PPTX, TXT, atau foto halaman buku untuk diekstrak secara menyeluruh dan siap dibaca.
        </p>
      </div>

      <SectionNotice
        title="Mesin Ekstraksi & OCR Kitab Arab Aktif"
        description="PDF dibaca seluruh halaman secara bertahap dengan deteksi bab/subbab otomatis. PDF hasil scan dan foto kitab Arab, Indonesia, atau Inggris diproses OCR dengan mempertahankan harakat dan menandai bagian yang tidak terbaca."
      />

      {/* Default metadata selectors */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
        <div>
          <label
            htmlFor="upload-cat"
            className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1.5"
          >
            Kategori Default
          </label>
          <select
            id="upload-cat"
            value={defaultCategory}
            onChange={(e) => setDefaultCategory(e.target.value as DocumentCategory)}
            className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#12141C] text-sm text-slate-900 dark:text-zinc-100 px-3 py-2.5"
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="upload-folder"
            className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1.5"
          >
            Folder Tujuan
          </label>
          <select
            id="upload-folder"
            value={defaultFolder}
            onChange={(e) => setDefaultFolder(e.target.value)}
            className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#12141C] text-sm text-slate-900 dark:text-zinc-100 px-3 py-2.5"
          >
            <option value="">Tanpa Folder</option>
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </div>

        <label className="flex items-start gap-2.5 p-2.5 rounded-lg border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219] cursor-pointer">
          <input
            type="checkbox"
            checked={forceOcr}
            onChange={(e) => setForceOcr(e.target.checked)}
            className="mt-0.5 accent-indigo-600"
          />
          <span className="text-xs leading-snug">
            <span className="font-medium text-slate-900 dark:text-zinc-100 flex items-center gap-1">
              <ScanText className="w-3.5 h-3.5 text-indigo-500" />
              Paksa OCR
            </span>
            <span className="text-[11px] text-slate-500 dark:text-zinc-400">
              Untuk PDF kitab Arab hasil scan atau font rusak
            </span>
          </span>
        </label>
      </div>

      {/* Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`relative rounded-2xl border-2 border-dashed p-10 sm:p-12 text-center transition-colors ${
          dragging
            ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-500/10'
            : 'border-slate-300 dark:border-zinc-700/80 bg-white dark:bg-[#101219] hover:border-indigo-400/70 dark:hover:border-indigo-500/50'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".pdf,.docx,.pptx,.txt,.jpg,.jpeg,.png"
          onChange={(e) => {
            if (e.target.files) void processSelection(e.target.files);
            e.target.value = '';
          }}
          className="hidden"
          aria-label="Pilih file materi"
        />

        <div className="w-12 h-12 rounded-xl bg-slate-100 dark:bg-white/[0.06] text-indigo-600 dark:text-indigo-400 flex items-center justify-center mx-auto mb-4">
          <Upload className="w-6 h-6" strokeWidth={1.6} />
        </div>

        <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100 mb-1.5">
          Seret dan lepas satu atau banyak berkas di sini
        </h2>
        <p className="text-xs text-slate-500 dark:text-zinc-400 mb-6">
          Mendukung PDF · DOCX · PPTX · TXT · JPG · PNG (maksimal 50 MB/berkas, hingga 10 berkas sekaligus)
        </p>

        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={uploading}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white transition-colors disabled:opacity-50"
        >
          <Upload className="w-4 h-4" />
          <span>Pilih Berkas dari Perangkat</span>
        </button>
      </div>

      {/* Inline error state */}
      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-3 px-4 py-3 rounded-lg border border-red-300 dark:border-red-500/30 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 text-xs"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Pending Queue */}
      {pending.length > 0 && (
        <section className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-white/[0.06]">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                Antrean Siap Diunggah ({pending.length})
              </h3>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                Sesuaikan judul atau kategori sebelum mengunggah dan memproses dokumen.
              </p>
            </div>
            <button
              type="button"
              disabled={uploading}
              onClick={() => void handleUploadAll()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{uploading ? `Mengunggah ${uploadPercent}%…` : 'Upload & Proses Sekarang'}</span>
            </button>
          </div>

          {uploading && (
            <div className="px-5 py-3 bg-indigo-50/70 dark:bg-indigo-500/10 border-b border-slate-200 dark:border-white/[0.06]">
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="font-medium text-indigo-700 dark:text-indigo-300">
                  Uploading ke server privat…
                </span>
                <span className="font-mono tabular-nums text-indigo-700 dark:text-indigo-300">
                  {uploadPercent}%
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-indigo-200/70 dark:bg-white/10 overflow-hidden">
                <div
                  className="h-full bg-indigo-600 dark:bg-indigo-400 transition-all duration-200"
                  style={{ width: `${uploadPercent}%` }}
                />
              </div>
            </div>
          )}

          <div className="divide-y divide-slate-200 dark:divide-white/[0.06]">
            {pending.map((item) => (
              <div key={item.id} className="p-5 flex flex-col md:flex-row md:items-center gap-4">
                <div className="w-12 h-12 rounded-lg overflow-hidden bg-slate-100 dark:bg-white/[0.05] flex items-center justify-center shrink-0 text-slate-500 dark:text-zinc-400">
                  {item.previewDataUrl ? (
                    <img
                      src={item.previewDataUrl}
                      alt={item.title}
                      className="w-full h-full object-cover"
                    />
                  ) : item.fileType === 'JPG' || item.fileType === 'PNG' ? (
                    <ImageIcon className="w-5 h-5" />
                  ) : (
                    <FileText className="w-5 h-5" />
                  )}
                </div>

                <div className="flex-1 grid grid-cols-1 sm:grid-cols-3 gap-3 min-w-0">
                  <div className="sm:col-span-2">
                    <label className="sr-only">Judul dokumen</label>
                    <input
                      type="text"
                      value={item.title}
                      disabled={uploading}
                      onChange={(e) =>
                        setPending((prev) =>
                          prev.map((p) => (p.id === item.id ? { ...p, title: e.target.value } : p))
                        )
                      }
                      className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#161923] px-3 py-1.5 text-sm text-slate-900 dark:text-zinc-100"
                    />
                    <p className="text-[11px] text-slate-500 dark:text-zinc-500 mt-1 font-mono tabular-nums truncate">
                      {item.file.name} · {item.fileType} · {formatBytes(item.file.size)}
                    </p>
                  </div>
                  <select
                    value={item.category}
                    disabled={uploading}
                    onChange={(e) =>
                      setPending((prev) =>
                        prev.map((p) =>
                          p.id === item.id
                            ? { ...p, category: e.target.value as DocumentCategory }
                            : p
                        )
                      )
                    }
                    className="rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#161923] px-3 py-1.5 text-xs text-slate-900 dark:text-zinc-100 h-9"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => setPending((prev) => prev.filter((p) => p.id !== item.id))}
                  aria-label="Hapus dari antrean"
                  className="p-2 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors self-end md:self-center disabled:opacity-40"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Uploaded documents & live processing status */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
            Status Pemrosesan &amp; Dokumen Terbaru
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('library')}
            className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap shrink-0"
          >
            Kelola Semua di Perpustakaan
          </button>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219] divide-y divide-slate-200 dark:divide-white/[0.06]">
          {recentUploads.length === 0 ? (
            <p className="p-8 text-xs text-center text-slate-500 dark:text-zinc-400">
              Belum ada dokumen yang diunggah. Pilih atau seret berkas ke area unggah di atas.
            </p>
          ) : (
            recentUploads.map((doc) => {
              const folderName = folders.find((f) => f.id === doc.folderId)?.name;
              const isBusy =
                doc.processingStatus &&
                ['waiting', 'uploading', 'processing', 'extracting', 'ocr_processing'].includes(
                  doc.processingStatus
                );
              const pct = doc.progressPercent ?? (doc.processingStatus === 'completed' ? 100 : 0);

              return (
                <div key={doc.id} className="px-5 py-4 space-y-2.5">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      {renamingId === doc.id ? (
                        <div className="flex items-center gap-2 max-w-md">
                          <input
                            type="text"
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            onKeyDown={(e) => e.key === 'Enter' && void handleConfirmRename(doc.id)}
                            className="flex-1 rounded-md border border-indigo-400 bg-white dark:bg-[#161923] px-2.5 py-1 text-sm text-slate-900 dark:text-zinc-100"
                          />
                          <button
                            type="button"
                            onClick={() => void handleConfirmRename(doc.id)}
                            className="p-1.5 rounded-md bg-indigo-600 text-white"
                            aria-label="Simpan nama baru"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setRenamingId(null)}
                            className="p-1.5 rounded-md border border-slate-200 dark:border-zinc-700 text-slate-500"
                            aria-label="Batal ubah nama"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <p className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
                          {doc.title}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 mt-1 text-xs text-slate-500 dark:text-zinc-400">
                        <span className="font-mono tabular-nums">{doc.fileType}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{formatBytes(doc.fileSizeBytes)}</span>
                        {typeof doc.totalPages === 'number' && doc.totalPages > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {doc.processedPages ?? 0}/{doc.totalPages} hal.
                            </span>
                          </>
                        )}
                        {typeof doc.totalChunks === 'number' && doc.totalChunks > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{doc.totalChunks} bagian AI</span>
                          </>
                        )}
                        {doc.hasArabic && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-indigo-600 dark:text-indigo-300 font-medium">
                              Arab RTL
                            </span>
                          </>
                        )}
                        {folderName && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1">
                              <Folder className="w-3 h-3" />
                              {folderName}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <DocumentStatusBadge
                        status={doc.processingStatus}
                        ocrStatus={doc.ocrStatus}
                      />

                      <button
                        type="button"
                        onClick={() => onOpenDocument(doc.id, 'reader')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white whitespace-nowrap"
                      >
                        <BookOpen className="w-3.5 h-3.5" />
                        <span>Baca</span>
                      </button>

                      {doc.processingStatus === 'failed' && (
                        <button
                          type="button"
                          onClick={() => void handleRetry(doc.id, false)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-amber-400/60 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-500/10 whitespace-nowrap"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Retry</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setRenamingId(doc.id);
                          setRenameDraft(doc.title);
                        }}
                        aria-label="Ubah nama dokumen"
                        className="p-1.5 rounded-md text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06]"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => setDeleteId(doc.id)}
                        aria-label="Hapus dokumen"
                        className="p-1.5 rounded-md text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {isBusy && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-zinc-400">
                        <span>
                          {doc.processingStatus === 'ocr_processing'
                            ? 'Menjalankan OCR halaman (Arab/Indonesia/Inggris)…'
                            : 'Mengekstrak teks & struktur bab…'}
                        </span>
                        <span className="font-mono tabular-nums">{pct}%</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-200 dark:bg-white/[0.08] overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-violet-600 to-blue-500 transition-all duration-300"
                          style={{ width: `${Math.max(4, pct)}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {doc.processingStatus === 'failed' && doc.errorMessage && (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-500/30 text-xs text-red-700 dark:text-red-300">
                      <span className="flex items-start gap-2 min-w-0">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span className="break-words">{doc.errorMessage}</span>
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleRetry(doc.id, true)}
                          className="underline hover:opacity-80 whitespace-nowrap"
                        >
                          Coba OCR
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>

      <ConfirmModal
        open={Boolean(deleteId)}
        title="Hapus dokumen ini?"
        description="Berkas asli, seluruh teks halaman, daftar isi, dan potongan referensi AI untuk dokumen ini akan dihapus permanen."
        confirmLabel="Hapus Dokumen"
        destructive
        onCancel={() => setDeleteId(null)}
        onConfirm={() => {
          if (deleteId) {
            void onDeleteDocument(deleteId);
            onNotify('success', 'Dokumen berhasil dihapus.');
          }
          setDeleteId(null);
        }}
      />
    </div>
  );
}
