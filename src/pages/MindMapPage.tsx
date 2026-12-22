import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Download,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Plus,
  Printer,
  Save,
  Search,
  Sparkles,
  Trash2,
  ZoomIn,
  ZoomOut,
  Move,
  ExternalLink,
} from 'lucide-react';
import {
  deleteMindMapApi,
  fetchMindMapDetail,
  fetchMindMaps,
  generateMindMapApi,
  updateMindMapApi,
} from '../lib/apiClient';
import { COLOR_HEX, exportMindMapPng, exportMindMapSvg } from '../lib/learningExports';
import { ConfirmModal } from '../components/ui/ConfirmModal';
import type {
  MindMapCollection,
  MindMapCollectionSummary,
  MindMapNode,
  MindMapNodeColor,
  SmartMindMapNode,
  StudyDocument,
} from '../types';

const COLOR_OPTIONS: Array<{ id: MindMapNodeColor; label: string; dot: string }> = [
  { id: 'indigo', label: 'Indigo', dot: 'bg-indigo-500' },
  { id: 'violet', label: 'Ungu', dot: 'bg-violet-500' },
  { id: 'blue', label: 'Biru', dot: 'bg-blue-500' },
  { id: 'emerald', label: 'Emerald', dot: 'bg-emerald-500' },
  { id: 'amber', label: 'Amber', dot: 'bg-amber-500' },
  { id: 'rose', label: 'Rose', dot: 'bg-rose-500' },
  { id: 'cyan', label: 'Cyan', dot: 'bg-cyan-500' },
];

interface PositionedNode {
  node: SmartMindMapNode;
  x: number;
  y: number;
  depth: number;
  hasChildren: boolean;
}

const COL_WIDTH = 280;
const NODE_W = 216;
const NODE_H = 74;
const ROW_GAP = 94;

function computeSmartTreeLayout(nodes: SmartMindMapNode[]) {
  const byId = new Map<string, SmartMindMapNode>();
  const childrenMap = new Map<string, SmartMindMapNode[]>();
  for (const n of nodes) {
    byId.set(n.id, n);
    if (n.parentId) {
      const list = childrenMap.get(n.parentId) ?? [];
      list.push(n);
      childrenMap.set(n.parentId, list);
    }
  }
  const roots = nodes.filter((n) => !n.parentId || !byId.has(n.parentId));
  let cursorY = 48;
  let maxDepth = 0;
  const items: PositionedNode[] = [];

  const place = (node: SmartMindMapNode, depth: number): number => {
    if (depth > maxDepth) maxDepth = depth;
    const allKids = childrenMap.get(node.id) ?? [];
    const visibleKids = node.collapsed ? [] : allKids;
    if (visibleKids.length === 0) {
      const y = cursorY;
      cursorY += ROW_GAP;
      items.push({ node, x: 40 + depth * COL_WIDTH, y, depth, hasChildren: allKids.length > 0 });
      return y;
    }
    const ys = visibleKids.map((k) => place(k, depth + 1));
    const midY = (ys[0] + ys[ys.length - 1]) / 2;
    items.push({ node, x: 40 + depth * COL_WIDTH, y: midY, depth, hasChildren: allKids.length > 0 });
    return midY;
  };

  roots.forEach((r) => {
    place(r, 0);
    cursorY += 20;
  });

  return {
    items,
    width: Math.max(880, (maxDepth + 1) * COL_WIDTH + 120),
    height: Math.max(460, cursorY + 40),
  };
}

interface MindMapPageProps {
  nodes: MindMapNode[];
  documents?: StudyDocument[];
  onAddNode: (node: MindMapNode) => void;
  onUpdateNode: (id: string, patch: Partial<MindMapNode>) => void;
  onDeleteNode: (id: string) => void;
  onReset: () => void;
  onViewSource?: (docId: string, pageNumber: number) => void;
  onNotify: (type: 'success' | 'info' | 'error', text: string) => void;
}

export function MindMapPage({
  nodes: legacyNodes,
  documents = [],
  onViewSource,
  onNotify,
}: MindMapPageProps) {
  const readyDocs = useMemo(
    () => documents.filter((d) => d.processingStatus === 'completed' || (d.totalPages ?? 0) > 0),
    [documents]
  );

  const [collections, setCollections] = useState<MindMapCollectionSummary[]>([]);
  const [activeMap, setActiveMap] = useState<MindMapCollection | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Generator controls
  const [showGenPanel, setShowGenPanel] = useState(false);
  const [genDocId, setGenDocId] = useState<string>('');
  const [genChapter, setGenChapter] = useState('');
  const [genFolder, setGenFolder] = useState('Umum');
  const [genCustomText, setGenCustomText] = useState('');

  // Canvas interaction
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });

  // Node editor
  const [selectedId, setSelectedId] = useState<string>('');
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editColor, setEditColor] = useState<MindMapNodeColor>('indigo');
  const [childTitle, setChildTitle] = useState('');
  const [childDesc, setChildDesc] = useState('');
  const [confirmDeleteMap, setConfirmDeleteMap] = useState<string | null>(null);

  // Build fallback editable view from Stage 1 legacy nodes if no saved AI map yet
  const effectiveMap: MindMapCollection = useMemo(() => {
    if (activeMap) return activeMap;
    return {
      id: '__legacy__',
      title: 'Peta Konsep Lokal',
      folder: 'Umum',
      docId: null,
      documentTitle: null,
      chapterFilter: null,
      summary: 'Buat Mind Map AI dari dokumen Anda untuk membuka fitur simpan koleksi, hubungan antar bab, dan ekspor.',
      nodes: legacyNodes.map((n, i) => ({
        id: n.id,
        parentId: n.parentId,
        title: n.title,
        description: n.description,
        color: (['indigo', 'violet', 'blue', 'emerald', 'amber', 'cyan'][i % 6]) as MindMapNodeColor,
        collapsed: false,
      })),
      crossLinks: [],
      model: 'local',
      createdAt: '',
      updatedAt: '',
    };
  }, [activeMap, legacyNodes]);

  const loadList = async (selectId?: string) => {
    setLoadingList(true);
    try {
      const res = await fetchMindMaps();
      setCollections(res.items);
      const targetId = selectId ?? (activeMap?.id !== '__legacy__' ? activeMap?.id : undefined) ?? res.items[0]?.id;
      if (targetId) {
        const det = await fetchMindMapDetail(targetId);
        setActiveMap(det.item);
        setSelectedId(det.item.nodes[0]?.id ?? '');
      }
    } catch {
      // Keep local fallback gracefully
    } finally {
      setLoadingList(false);
    }
  };

  useEffect(() => {
    void loadList();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!genDocId && readyDocs[0]?.id) setGenDocId(readyDocs[0].id);
  }, [readyDocs, genDocId]);

  const selectedNode = effectiveMap.nodes.find((n) => n.id === selectedId) ?? effectiveMap.nodes[0] ?? null;

  useEffect(() => {
    if (selectedNode) {
      setEditTitle(selectedNode.title);
      setEditDesc(selectedNode.description);
      setEditColor(selectedNode.color);
    }
  }, [selectedNode?.id, selectedNode?.title, selectedNode?.description, selectedNode?.color]);

  const layout = useMemo(() => computeSmartTreeLayout(effectiveMap.nodes), [effectiveMap.nodes]);
  const posById = useMemo(() => {
    const map = new Map<string, PositionedNode>();
    layout.items.forEach((item) => map.set(item.node.id, item));
    return map;
  }, [layout.items]);

  const filteredCollections = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return collections;
    return collections.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.folder.toLowerCase().includes(q) ||
        (c.documentTitle || '').toLowerCase().includes(q)
    );
  }, [collections, searchQuery]);

  const persistNodes = async (nextNodes: SmartMindMapNode[], nextTitle?: string) => {
    if (!activeMap) return;
    const updated: MindMapCollection = {
      ...activeMap,
      title: nextTitle ?? activeMap.title,
      nodes: nextNodes,
      updatedAt: new Date().toISOString(),
    };
    setActiveMap(updated);
    setSaving(true);
    try {
      const res = await updateMindMapApi(activeMap.id, {
        title: updated.title,
        nodes: nextNodes,
      });
      setActiveMap(res.item);
      setCollections((prev) =>
        prev.map((c) => (c.id === res.item.id ? { ...c, nodeCount: res.item.nodes.length, title: res.item.title } : c))
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menyimpan perubahan mind map.');
    } finally {
      setSaving(false);
    }
  };

  const handleGenerate = async () => {
    if (!genDocId && !genCustomText.trim()) {
      onNotify('info', 'Pilih dokumen yang sudah diproses atau masukkan teks materi.');
      return;
    }
    setGenerating(true);
    try {
      const res = await generateMindMapApi({
        docId: genDocId || null,
        chapterFilter: genChapter.trim() || null,
        customText: genCustomText.trim() || null,
        folder: genFolder.trim() || 'Umum',
      });
      setActiveMap(res.item);
      setSelectedId(res.item.nodes[0]?.id ?? '');
      setPan({ x: 0, y: 0 });
      setZoom(1);
      setShowGenPanel(false);
      await loadList(res.item.id);
      onNotify('success', `Mind Map "${res.item.title}" berhasil dibuat (${res.item.nodes.length} simpul).`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal membuat Mind Map AI.');
    } finally {
      setGenerating(false);
    }
  };

  const handleSelectCollection = async (id: string) => {
    try {
      const res = await fetchMindMapDetail(id);
      setActiveMap(res.item);
      setSelectedId(res.item.nodes[0]?.id ?? '');
      setPan({ x: 0, y: 0 });
      setZoom(1);
    } catch {
      onNotify('error', 'Gagal membuka mind map.');
    }
  };

  const handleToggleCollapse = (id: string) => {
    if (!activeMap) return;
    const next = activeMap.nodes.map((n) => (n.id === id ? { ...n, collapsed: !n.collapsed } : n));
    void persistNodes(next);
  };

  const handleSaveNodeEdit = () => {
    if (!activeMap || !selectedNode || !editTitle.trim()) return;
    const next = activeMap.nodes.map((n) =>
      n.id === selectedNode.id
        ? {
            ...n,
            title: editTitle.trim(),
            description: editDesc.trim(),
            color: editColor,
            isArabic: /[\u0600-\u06FF]/.test(editTitle.trim()),
          }
        : n
    );
    void persistNodes(next);
    onNotify('success', 'Simpul diperbarui dan disimpan.');
  };

  const handleAddChild = () => {
    if (!activeMap || !selectedNode || !childTitle.trim()) {
      onNotify('info', activeMap ? 'Judul cabang wajib diisi.' : 'Buat atau pilih Mind Map AI terlebih dahulu untuk menambah cabang tersimpan.');
      return;
    }
    const created: SmartMindMapNode = {
      id: `mn_${Date.now().toString(36)}`,
      parentId: selectedNode.id,
      title: childTitle.trim(),
      description: childDesc.trim() || 'Sub-konsep tambahan.',
      color: selectedNode.color,
      collapsed: false,
      isArabic: /[\u0600-\u06FF]/.test(childTitle.trim()),
    };
    const next = [...activeMap.nodes, created];
    setChildTitle('');
    setChildDesc('');
    setSelectedId(created.id);
    void persistNodes(next);
    onNotify('success', 'Cabang baru ditambahkan.');
  };

  const handleDeleteNode = () => {
    if (!activeMap || !selectedNode || !selectedNode.parentId) return;
    const toRemove = new Set<string>([selectedNode.id]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const n of activeMap.nodes) {
        if (n.parentId && toRemove.has(n.parentId) && !toRemove.has(n.id)) {
          toRemove.add(n.id);
          changed = true;
        }
      }
    }
    const next = activeMap.nodes.filter((n) => !toRemove.has(n.id));
    setSelectedId(next[0]?.id ?? '');
    void persistNodes(next);
    onNotify('success', `${toRemove.size} simpul dihapus.`);
  };

  const handleDeleteCollection = async (id: string) => {
    try {
      await deleteMindMapApi(id);
      const nextList = collections.filter((c) => c.id !== id);
      setCollections(nextList);
      if (activeMap?.id === id) {
        if (nextList[0]) {
          await handleSelectCollection(nextList[0].id);
        } else {
          setActiveMap(null);
        }
      }
      setConfirmDeleteMap(null);
      onNotify('success', 'Koleksi mind map dihapus.');
    } catch {
      onNotify('error', 'Gagal menghapus koleksi mind map.');
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: pan.x,
      origY: pan.y,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    setPan({
      x: dragRef.current.origX + (e.clientX - dragRef.current.startX),
      y: dragRef.current.origY + (e.clientY - dragRef.current.startY),
    });
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 no-print">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100">
            Mind Maps
          </h1>
          <p className="text-sm text-slate-600 dark:text-zinc-400 mt-1">
            Peta konsep AI dari buku/bab — bisa digeser, zoom, buka/tutup cabang, ubah warna, diedit, dan diekspor.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowGenPanel((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Buat Mind Map AI</span>
          </button>
          <button
            type="button"
            onClick={() => exportMindMapSvg(effectiveMap)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#12141C] text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800"
          >
            <Download className="w-3.5 h-3.5" />
            <span>SVG</span>
          </button>
          <button
            type="button"
            onClick={() => {
              void exportMindMapPng(effectiveMap)
                .then(() => onNotify('success', 'Mind Map diekspor ke PNG.'))
                .catch((e) => onNotify('error', e instanceof Error ? e.message : 'Gagal export PNG.'));
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#12141C] text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800"
          >
            <ImageIcon className="w-3.5 h-3.5" />
            <span>PNG</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#12141C] text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>PDF</span>
          </button>
        </div>
      </div>

      {/* AI Generator Drawer */}
      {showGenPanel && (
        <section className="no-print rounded-xl border border-indigo-400/40 bg-white dark:bg-[#10121C] p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
            Generate Mind Map Otomatis dari Dokumen / Materi
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] text-slate-500 dark:text-zinc-400 mb-1">
                Sumber Dokumen
              </label>
              <select
                value={genDocId}
                onChange={(e) => setGenDocId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#161923] px-3 py-2 text-xs text-slate-900 dark:text-zinc-100"
              >
                <option value="">Teks bebas / tempel manual</option>
                {readyDocs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title} ({d.totalPages || 1} hal.)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 dark:text-zinc-400 mb-1">
                Bab Tertentu (Opsional)
              </label>
              <input
                type="text"
                value={genChapter}
                onChange={(e) => setGenChapter(e.target.value)}
                placeholder="Kosongkan untuk seluruh buku..."
                className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#161923] px-3 py-2 text-xs text-slate-900 dark:text-zinc-100"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 dark:text-zinc-400 mb-1">
                Folder / Mata Pelajaran
              </label>
              <input
                type="text"
                value={genFolder}
                onChange={(e) => setGenFolder(e.target.value)}
                placeholder="Misal: Ushul Fiqih"
                className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#161923] px-3 py-2 text-xs text-slate-900 dark:text-zinc-100"
              />
            </div>
          </div>
          {!genDocId && (
            <textarea
              rows={3}
              value={genCustomText}
              onChange={(e) => setGenCustomText(e.target.value)}
              placeholder="Tempel teks materi atau paragraf kitab Arab di sini..."
              className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#161923] p-3 text-xs text-slate-900 dark:text-zinc-100"
            />
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowGenPanel(false)}
              className="px-3.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-300"
            >
              Tutup
            </button>
            <button
              type="button"
              disabled={generating}
              onClick={() => void handleGenerate()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-50"
            >
              {generating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              <span>{generating ? 'Menyusun Peta Konsep…' : 'Generate Mind Map'}</span>
            </button>
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Collections sidebar */}
        <aside className="xl:col-span-3 no-print rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
              Koleksi Mind Map
            </h2>
            <span className="text-[11px] font-mono text-zinc-500">{collections.length}</span>
          </div>
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-zinc-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari mind map / folder..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-[#151822] text-xs text-slate-900 dark:text-zinc-100"
            />
          </div>

          {loadingList ? (
            <p className="text-xs text-zinc-500 py-3">Memuat koleksi…</p>
          ) : filteredCollections.length === 0 ? (
            <p className="text-xs text-zinc-500 py-3">
              Belum ada Mind Map AI tersimpan. Klik &ldquo;Buat Mind Map AI&rdquo; untuk memulai.
            </p>
          ) : (
            <div className="space-y-1.5 max-h-[380px] overflow-y-auto pr-1">
              {filteredCollections.map((c) => {
                const isAct = activeMap?.id === c.id;
                return (
                  <div
                    key={c.id}
                    className={`group flex items-start justify-between gap-2 p-2.5 rounded-lg border transition-colors ${
                      isAct
                        ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-600/15'
                        : 'border-transparent hover:border-zinc-700/60 hover:bg-slate-50 dark:hover:bg-white/[0.03]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => void handleSelectCollection(c.id)}
                      className="text-left min-w-0 flex-1"
                    >
                      <p className="text-xs font-medium text-slate-900 dark:text-zinc-100 truncate">
                        {c.title}
                      </p>
                      <p className="text-[11px] text-zinc-500 flex items-center gap-1 mt-0.5 truncate">
                        <FolderOpen className="w-3 h-3 shrink-0" />
                        <span>{c.folder} · {c.nodeCount} simpul</span>
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteMap(c.id)}
                      aria-label="Hapus koleksi mind map"
                      className="p-1 text-zinc-500 hover:text-red-400 opacity-70 group-hover:opacity-100"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </aside>

        {/* Interactive Pan & Zoom Canvas */}
        <section className="xl:col-span-6 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-[#0C0E14] overflow-hidden">
          <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-white/[0.06] bg-[#101219] no-print">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-zinc-100 truncate">{effectiveMap.title}</p>
              <p className="text-[10px] text-zinc-400 truncate">
                {saving ? 'Menyimpan perubahan…' : `${effectiveMap.nodes.length} simpul · geser kanvas dengan drag`}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.1).toFixed(2))))}
                aria-label="Perkecil"
                className="p-1.5 rounded-md border border-zinc-700 text-zinc-300 hover:bg-zinc-800"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="text-[11px] font-mono text-zinc-400 w-10 text-center">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(1.5, Number((z + 0.1).toFixed(2))))}
                aria-label="Perbesar"
                className="p-1.5 rounded-md border border-zinc-700 text-zinc-300 hover:bg-zinc-800"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setPan({ x: 0, y: 0 });
                  setZoom(1);
                }}
                aria-label="Reset posisi kanvas"
                className="p-1.5 rounded-md border border-zinc-700 text-zinc-300 hover:bg-zinc-800"
                title="Reset Posisi"
              >
                <Move className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className="relative h-[540px] overflow-hidden cursor-grab active:cursor-grabbing select-none"
          >
            <div
              className="origin-top-left transition-transform duration-75"
              style={{
                width: layout.width,
                height: layout.height,
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              }}
            >
              <svg className="absolute inset-0 pointer-events-none" width={layout.width} height={layout.height}>
                {layout.items.map((item) => {
                  if (!item.node.parentId) return null;
                  const parent = posById.get(item.node.parentId);
                  if (!parent) return null;
                  const x1 = parent.x + NODE_W;
                  const y1 = parent.y + NODE_H / 2;
                  const x2 = item.x;
                  const y2 = item.y + NODE_H / 2;
                  const cx = (x1 + x2) / 2;
                  const stroke = COLOR_HEX[item.node.color]?.stroke ?? '#6366f1';
                  return (
                    <path
                      key={`edge-${item.node.id}`}
                      d={`M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`}
                      fill="none"
                      stroke={stroke}
                      strokeOpacity={0.6}
                      strokeWidth={2}
                    />
                  );
                })}
                {(effectiveMap.crossLinks || []).map((cl) => {
                  const a = posById.get(cl.fromId);
                  const b = posById.get(cl.toId);
                  if (!a || !b) return null;
                  const x1 = a.x + NODE_W / 2;
                  const y1 = a.y + NODE_H;
                  const x2 = b.x + NODE_W / 2;
                  const y2 = b.y;
                  return (
                    <g key={cl.id}>
                      <line
                        x1={x1}
                        y1={y1}
                        x2={x2}
                        y2={y2}
                        stroke="#a78bfa"
                        strokeDasharray="6 5"
                        strokeWidth={1.5}
                        strokeOpacity={0.75}
                      />
                      <text
                        x={(x1 + x2) / 2}
                        y={(y1 + y2) / 2 - 4}
                        fill="#c4b5fd"
                        fontSize={10}
                        textAnchor="middle"
                      >
                        {cl.label}
                      </text>
                    </g>
                  );
                })}
              </svg>

              {layout.items.map(({ node, x, y, hasChildren }) => {
                const c = COLOR_HEX[node.color] ?? COLOR_HEX.indigo;
                const isSelected = selectedNode?.id === node.id;
                return (
                  <div
                    key={node.id}
                    style={{ left: x, top: y, width: NODE_W, height: NODE_H }}
                    className="absolute"
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedId(node.id)}
                      style={{
                        borderColor: isSelected ? '#ffffff' : c.stroke,
                        backgroundColor: c.fill,
                      }}
                      className="w-full h-full text-left px-3.5 py-2.5 rounded-xl border transition-all shadow-sm hover:brightness-110"
                    >
                      <p
                        dir={node.isArabic ? 'rtl' : 'ltr'}
                        className={`text-xs font-semibold truncate ${node.isArabic ? 'font-arabic text-sm' : ''}`}
                        style={{ color: c.text }}
                      >
                        {node.title}
                      </p>
                      <p className="text-[10.5px] text-zinc-400 truncate mt-0.5">{node.description}</p>
                      {node.pageRef ? (
                        <p className="text-[9.5px] font-mono text-indigo-300 mt-0.5">hal. {node.pageRef}</p>
                      ) : null}
                    </button>
                    {hasChildren && activeMap && (
                      <button
                        type="button"
                        onClick={() => handleToggleCollapse(node.id)}
                        aria-label={node.collapsed ? 'Buka cabang' : 'Tutup cabang'}
                        className="no-print absolute -right-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-[#161923] border border-zinc-600 text-zinc-200 flex items-center justify-center hover:bg-indigo-600"
                      >
                        {node.collapsed ? (
                          <ChevronRight className="w-3 h-3" />
                        ) : (
                          <ChevronDown className="w-3 h-3" />
                        )}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {effectiveMap.summary && (
            <div className="px-4 py-3 border-t border-white/[0.06] bg-[#101219] text-xs text-zinc-400">
              {effectiveMap.summary}
            </div>
          )}
        </section>

        {/* Inspector & Node Editor */}
        <aside className="xl:col-span-3 no-print rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219] p-4 space-y-4">
          {selectedNode ? (
            <>
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                  Edit Simpul
                </h2>
                {selectedNode.parentId && activeMap && (
                  <button
                    type="button"
                    onClick={handleDeleteNode}
                    className="inline-flex items-center gap-1 text-[11px] text-red-400 hover:underline"
                  >
                    <Trash2 className="w-3 h-3" /> Hapus
                  </button>
                )}
              </div>

              <div className="space-y-2.5">
                <input
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#161923] px-3 py-2 text-xs text-slate-900 dark:text-zinc-100"
                />
                <textarea
                  rows={2}
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#161923] px-3 py-2 text-xs text-slate-900 dark:text-zinc-100"
                />
                <div>
                  <p className="text-[11px] text-zinc-500 mb-1.5">Warna Cabang</p>
                  <div className="flex flex-wrap gap-1.5">
                    {COLOR_OPTIONS.map((co) => (
                      <button
                        key={co.id}
                        type="button"
                        onClick={() => setEditColor(co.id)}
                        title={co.label}
                        aria-label={`Warna ${co.label}`}
                        className={`w-6 h-6 rounded-full ${co.dot} ${
                          editColor === co.id ? 'ring-2 ring-white ring-offset-2 ring-offset-[#101219]' : 'opacity-70 hover:opacity-100'
                        }`}
                      />
                    ))}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={!activeMap}
                  onClick={handleSaveNodeEdit}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-40"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Simpan Simpul</span>
                </button>
                {selectedNode.pageRef && activeMap?.docId && onViewSource && (
                  <button
                    type="button"
                    onClick={() => onViewSource(activeMap.docId!, selectedNode.pageRef!)}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-[11px] rounded-lg bg-indigo-500/15 text-indigo-300 hover:bg-indigo-500/25"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Buka Sumber (hal. {selectedNode.pageRef})</span>
                  </button>
                )}
              </div>

              <div className="pt-3 border-t border-slate-200 dark:border-white/[0.06] space-y-2.5">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                  Tambah Sub-Cabang
                </h3>
                <input
                  type="text"
                  value={childTitle}
                  onChange={(e) => setChildTitle(e.target.value)}
                  placeholder="Judul sub-cabang..."
                  className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#161923] px-3 py-2 text-xs text-slate-900 dark:text-zinc-100"
                />
                <input
                  type="text"
                  value={childDesc}
                  onChange={(e) => setChildDesc(e.target.value)}
                  placeholder="Deskripsi singkat..."
                  className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#161923] px-3 py-2 text-xs text-slate-900 dark:text-zinc-100"
                />
                <button
                  type="button"
                  disabled={!activeMap}
                  onClick={handleAddChild}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-40"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Tambah Cabang</span>
                </button>
              </div>
            </>
          ) : (
            <p className="text-xs text-zinc-500">Pilih simpul di kanvas.</p>
          )}
        </aside>
      </div>

      <ConfirmModal
        open={Boolean(confirmDeleteMap)}
        title="Hapus koleksi Mind Map?"
        description="Mind Map yang dihapus tidak dapat dikembalikan."
        confirmLabel="Hapus"
        destructive
        onCancel={() => setConfirmDeleteMap(null)}
        onConfirm={() => confirmDeleteMap && void handleDeleteCollection(confirmDeleteMap)}
      />
    </div>
  );
}
