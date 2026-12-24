import type { ServerDocumentJob } from './apiClient';

export interface LocalPageRecord {
  pageNumber: number;
  contentText: string;
  ocrUsed: boolean;
  ocrStatus: 'not_needed' | 'pending' | 'processing' | 'completed' | 'partial' | 'failed';
  hasArabic: boolean;
  direction: 'ltr' | 'rtl';
  unreadableCount: number;
  extractionMethod: 'pdf_text' | 'ocr_gemini' | 'docx' | 'pptx' | 'txt' | 'manual';
  sectionTitle?: string;
  headings: Array<{ title: string; level: 1 | 2 | 3 | 4 }>;
  charCount: number;
  detectedLanguages?: string[];
}

export interface LocalChapterRecord {
  id: string;
  title: string;
  level: 1 | 2 | 3 | 4;
  pageNumber: number;
  orderIndex: number;
}

export interface LocalChunkRecord {
  id: string;
  documentId: string;
  documentTitle: string;
  chunkIndex: number;
  pageStart: number;
  pageEnd: number;
  chapterTitle?: string;
  contentText: string;
  hasArabic: boolean;
  charCount: number;
}

interface StoredJobRow {
  key: string;
  uid: string;
  docId: string;
  job: ServerDocumentJob;
}

interface StoredFileRow {
  key: string;
  uid: string;
  docId: string;
  fileName: string;
  mimeType: string;
  blob: Blob;
}

interface StoredStructureRow {
  key: string;
  uid: string;
  docId: string;
  pages: LocalPageRecord[];
  chapters: LocalChapterRecord[];
  chunks: LocalChunkRecord[];
}

const DB_NAME = 'ai-study-master-docs-v1';
const DB_VERSION = 1;
const STORE_JOBS = 'jobs';
const STORE_FILES = 'files';
const STORE_STRUCTURES = 'structures';

const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB (matches firestore.rules)
const MAX_LOCAL_PDF_PAGES = 500;
const ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;
const LATIN_RE = /[A-Za-z]/;

function makeKey(uid: string, docId: string): string {
  return `${uid}:${docId}`;
}

export function isServerlessDocumentMode(): boolean {
  if (typeof window === 'undefined') return false;
  if (import.meta.env.VITE_CLIENT_DOCUMENT_STORAGE === 'true') return true;
  if (import.meta.env.VITE_CLIENT_DOCUMENT_STORAGE === 'false') return false;
  return window.location.hostname.endsWith('.vercel.app');
}

function openDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('Penyimpanan lokal browser (IndexedDB) tidak tersedia.'));
  }
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_JOBS)) {
        const jobs = db.createObjectStore(STORE_JOBS, { keyPath: 'key' });
        jobs.createIndex('by_uid', 'uid', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_FILES)) {
        db.createObjectStore(STORE_FILES, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_STRUCTURES)) {
        db.createObjectStore(STORE_STRUCTURES, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Gagal membuka IndexedDB.'));
  });
}

function idbGet<T>(storeName: string, key: string): Promise<T | null> {
  return openDb().then(
    (db) =>
      new Promise<T | null>((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const store = tx.objectStore(storeName);
        const req = store.get(key);
        req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
        req.onerror = () => reject(req.error ?? new Error('Gagal membaca IndexedDB.'));
      })
  );
}

function idbPut<T>(storeName: string, value: T): Promise<void> {
  return openDb().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).put(value);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Gagal menyimpan ke IndexedDB.'));
      })
  );
}

function idbDelete(storeName: string, key: string): Promise<void> {
  return openDb().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Gagal menghapus dari IndexedDB.'));
      })
  );
}

function idbListJobsByUid(uid: string): Promise<StoredJobRow[]> {
  return openDb().then(
    (db) =>
      new Promise<StoredJobRow[]>((resolve, reject) => {
        const tx = db.transaction(STORE_JOBS, 'readonly');
        const idx = tx.objectStore(STORE_JOBS).index('by_uid');
        const req = idx.getAll(IDBKeyRange.only(uid));
        req.onsuccess = () => resolve((req.result as StoredJobRow[] | undefined) ?? []);
        req.onerror = () => reject(req.error ?? new Error('Gagal membaca daftar dokumen lokal.'));
      })
  );
}

function detectFileType(file: File): ServerDocumentJob['fileType'] | null {
  const name = file.name.toLowerCase();
  const mime = (file.type || '').toLowerCase();
  if (name.endsWith('.pdf') || mime === 'application/pdf') return 'PDF';
  if (name.endsWith('.docx') || mime.includes('wordprocessingml')) return 'DOCX';
  if (name.endsWith('.pptx') || mime.includes('presentationml')) return 'PPTX';
  if (name.endsWith('.txt') || mime.startsWith('text/plain')) return 'TXT';
  if (name.endsWith('.jpg') || name.endsWith('.jpeg') || mime === 'image/jpeg') return 'JPG';
  if (name.endsWith('.png') || mime === 'image/png') return 'PNG';
  return null;
}

function mimeForFileType(fileType: ServerDocumentJob['fileType']): string {
  switch (fileType) {
    case 'PDF':
      return 'application/pdf';
    case 'DOCX':
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case 'PPTX':
      return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    case 'TXT':
      return 'text/plain; charset=utf-8';
    case 'JPG':
      return 'image/jpeg';
    case 'PNG':
      return 'image/png';
  }
}

function validateMagicBytes(bytes: Uint8Array, fileType: ServerDocumentJob['fileType']): boolean {
  if (bytes.length === 0) return false;
  if (fileType === 'PDF') {
    const sampleLen = Math.min(bytes.length, 1024);
    let head = '';
    for (let i = 0; i < sampleLen; i++) head += String.fromCharCode(bytes[i]);
    return head.includes('%PDF-');
  }
  if (fileType === 'PNG') {
    return (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47
    );
  }
  if (fileType === 'JPG') {
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (fileType === 'DOCX' || fileType === 'PPTX') {
    return (
      bytes.length >= 4 &&
      bytes[0] === 0x50 &&
      bytes[1] === 0x4b &&
      (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07)
    );
  }
  if (fileType === 'TXT') {
    const isUtf16 =
      (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) ||
      (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff);
    if (isUtf16) return true;
    const sample = bytes.subarray(0, Math.min(bytes.length, 4096));
    for (let i = 0; i < sample.length; i++) {
      if (sample[i] === 0) return false;
    }
    return true;
  }
  return false;
}

async function computeSha256(buffer: ArrayBuffer): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const hash = await crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(hash))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return `local-${Date.now().toString(16)}`;
}

function detectLanguages(text: string): { hasArabic: boolean; direction: 'ltr' | 'rtl'; langs: string[] } {
  const arabicChars = (text.match(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/g) || []).length;
  const latinChars = (text.match(/[A-Za-z]/g) || []).length;
  const hasArabic = arabicChars > 0;
  const direction: 'ltr' | 'rtl' = arabicChars > latinChars ? 'rtl' : 'ltr';
  const langs: string[] = [];
  if (hasArabic) langs.push('ar');
  if (LATIN_RE.test(text)) langs.push('id');
  if (langs.length === 0) langs.push('id');
  return { hasArabic, direction, langs };
}

function detectHeadings(text: string): Array<{ title: string; level: 1 | 2 | 3 | 4 }> {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const headings: Array<{ title: string; level: 1 | 2 | 3 | 4 }> = [];
  for (const line of lines) {
    if (line.length < 3 || line.length > 140) continue;
    if (/^(BAB|CHAPTER|FASAL|PASAL|BAGIAN|MODUL|SECTION|الباب|الفصل|المبحث)\b/i.test(line)) {
      headings.push({ title: line, level: 1 });
    } else if (/^\d+\.\d+\s+/.test(line)) {
      headings.push({ title: line, level: 2 });
    } else if (/^\d+\.\s+[A-Z\u0600-\u06FF]/.test(line) && line.length <= 90) {
      headings.push({ title: line, level: 2 });
    }
    if (headings.length >= 6) break;
  }
  return headings;
}

function buildChunks(
  docId: string,
  docTitle: string,
  pages: LocalPageRecord[],
  chapters: LocalChapterRecord[]
): LocalChunkRecord[] {
  const chunks: LocalChunkRecord[] = [];
  const targetSize = 1600;
  let buffer = '';
  let pageStart = 1;
  let pageEnd = 1;
  let chunkIndex = 0;

  const findChapterForPage = (pageNum: number): string | undefined => {
    let match: LocalChapterRecord | undefined;
    for (const ch of chapters) {
      if (ch.pageNumber <= pageNum) match = ch;
      else break;
    }
    return match?.title;
  };

  const flush = () => {
    const clean = buffer.trim();
    if (!clean) return;
    chunks.push({
      id: `chk-${docId}-${chunkIndex}`,
      documentId: docId,
      documentTitle: docTitle,
      chunkIndex,
      pageStart,
      pageEnd,
      chapterTitle: findChapterForPage(pageStart),
      contentText: clean.slice(0, 7500),
      hasArabic: ARABIC_RE.test(clean),
      charCount: Math.min(7500, clean.length),
    });
    chunkIndex += 1;
    buffer = '';
  };

  for (const page of pages) {
    const text = page.contentText.trim();
    if (!text) continue;
    if (!buffer) {
      pageStart = page.pageNumber;
      pageEnd = page.pageNumber;
    }
    if (buffer.length > 0 && buffer.length + text.length > targetSize) {
      flush();
      pageStart = page.pageNumber;
    }
    buffer += (buffer ? '\n\n' : '') + text;
    pageEnd = page.pageNumber;
    if (buffer.length >= targetSize) {
      flush();
    }
  }
  flush();
  return chunks;
}

async function extractPdfLocally(
  buffer: ArrayBuffer,
  onProgress?: (pct: number) => void
): Promise<{ pages: LocalPageRecord[]; chapters: LocalChapterRecord[]; totalPages: number }> {
  const [pdfjsLib, workerMod] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjsLib.GlobalWorkerOptions.workerSrc = workerMod.default;

  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer.slice(0)) });
  const pdf = await loadingTask.promise;
  const totalPages = pdf.numPages;
  const pagesToRead = Math.min(totalPages, MAX_LOCAL_PDF_PAGES);
  const pages: LocalPageRecord[] = [];
  const chapters: LocalChapterRecord[] = [];
  let chapterOrder = 0;

  // Read native PDF bookmarks/outline if present
  try {
    const outline = await pdf.getOutline();
    if (Array.isArray(outline)) {
      const walk = async (items: typeof outline, level: 1 | 2 | 3 | 4) => {
        for (const item of items) {
          if (chapters.length >= 100) break;
          let pageNum = 1;
          try {
            if (typeof item.dest === 'string') {
              const dest = await pdf.getDestination(item.dest);
              if (dest && dest[0]) pageNum = (await pdf.getPageIndex(dest[0])) + 1;
            } else if (Array.isArray(item.dest) && item.dest[0]) {
              pageNum = (await pdf.getPageIndex(item.dest[0])) + 1;
            }
          } catch {
            // Keep default pageNum = 1
          }
          const title = (item.title || '').trim().slice(0, 220);
          if (title) {
            chapters.push({
              id: `ch-${chapterOrder + 1}`,
              title,
              level,
              pageNumber: Math.max(1, Math.min(totalPages, pageNum)),
              orderIndex: chapterOrder++,
            });
          }
          if (Array.isArray(item.items) && item.items.length > 0 && level < 4) {
            await walk(item.items, (level + 1) as 1 | 2 | 3 | 4);
          }
        }
      };
      await walk(outline, 1);
    }
  } catch {
    // Outline optional
  }

  for (let p = 1; p <= pagesToRead; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    let text = '';
    for (const item of content.items) {
      if ('str' in item) {
        text += item.str;
        text += item.hasEOL ? '\n' : ' ';
      }
    }
    const clean = text
      .replace(/[ \t]+\n/g, '\n')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    const lang = detectLanguages(clean);
    const headings = detectHeadings(clean);
    if (chapters.length < 100 && headings.length > 0) {
      for (const h of headings.slice(0, 2)) {
        if (!chapters.some((c) => c.title === h.title && c.pageNumber === p)) {
          chapters.push({
            id: `ch-${chapterOrder + 1}`,
            title: h.title.slice(0, 220),
            level: h.level,
            pageNumber: p,
            orderIndex: chapterOrder++,
          });
        }
      }
    }

    const displayText =
      clean ||
      `[Halaman ${p} tampak berupa gambar/hasil scan tanpa lapisan teks. Gunakan tab "Berkas Asli" untuk melihat halaman PDF asli.]`;

    pages.push({
      pageNumber: p,
      contentText: displayText.slice(0, 29000),
      ocrUsed: false,
      ocrStatus: clean ? 'not_needed' : 'partial',
      hasArabic: lang.hasArabic,
      direction: lang.direction,
      unreadableCount: clean ? 0 : 1,
      extractionMethod: 'pdf_text',
      sectionTitle: headings[0]?.title,
      headings,
      charCount: displayText.length,
      detectedLanguages: lang.langs,
    });

    if (onProgress && (p % 3 === 0 || p === pagesToRead)) {
      onProgress(Math.round((p / pagesToRead) * 100));
    }
  }

  chapters.sort((a, b) => a.pageNumber - b.pageNumber || a.orderIndex - b.orderIndex);
  return { pages, chapters, totalPages };
}

function decodeTextBuffer(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  }
  return new TextDecoder('utf-8').decode(bytes);
}

function extractTxtLocally(buffer: ArrayBuffer): { pages: LocalPageRecord[]; chapters: LocalChapterRecord[] } {
  const fullText = decodeTextBuffer(buffer).replace(/\r\n/g, '\n').trim();
  const pageSize = 3000;
  const pages: LocalPageRecord[] = [];
  const chapters: LocalChapterRecord[] = [];
  let order = 0;

  if (!fullText) {
    pages.push({
      pageNumber: 1,
      contentText: '[Dokumen teks kosong.]',
      ocrUsed: false,
      ocrStatus: 'not_needed',
      hasArabic: false,
      direction: 'ltr',
      unreadableCount: 0,
      extractionMethod: 'txt',
      headings: [],
      charCount: 0,
      detectedLanguages: ['id'],
    });
    return { pages, chapters };
  }

  let cursor = 0;
  let pageNumber = 1;
  while (cursor < fullText.length && pageNumber <= MAX_LOCAL_PDF_PAGES) {
    let end = Math.min(fullText.length, cursor + pageSize);
    if (end < fullText.length) {
      const lastBreak = fullText.lastIndexOf('\n', end);
      if (lastBreak > cursor + 1200) end = lastBreak;
    }
    const chunk = fullText.slice(cursor, end).trim();
    if (chunk) {
      const lang = detectLanguages(chunk);
      const headings = detectHeadings(chunk);
      for (const h of headings.slice(0, 2)) {
        if (chapters.length < 100) {
          chapters.push({
            id: `ch-${order + 1}`,
            title: h.title.slice(0, 220),
            level: h.level,
            pageNumber,
            orderIndex: order++,
          });
        }
      }
      pages.push({
        pageNumber,
        contentText: chunk,
        ocrUsed: false,
        ocrStatus: 'not_needed',
        hasArabic: lang.hasArabic,
        direction: lang.direction,
        unreadableCount: 0,
        extractionMethod: 'txt',
        sectionTitle: headings[0]?.title,
        headings,
        charCount: chunk.length,
        detectedLanguages: lang.langs,
      });
      pageNumber++;
    }
    cursor = end;
  }

  return { pages, chapters };
}

function xmlToPlainText(xml: string, paragraphTag: string): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xml, 'application/xml');
  const paras = Array.from(doc.getElementsByTagName(paragraphTag));
  if (paras.length === 0) {
    return (doc.documentElement.textContent || '').trim();
  }
  return paras
    .map((p) => (p.textContent || '').trim())
    .filter(Boolean)
    .join('\n');
}

async function extractDocxLocally(
  buffer: ArrayBuffer
): Promise<{ pages: LocalPageRecord[]; chapters: LocalChapterRecord[] }> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(buffer);
  const docXml = zip.file('word/document.xml');
  const text = docXml ? xmlToPlainText(await docXml.async('string'), 'w:p') : '';
  const encoded = new TextEncoder().encode(text || '[Tidak ada teks yang dapat diekstrak dari DOCX.]').buffer;
  const res = extractTxtLocally(encoded);
  res.pages = res.pages.map((p) => ({ ...p, extractionMethod: 'docx' as const }));
  return res;
}

async function extractPptxLocally(
  buffer: ArrayBuffer
): Promise<{ pages: LocalPageRecord[]; chapters: LocalChapterRecord[] }> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(buffer);
  const slideFiles = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const na = Number.parseInt(a.match(/\d+/)?.[0] || '0', 10);
      const nb = Number.parseInt(b.match(/\d+/)?.[0] || '0', 10);
      return na - nb;
    });

  const pages: LocalPageRecord[] = [];
  const chapters: LocalChapterRecord[] = [];
  for (let i = 0; i < slideFiles.length && i < MAX_LOCAL_PDF_PAGES; i++) {
    const xml = await zip.files[slideFiles[i]].async('string');
    const text = xmlToPlainText(xml, 'a:p') || `[Slide ${i + 1}]`;
    const firstLine = text.split('\n')[0]?.trim().slice(0, 120) || `Slide ${i + 1}`;
    const lang = detectLanguages(text);
    chapters.push({
      id: `ch-${i + 1}`,
      title: firstLine,
      level: 1,
      pageNumber: i + 1,
      orderIndex: i,
    });
    pages.push({
      pageNumber: i + 1,
      contentText: text.slice(0, 29000),
      ocrUsed: false,
      ocrStatus: 'not_needed',
      hasArabic: lang.hasArabic,
      direction: lang.direction,
      unreadableCount: 0,
      extractionMethod: 'pptx',
      sectionTitle: firstLine,
      headings: [{ title: firstLine, level: 1 }],
      charCount: text.length,
      detectedLanguages: lang.langs,
    });
  }
  return { pages, chapters };
}

function createLocalDocId(): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 12);
  return `doc-${Date.now().toString(36)}-${rand}`;
}

export async function uploadDocumentsLocally(
  uid: string,
  files: File[],
  options: {
    category: string;
    folderId: string | null;
    titles: string[];
    forceOcr?: boolean;
    onProgress?: (percent: number) => void;
  }
): Promise<{
  documents: ServerDocumentJob[];
  rejected: Array<{ fileName: string; reason: string }>;
  ocrAvailable: boolean;
}> {
  const documents: ServerDocumentJob[] = [];
  const rejected: Array<{ fileName: string; reason: string }> = [];

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const fileType = detectFileType(file);
    if (!fileType) {
      rejected.push({
        fileName: file.name,
        reason: 'Format tidak didukung. Gunakan PDF, DOCX, PPTX, TXT, JPG, atau PNG.',
      });
      continue;
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      rejected.push({
        fileName: file.name,
        reason: 'Ukuran berkas melebihi batas maksimal 50 MB.',
      });
      continue;
    }

    const buffer = await file.arrayBuffer();
    if (!validateMagicBytes(new Uint8Array(buffer), fileType)) {
      rejected.push({
        fileName: file.name,
        reason: `Isi berkas tidak sesuai dengan format ${fileType}.`,
      });
      continue;
    }

    const docId = createLocalDocId();
    const title = (options.titles[i] || file.name.replace(/\.[^/.]+$/, '') || 'Dokumen').trim().slice(0, 200);
    const mimeType = file.type || mimeForFileType(fileType);
    const sha256 = await computeSha256(buffer);
    const nowIso = new Date().toISOString();

    let pages: LocalPageRecord[] = [];
    let chapters: LocalChapterRecord[] = [];
    let totalPages = 1;
    let errorMessage: string | null = null;
    let ocrStatus: ServerDocumentJob['ocrStatus'] = 'not_needed';

    const perFileProgress = (innerPct: number) => {
      if (!options.onProgress) return;
      const overall = Math.round(((i + innerPct / 100) / files.length) * 100);
      options.onProgress(overall);
    };

    try {
      if (fileType === 'PDF') {
        const res = await extractPdfLocally(buffer, perFileProgress);
        pages = res.pages;
        chapters = res.chapters;
        totalPages = res.totalPages;
        if (pages.some((p) => p.ocrStatus === 'partial')) {
          ocrStatus = 'partial';
        }
      } else if (fileType === 'TXT') {
        const res = extractTxtLocally(buffer);
        pages = res.pages;
        chapters = res.chapters;
        totalPages = pages.length;
        perFileProgress(100);
      } else if (fileType === 'DOCX') {
        const res = await extractDocxLocally(buffer);
        pages = res.pages;
        chapters = res.chapters;
        totalPages = pages.length;
        perFileProgress(100);
      } else if (fileType === 'PPTX') {
        const res = await extractPptxLocally(buffer);
        pages = res.pages;
        chapters = res.chapters;
        totalPages = pages.length;
        perFileProgress(100);
      } else {
        // JPG / PNG saved locally for instant original preview
        ocrStatus = 'partial';
        pages = [
          {
            pageNumber: 1,
            contentText:
              '[Berkas gambar tersimpan di browser Anda. Buka tab "Berkas Asli" untuk melihat gambar dengan jelas. OCR otomatis memerlukan backend AI server.]',
            ocrUsed: false,
            ocrStatus: 'partial',
            hasArabic: false,
            direction: 'ltr',
            unreadableCount: 1,
            extractionMethod: 'manual',
            headings: [],
            charCount: 0,
            detectedLanguages: ['id'],
          },
        ];
        perFileProgress(100);
      }
    } catch (err) {
      errorMessage =
        err instanceof Error
          ? `Sebagian teks gagal diekstrak di browser: ${err.message}`
          : 'Sebagian teks gagal diekstrak di browser.';
      pages = [
        {
          pageNumber: 1,
          contentText:
            '[Dokumen asli berhasil disimpan di browser Anda. Buka tab "Berkas Asli" untuk membacanya langsung.]',
          ocrUsed: false,
          ocrStatus: 'failed',
          hasArabic: false,
          direction: 'ltr',
          unreadableCount: 1,
          extractionMethod: 'manual',
          headings: [],
          charCount: 0,
          detectedLanguages: ['id'],
        },
      ];
      ocrStatus = 'failed';
    }

    const chunks = buildChunks(docId, title, pages, chapters);
    const hasArabic = pages.some((p) => p.hasArabic);
    const langSet = new Set<string>();
    for (const p of pages) {
      for (const l of p.detectedLanguages || []) langSet.add(l);
    }
    const previewText = pages
      .slice(0, 3)
      .map((p) => p.contentText)
      .join('\n\n')
      .slice(0, 11000);

    const job: ServerDocumentJob = {
      docId,
      uid,
      title,
      fileName: file.name.slice(0, 240),
      fileType,
      mimeType,
      fileSizeBytes: file.size,
      sha256,
      category: options.category,
      folderId: options.folderId,
      storageKey: `local:${docId}`,
      processingStatus: 'completed',
      ocrStatus,
      totalPages,
      processedPages: pages.length,
      lastProcessedPage: pages.length,
      progressPercent: 100,
      ocrPagesCount: 0,
      failedPages: [],
      totalChunks: chunks.length,
      chapterCount: chapters.length,
      hasArabic,
      detectedLanguages: Array.from(langSet).slice(0, 6),
      forceOcr: Boolean(options.forceOcr),
      errorMessage,
      previewText,
      createdAt: nowIso,
      updatedAt: nowIso,
      completedAt: nowIso,
    };

    const key = makeKey(uid, docId);
    const blob = new Blob([buffer], { type: mimeType });
    await Promise.all([
      idbPut<StoredJobRow>(STORE_JOBS, { key, uid, docId, job }),
      idbPut<StoredFileRow>(STORE_FILES, {
        key,
        uid,
        docId,
        fileName: file.name,
        mimeType,
        blob,
      }),
      idbPut<StoredStructureRow>(STORE_STRUCTURES, {
        key,
        uid,
        docId,
        pages,
        chapters,
        chunks,
      }),
    ]);

    documents.push(job);
  }

  return { documents, rejected, ocrAvailable: false };
}

export async function listLocalDocuments(uid: string): Promise<ServerDocumentJob[]> {
  try {
    const rows = await idbListJobsByUid(uid);
    return rows
      .filter((r) => r.uid === uid)
      .map((r) => r.job)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  } catch {
    return [];
  }
}

export async function getLocalDocumentJob(uid: string, docId: string): Promise<ServerDocumentJob | null> {
  try {
    const row = await idbGet<StoredJobRow>(STORE_JOBS, makeKey(uid, docId));
    return row && row.uid === uid ? row.job : null;
  } catch {
    return null;
  }
}

export async function getLocalDocumentStructure(
  uid: string,
  docId: string
): Promise<{
  pages: LocalPageRecord[];
  chapters: LocalChapterRecord[];
  chunks: LocalChunkRecord[];
} | null> {
  try {
    const row = await idbGet<StoredStructureRow>(STORE_STRUCTURES, makeKey(uid, docId));
    if (!row || row.uid !== uid) return null;
    return { pages: row.pages, chapters: row.chapters, chunks: row.chunks };
  } catch {
    return null;
  }
}

export async function getLocalOriginalFileBlobUrl(uid: string, docId: string): Promise<string | null> {
  try {
    const row = await idbGet<StoredFileRow>(STORE_FILES, makeKey(uid, docId));
    if (!row || row.uid !== uid || !row.blob) return null;
    return URL.createObjectURL(row.blob);
  } catch {
    return null;
  }
}

export async function patchLocalDocument(
  uid: string,
  docId: string,
  patch: { title?: string; category?: string; folderId?: string | null }
): Promise<ServerDocumentJob | null> {
  const key = makeKey(uid, docId);
  const row = await idbGet<StoredJobRow>(STORE_JOBS, key);
  if (!row || row.uid !== uid) return null;
  const updated: ServerDocumentJob = {
    ...row.job,
    ...(patch.title !== undefined ? { title: patch.title } : {}),
    ...(patch.category !== undefined ? { category: patch.category } : {}),
    ...(patch.folderId !== undefined ? { folderId: patch.folderId } : {}),
    updatedAt: new Date().toISOString(),
  };
  await idbPut<StoredJobRow>(STORE_JOBS, { ...row, job: updated });
  return updated;
}

export async function deleteLocalDocument(uid: string, docId: string): Promise<boolean> {
  const key = makeKey(uid, docId);
  try {
    await Promise.all([
      idbDelete(STORE_JOBS, key),
      idbDelete(STORE_FILES, key),
      idbDelete(STORE_STRUCTURES, key),
    ]);
    return true;
  } catch {
    return false;
  }
}

export async function retryLocalDocument(uid: string, docId: string): Promise<ServerDocumentJob | null> {
  const key = makeKey(uid, docId);
  const jobRow = await idbGet<StoredJobRow>(STORE_JOBS, key);
  const fileRow = await idbGet<StoredFileRow>(STORE_FILES, key);
  if (!jobRow || jobRow.uid !== uid || !fileRow || fileRow.uid !== uid) return null;

  const file = new File([fileRow.blob], fileRow.fileName, { type: fileRow.mimeType });
  const buffer = await file.arrayBuffer();
  let pages: LocalPageRecord[] = [];
  let chapters: LocalChapterRecord[] = [];
  let totalPages = jobRow.job.totalPages || 1;
  let errorMessage: string | null = null;

  try {
    if (jobRow.job.fileType === 'PDF') {
      const res = await extractPdfLocally(buffer);
      pages = res.pages;
      chapters = res.chapters;
      totalPages = res.totalPages;
    } else if (jobRow.job.fileType === 'TXT') {
      const res = extractTxtLocally(buffer);
      pages = res.pages;
      chapters = res.chapters;
      totalPages = pages.length;
    } else if (jobRow.job.fileType === 'DOCX') {
      const res = await extractDocxLocally(buffer);
      pages = res.pages;
      chapters = res.chapters;
      totalPages = pages.length;
    } else if (jobRow.job.fileType === 'PPTX') {
      const res = await extractPptxLocally(buffer);
      pages = res.pages;
      chapters = res.chapters;
      totalPages = pages.length;
    } else {
      const existing = await getLocalDocumentStructure(uid, docId);
      pages = existing?.pages ?? [];
      chapters = existing?.chapters ?? [];
    }
  } catch (err) {
    errorMessage = err instanceof Error ? err.message : 'Gagal mengekstrak ulang dokumen.';
  }

  const chunks = buildChunks(docId, jobRow.job.title, pages, chapters);
  const updated: ServerDocumentJob = {
    ...jobRow.job,
    processingStatus: 'completed',
    totalPages,
    processedPages: pages.length,
    lastProcessedPage: pages.length,
    progressPercent: 100,
    totalChunks: chunks.length,
    chapterCount: chapters.length,
    errorMessage,
    updatedAt: new Date().toISOString(),
    completedAt: new Date().toISOString(),
  };

  await Promise.all([
    idbPut<StoredJobRow>(STORE_JOBS, { ...jobRow, job: updated }),
    idbPut<StoredStructureRow>(STORE_STRUCTURES, { key, uid, docId, pages, chapters, chunks }),
  ]);

  return updated;
}
