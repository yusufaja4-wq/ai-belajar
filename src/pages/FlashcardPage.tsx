import { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Edit3,
  Loader2,
  Plus,
  Printer,
  RotateCw,
  Search,
  Shuffle,
  Sparkles,
  Trash2,
  X,
  RefreshCcw,
} from 'lucide-react';
import {
  createSpacedFlashcardApi,
  deleteSpacedFlashcardApi,
  fetchSpacedFlashcards,
  generateFlashcardsApi,
  updateSpacedFlashcardApi,
} from '../lib/apiClient';
import { formatFlashcardsPlainText } from '../lib/learningExports';
import type { FlashcardItem, FlashcardType, SpacedFlashcard, StudyDocument } from '../types';

const TYPE_LABELS: Record<FlashcardType, string> = {
  qa: 'Tanya Jawab',
  definition: 'Definisi',
  academic_term: 'Istilah Akademik',
  arabic_vocab: 'Kosakata Arab',
  mufradat: 'Mufradat',
  nahwu: 'Kaidah Nahwu',
  sharaf: 'Kaidah Sharaf',
  concept: 'Konsep Penting',
  figure_event: 'Tokoh & Peristiwa',
};

const STATUS_BADGE: Record<SpacedFlashcard['sm2']['status'], string> = {
  new: 'text-blue-300 bg-blue-500/15',
  learning: 'text-amber-300 bg-amber-500/15',
  review: 'text-indigo-300 bg-indigo-500/15',
  mastered: 'text-emerald-300 bg-emerald-500/15',
};

interface FlashcardPageProps {
  cards: FlashcardItem[];
  documents?: StudyDocument[];
  onAddCard: (card: FlashcardItem) => void;
  onRateCard: (id: string, mastery: FlashcardItem['mastery']) => void;
  onDeleteCard: (id: string) => void;
  onOpenReview?: () => void;
  onNotify: (type: 'success' | 'info' | 'error', text: string) => void;
}

export function FlashcardPage({
  documents = [],
  onOpenReview,
  onNotify,
}: FlashcardPageProps) {
  const readyDocs = useMemo(
    () => documents.filter((d) => d.processingStatus === 'completed' || (d.totalPages ?? 0) > 0),
    [documents]
  );

  const [cards, setCards] = useState<SpacedFlashcard[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeFolder, setActiveFolder] = useState('Semua');
  const [searchQuery, setSearchQuery] = useState('');
  const [shuffledOrder, setShuffledOrder] = useState<string[] | null>(null);
  const [studyIdx, setStudyIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);

  // Panels
  const [showGen, setShowGen] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingCard, setEditingCard] = useState<SpacedFlashcard | null>(null);

  // AI Generator state
  const [generating, setGenerating] = useState(false);
  const [genDocId, setGenDocId] = useState('');
  const [genChapter, setGenChapter] = useState('');
  const [genFolder, setGenFolder] = useState('Umum');
  const [genDeck, setGenDeck] = useState('');
  const [genCount, setGenCount] = useState(8);
  const [genFocus, setGenFocus] = useState<
    'general' | 'arabic_vocab' | 'mufradat' | 'nahwu' | 'sharaf' | 'definition' | 'figure_event'
  >('general');
  const [genText, setGenText] = useState('');

  // Manual form state
  const [fDeck, setFDeck] = useState('Umum');
  const [fFolder, setFFolder] = useState('Umum');
  const [fType, setFType] = useState<FlashcardType>('qa');
  const [fFront, setFFront] = useState('');
  const [fBack, setFBack] = useState('');
  const [fExplanation, setFExplanation] = useState('');
  const [fArabic, setFArabic] = useState('');

  const loadCards = async () => {
    setLoading(true);
    try {
      const res = await fetchSpacedFlashcards();
      setCards(res.items);
    } catch {
      onNotify('error', 'Gagal memuat koleksi flashcard.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadCards();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!genDocId && readyDocs[0]?.id) setGenDocId(readyDocs[0].id);
  }, [readyDocs, genDocId]);

  const folders = useMemo(
    () => ['Semua', ...Array.from(new Set(cards.map((c) => c.folder || 'Umum')))],
    [cards]
  );

  const visibleCards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const base = cards.filter((c) => {
      if (activeFolder !== 'Semua' && (c.folder || 'Umum') !== activeFolder) return false;
      if (!q) return true;
      return (
        c.front.toLowerCase().includes(q) ||
        c.back.toLowerCase().includes(q) ||
        c.deck.toLowerCase().includes(q) ||
        (c.arabicText || '').includes(q)
      );
    });
    if (!shuffledOrder) return base;
    const rank = new Map(shuffledOrder.map((id, i) => [id, i]));
    return [...base].sort((a, b) => (rank.get(a.id) ?? 9999) - (rank.get(b.id) ?? 9999));
  }, [cards, activeFolder, searchQuery, shuffledOrder]);

  const safeIdx = visibleCards.length > 0 ? Math.min(studyIdx, visibleCards.length - 1) : 0;
  const current = visibleCards[safeIdx] ?? null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space') {
        e.preventDefault();
        setFlipped((f) => !f);
      } else if (e.code === 'ArrowRight' && visibleCards.length > 1) {
        setFlipped(false);
        setStudyIdx((i) => (i + 1) % visibleCards.length);
      } else if (e.code === 'ArrowLeft' && visibleCards.length > 1) {
        setFlipped(false);
        setStudyIdx((i) => (i - 1 + visibleCards.length) % visibleCards.length);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [visibleCards.length]);

  const handleGenerate = async () => {
    if (!genDocId && !genText.trim()) {
      onNotify('info', 'Pilih dokumen atau masukkan teks materi terlebih dahulu.');
      return;
    }
    setGenerating(true);
    try {
      const res = await generateFlashcardsApi({
        docId: genDocId || null,
        chapterFilter: genChapter.trim() || null,
        customText: genText.trim() || null,
        count: genCount,
        deckName: genDeck.trim() || undefined,
        folder: genFolder.trim() || 'Umum',
        focusMode: genFocus,
      });
      setCards((prev) => [...res.items, ...prev]);
      setShowGen(false);
      setStudyIdx(0);
      setFlipped(false);
      onNotify('success', `${res.addedCount} flashcard AI ditambahkan ke deck "${res.deckName}".`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal membuat flashcard AI.');
    } finally {
      setGenerating(false);
    }
  };

  const openEdit = (card: SpacedFlashcard) => {
    setEditingCard(card);
    setFDeck(card.deck);
    setFFolder(card.folder || 'Umum');
    setFType(card.cardType);
    setFFront(card.front);
    setFBack(card.back);
    setFExplanation(card.explanation || '');
    setFArabic(card.arabicText || '');
    setShowForm(true);
  };

  const handleSaveManual = async () => {
    if (!fFront.trim() || !fBack.trim()) {
      onNotify('info', 'Sisi depan dan sisi belakang wajib diisi.');
      return;
    }
    try {
      if (editingCard) {
        const res = await updateSpacedFlashcardApi(editingCard.id, {
          deck: fDeck.trim() || 'Umum',
          folder: fFolder.trim() || 'Umum',
          cardType: fType,
          front: fFront.trim(),
          back: fBack.trim(),
          explanation: fExplanation.trim() || undefined,
          arabicText: fArabic.trim() || undefined,
        });
        setCards((prev) => prev.map((c) => (c.id === editingCard.id ? res.item : c)));
        onNotify('success', 'Flashcard diperbarui.');
      } else {
        const res = await createSpacedFlashcardApi({
          deck: fDeck.trim() || 'Umum',
          folder: fFolder.trim() || 'Umum',
          cardType: fType,
          front: fFront.trim(),
          back: fBack.trim(),
          explanation: fExplanation.trim() || undefined,
          arabicText: fArabic.trim() || undefined,
        });
        setCards((prev) => [res.item, ...prev]);
        onNotify('success', 'Flashcard manual ditambahkan.');
      }
      setShowForm(false);
      setEditingCard(null);
      setFFront('');
      setFBack('');
      setFExplanation('');
      setFArabic('');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menyimpan flashcard.');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteSpacedFlashcardApi(id);
      setCards((prev) => prev.filter((c) => c.id !== id));
      setFlipped(false);
      onNotify('success', 'Flashcard dihapus.');
    } catch {
      onNotify('error', 'Gagal menghapus flashcard.');
    }
  };

  const handleShuffle = () => {
    const ids = cards.map((c) => c.id);
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    setShuffledOrder(ids);
    setStudyIdx(0);
    setFlipped(false);
    onNotify('info', 'Urutan kartu diacak.');
  };

  const dueCount = cards.filter((c) => c.isDueToday).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 no-print">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100">
            Flashcards
          </h1>
          <p className="text-sm text-slate-600 dark:text-zinc-400 mt-1">
            Buat kartu hafalan otomatis dari buku atau bahasa Arab (mufradat, nahwu, sharaf), acak, edit, dan ekspor.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onOpenReview && (
            <button
              type="button"
              onClick={onOpenReview}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white"
            >
              <RefreshCcw className="w-3.5 h-3.5" />
              <span>Review SM-2 ({dueCount})</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowGen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Generate AI</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingCard(null);
              setFFront('');
              setFBack('');
              setFExplanation('');
              setFArabic('');
              setShowForm(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#12141C] text-slate-700 dark:text-zinc-200"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Manual</span>
          </button>
          <button
            type="button"
            onClick={handleShuffle}
            className="p-2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#12141C] text-slate-700 dark:text-zinc-200"
            title="Acak Kartu"
            aria-label="Acak kartu"
          >
            <Shuffle className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard.writeText(formatFlashcardsPlainText(visibleCards));
              onNotify('success', 'Koleksi flashcard disalin ke clipboard.');
            }}
            className="p-2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#12141C] text-slate-700 dark:text-zinc-200"
            title="Salin Semua"
            aria-label="Salin flashcard"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="p-2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#12141C] text-slate-700 dark:text-zinc-200"
            title="Cetak / Export PDF"
            aria-label="Export PDF flashcard"
          >
            <Printer className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* AI Flashcard Generator */}
      {showGen && (
        <section className="no-print rounded-xl border border-indigo-400/40 bg-white dark:bg-[#10121C] p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
            AI Flashcard Generator (Materi Umum &amp; Bahasa Arab)
          </h2>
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
              <label className="block text-[11px] text-zinc-400 mb-1">Fokus Kartu</label>
              <select
                value={genFocus}
                onChange={(e) => setGenFocus(e.target.value as typeof genFocus)}
                className="w-full rounded-lg border border-zinc-700 bg-[#161923] px-3 py-2 text-xs text-zinc-100"
              >
                <option value="general">Campuran (Konsep, Istilah, Tokoh)</option>
                <option value="arabic_vocab">Kosakata Arab</option>
                <option value="mufradat">Mufradat Kitab</option>
                <option value="nahwu">Kaidah Nahwu</option>
                <option value="sharaf">Kaidah Sharaf &amp; Tasrif</option>
                <option value="definition">Definisi Akademik / Arab</option>
                <option value="figure_event">Tokoh &amp; Peristiwa</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">Jumlah Kartu (3–20)</label>
              <input
                type="number"
                min={3}
                max={20}
                value={genCount}
                onChange={(e) => setGenCount(Math.max(3, Math.min(20, Number(e.target.value) || 8)))}
                className="w-full rounded-lg border border-zinc-700 bg-[#161923] px-3 py-2 text-xs text-zinc-100"
              />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">Nama Deck</label>
              <input
                type="text"
                value={genDeck}
                onChange={(e) => setGenDeck(e.target.value)}
                placeholder="Otomatis dari dokumen jika kosong"
                className="w-full rounded-lg border border-zinc-700 bg-[#161923] px-3 py-2 text-xs text-zinc-100"
              />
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
            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">Filter Bab (Opsional)</label>
              <input
                type="text"
                value={genChapter}
                onChange={(e) => setGenChapter(e.target.value)}
                placeholder="Contoh: Bab Kalam"
                className="w-full rounded-lg border border-zinc-700 bg-[#161923] px-3 py-2 text-xs text-zinc-100"
              />
            </div>
          </div>
          {!genDocId && (
            <textarea
              rows={3}
              value={genText}
              onChange={(e) => setGenText(e.target.value)}
              placeholder="Tempel teks materi atau Arab berharakat di sini..."
              className="w-full rounded-lg border border-zinc-700 bg-[#161923] p-3 text-xs text-zinc-100"
            />
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowGen(false)}
              className="px-3 py-1.5 text-xs rounded-lg border border-zinc-700 text-zinc-300"
            >
              Tutup
            </button>
            <button
              type="button"
              disabled={generating}
              onClick={() => void handleGenerate()}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-50"
            >
              {generating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              <span>{generating ? 'Membuat Kartu…' : 'Buat Flashcard AI'}</span>
            </button>
          </div>
        </section>
      )}

      {/* Manual Create / Edit Form */}
      {showForm && (
        <section className="no-print rounded-xl border border-zinc-700 bg-white dark:bg-[#101219] p-5 space-y-3 max-w-2xl">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-zinc-100">
              {editingCard ? 'Edit Flashcard' : 'Tambah Flashcard Manual'}
            </h2>
            <button type="button" onClick={() => setShowForm(false)} className="text-zinc-400 hover:text-white">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="text"
              value={fDeck}
              onChange={(e) => setFDeck(e.target.value)}
              placeholder="Nama Deck"
              className="rounded-lg border border-zinc-700 bg-[#161923] px-3 py-2 text-xs text-zinc-100"
            />
            <input
              type="text"
              value={fFolder}
              onChange={(e) => setFFolder(e.target.value)}
              placeholder="Folder / Mapel"
              className="rounded-lg border border-zinc-700 bg-[#161923] px-3 py-2 text-xs text-zinc-100"
            />
            <select
              value={fType}
              onChange={(e) => setFType(e.target.value as FlashcardType)}
              className="rounded-lg border border-zinc-700 bg-[#161923] px-3 py-2 text-xs text-zinc-100"
            >
              {(Object.keys(TYPE_LABELS) as FlashcardType[]).map((t) => (
                <option key={t} value={t}>
                  {TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </div>
          <textarea
            rows={2}
            value={fFront}
            onChange={(e) => setFFront(e.target.value)}
            placeholder="Sisi depan (pertanyaan / istilah)..."
            className="w-full rounded-lg border border-zinc-700 bg-[#161923] p-2.5 text-xs text-zinc-100"
          />
          <input
            type="text"
            dir="rtl"
            value={fArabic}
            onChange={(e) => setFArabic(e.target.value)}
            placeholder="Teks Arab / harakat (opsional)..."
            className="w-full font-arabic text-base rounded-lg border border-zinc-700 bg-[#161923] px-3 py-2 text-zinc-100"
          />
          <textarea
            rows={2}
            value={fBack}
            onChange={(e) => setFBack(e.target.value)}
            placeholder="Sisi belakang (jawaban)..."
            className="w-full rounded-lg border border-zinc-700 bg-[#161923] p-2.5 text-xs text-zinc-100"
          />
          <textarea
            rows={2}
            value={fExplanation}
            onChange={(e) => setFExplanation(e.target.value)}
            placeholder="Penjelasan tambahan (opsional)..."
            className="w-full rounded-lg border border-zinc-700 bg-[#161923] p-2.5 text-xs text-zinc-100"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-3 py-1.5 text-xs rounded-lg border border-zinc-700 text-zinc-300"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={() => void handleSaveManual()}
              className="px-4 py-1.5 text-xs font-medium rounded-lg bg-indigo-600 text-white"
            >
              Simpan
            </button>
          </div>
        </section>
      )}

      {/* Filters & Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print">
        <div className="flex items-center gap-1 overflow-x-auto pb-1">
          {folders.map((folder) => (
            <button
              key={folder}
              type="button"
              onClick={() => {
                setActiveFolder(folder);
                setStudyIdx(0);
                setFlipped(false);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap ${
                activeFolder === folder
                  ? 'bg-indigo-600 text-white'
                  : 'bg-white dark:bg-[#12141C] border border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-400'
              }`}
            >
              {folder}
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-zinc-500" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari kartu, deck, Arab..."
            className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#12141C] text-xs text-slate-900 dark:text-zinc-100"
          />
        </div>
      </div>

      {/* Flip Card Study Stage */}
      {loading ? (
        <div className="py-12 text-center text-xs text-zinc-500">Memuat flashcard…</div>
      ) : !current ? (
        <div className="rounded-2xl border border-dashed border-zinc-700 p-12 text-center space-y-3">
          <p className="text-sm font-medium text-zinc-200">Belum ada flashcard tersimpan di koleksi SM-2</p>
          <p className="text-xs text-zinc-400">
            Klik &ldquo;Generate AI&rdquo; untuk membuat kartu otomatis dari dokumen Anda atau &ldquo;Manual&rdquo; untuk menulis sendiri.
          </p>
        </div>
      ) : (
        <div className="max-w-2xl mx-auto space-y-5 no-print">
          <div className="perspective-1200">
            <button
              type="button"
              onClick={() => setFlipped((f) => !f)}
              className="w-full text-left focus:outline-none"
            >
              <div
                className={`relative w-full min-h-[280px] transition-transform duration-500 transform-style-3d ${
                  flipped ? 'rotate-y-180' : ''
                }`}
              >
                <div className="absolute inset-0 backface-hidden rounded-2xl border border-white/[0.1] bg-white dark:bg-[#11131C] p-7 flex flex-col justify-between">
                  <div className="flex items-center justify-between text-[11px] text-zinc-400">
                    <span>
                      {current.deck} · {TYPE_LABELS[current.cardType] || current.cardType}
                    </span>
                    <span className="font-mono">
                      {safeIdx + 1}/{visibleCards.length}
                    </span>
                  </div>
                  <div className="text-center space-y-3 my-4">
                    <p className="text-lg font-semibold text-slate-900 dark:text-zinc-100">{current.front}</p>
                    {current.arabicText && (
                      <p dir="rtl" className="font-arabic text-2xl text-indigo-400">
                        {current.arabicText}
                      </p>
                    )}
                    {current.pageRef ? (
                      <p className="text-[11px] font-mono text-zinc-500">Sumber hal. {current.pageRef}</p>
                    ) : null}
                  </div>
                  <div className="flex items-center justify-center gap-1.5 text-[11px] text-zinc-500">
                    <RotateCw className="w-3.5 h-3.5" /> Klik atau Spasi untuk balik
                  </div>
                </div>

                <div className="absolute inset-0 backface-hidden rotate-y-180 rounded-2xl border border-indigo-500/40 bg-indigo-50/70 dark:bg-[#15182C] p-7 flex flex-col justify-between">
                  <div className="flex items-center justify-between text-[11px] text-indigo-300">
                    <span>Jawaban &amp; Penjelasan</span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] ${STATUS_BADGE[current.sm2.status]}`}>
                      {current.sm2.status}
                    </span>
                  </div>
                  <div className="text-center space-y-2.5 my-4">
                    <p className="text-base font-medium text-slate-900 dark:text-zinc-100">{current.back}</p>
                    {current.explanation && (
                      <p className="text-xs text-slate-600 dark:text-zinc-400 leading-relaxed">
                        {current.explanation}
                      </p>
                    )}
                  </div>
                  <div className="text-center text-[11px] text-indigo-300/80">
                    Interval berikutnya: {current.sm2.intervalDays} hari · EF {current.sm2.easeFactor}
                  </div>
                </div>
              </div>
            </button>
          </div>

          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => {
                setFlipped(false);
                setStudyIdx((i) => (i - 1 + visibleCards.length) % visibleCards.length);
              }}
              className="p-2 rounded-lg border border-zinc-700 bg-[#12141C] text-zinc-200"
              aria-label="Sebelumnya"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => openEdit(current)}
              className="inline-flex items-center gap-1 px-3 py-2 text-xs rounded-lg border border-zinc-700 bg-[#12141C] text-zinc-200"
            >
              <Edit3 className="w-3.5 h-3.5" /> Edit
            </button>
            <button
              type="button"
              onClick={() => void handleDelete(current.id)}
              className="inline-flex items-center gap-1 px-3 py-2 text-xs rounded-lg border border-zinc-700 bg-[#12141C] text-red-400"
            >
              <Trash2 className="w-3.5 h-3.5" /> Hapus
            </button>
            <button
              type="button"
              onClick={() => {
                setFlipped(false);
                setStudyIdx((i) => (i + 1) % visibleCards.length);
              }}
              className="p-2 rounded-lg border border-zinc-700 bg-[#12141C] text-zinc-200"
              aria-label="Berikutnya"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Collection Grid (also used for PDF print) */}
      {visibleCards.length > 0 && (
        <section className="space-y-3 pt-4 border-t border-white/[0.06]">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
            Daftar Kartu ({visibleCards.length})
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {visibleCards.map((c, idx) => (
              <div
                key={c.id}
                onClick={() => {
                  setStudyIdx(idx);
                  setFlipped(false);
                }}
                className="cursor-pointer rounded-xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-[#101219] p-4 space-y-2 hover:border-indigo-500/50 transition-colors"
              >
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-zinc-400 truncate">{c.deck} · {TYPE_LABELS[c.cardType]}</span>
                  <span className={`px-1.5 py-0.5 rounded-full ${STATUS_BADGE[c.sm2.status]}`}>
                    {c.sm2.status}
                  </span>
                </div>
                <p className="text-xs font-medium text-slate-900 dark:text-zinc-100 line-clamp-2">{c.front}</p>
                {c.arabicText && (
                  <p dir="rtl" className="font-arabic text-base text-indigo-400 truncate">
                    {c.arabicText}
                  </p>
                )}
                <p className="text-[11px] text-zinc-400 line-clamp-2">{c.back}</p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
