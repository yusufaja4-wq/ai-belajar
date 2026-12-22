import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import { XMLParser } from 'fast-xml-parser';
import {
  createTempWorkDir,
  getOriginalFilePath,
  readAllPagesMap,
  saveChapters,
  saveChunks,
  saveJob,
  writeAllPagesMap,
} from './documentStorageService.ts';
import type {
  DocumentJobRecord,
  ExtractedPageRecord,
  PageHeading,
} from './documentTypes.ts';
import { isGeminiOcrAvailable, runImageOcrWithGemini } from './geminiOcrService.ts';
import {
  buildChaptersFromPages,
  buildChunksFromPages,
  countUnreadableMarkers,
  detectDirection,
  detectGarbledPdfText,
  detectHeadingsFromText,
  detectLanguages,
  hasArabicText,
  normalizeLineWhitespace,
} from './textStructureService.ts';

const execFileAsync = promisify(execFile);

const GS_BIN = '/usr/bin/gs';
const MAX_ZIP_ENTRIES = 1200;
const MAX_ZIP_UNCOMPRESSED_BYTES = 120 * 1024 * 1024; // 120 MB
const PDF_BATCH_SAVE_SIZE = 5;
const MAX_PDF_PAGES_GUARD = 1500;

interface OutlineItem {
  title: string;
  level: 1 | 2 | 3 | 4;
  pageNumber: number;
}

interface TextItemLike {
  str?: string;
  transform?: number[];
  height?: number;
  width?: number;
  hasEOL?: boolean;
}

function stripHtmlTags(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .trim();
}

async function assertSafeZip(buffer: Buffer): Promise<JSZip> {
  const zip = await JSZip.loadAsync(buffer);
  const files = Object.values(zip.files);
  if (files.length > MAX_ZIP_ENTRIES) {
    throw new Error('Arsip dokumen terlalu besar (terlalu banyak komponen internal).');
  }
  let totalUncompressed = 0;
  for (const entry of files) {
    if (entry.dir) continue;
    const data = entry as unknown as { _data?: { uncompressedSize?: number } };
    const size = Number(data._data?.uncompressedSize ?? 0);
    if (size > 0) totalUncompressed += size;
    if (totalUncompressed > MAX_ZIP_UNCOMPRESSED_BYTES) {
      throw new Error('Ukuran dokumen setelah diekstrak melebihi batas keamanan server.');
    }
  }
  return zip;
}

function buildPageRecord(
  pageNumber: number,
  rawText: string,
  opts: {
    ocrUsed: boolean;
    ocrStatus: ExtractedPageRecord['ocrStatus'];
    extractionMethod: ExtractedPageRecord['extractionMethod'];
    headings?: PageHeading[];
    detectedLanguages?: string[];
    unreadableCount?: number;
  }
): ExtractedPageRecord {
  const contentText = normalizeLineWhitespace(rawText).slice(0, 29000);
  const textHeadings =
    opts.headings && opts.headings.length > 0 ? opts.headings : detectHeadingsFromText(contentText);
  const arabic = hasArabicText(contentText);
  const languages =
    opts.detectedLanguages && opts.detectedLanguages.length > 0
      ? opts.detectedLanguages
      : detectLanguages(contentText);
  const unreadable =
    opts.unreadableCount !== undefined ? opts.unreadableCount : countUnreadableMarkers(contentText);

  return {
    pageNumber,
    contentText,
    ocrUsed: opts.ocrUsed,
    ocrStatus: opts.ocrStatus,
    hasArabic: arabic,
    direction: detectDirection(contentText),
    unreadableCount: unreadable,
    extractionMethod: opts.extractionMethod,
    sectionTitle: textHeadings[0]?.title,
    headings: textHeadings.slice(0, 30),
    charCount: contentText.length,
    detectedLanguages: languages,
    extractedAt: new Date().toISOString(),
  };
}

function updateJobProgress(
  job: DocumentJobRecord,
  pageMap: Map<number, ExtractedPageRecord>,
  patch: Partial<DocumentJobRecord> = {}
): void {
  const pages = Array.from(pageMap.values());
  const allLangs = new Set<string>();
  let anyArabic = false;
  let ocrCount = 0;
  for (const p of pages) {
    if (p.hasArabic) anyArabic = true;
    if (p.ocrUsed) ocrCount++;
    for (const l of p.detectedLanguages) allLangs.add(l);
  }
  const processedPages = pages.length;
  const maxPage = pages.reduce((m, p) => Math.max(m, p.pageNumber), 0);
  const totalPages = patch.totalPages ?? job.totalPages;
  const progressPercent =
    totalPages > 0 ? Math.min(99, Math.round((processedPages / totalPages) * 100)) : job.progressPercent;

  Object.assign(job, patch, {
    processedPages,
    lastProcessedPage: maxPage,
    ocrPagesCount: ocrCount,
    hasArabic: anyArabic,
    detectedLanguages: Array.from(allLangs),
    progressPercent: patch.progressPercent ?? progressPercent,
    previewText:
      job.previewText ||
      (pages[0]?.contentText ? pages[0].contentText.slice(0, 4000) : ''),
    updatedAt: new Date().toISOString(),
  });
  saveJob(job);
}

async function renderPdfPageToPng(pdfPath: string, pageNumber: number, workDir: string): Promise<Buffer> {
  if (!fs.existsSync(GS_BIN)) {
    throw new Error('Utilitas render halaman PDF (Ghostscript) tidak tersedia di server untuk OCR PDF scan.');
  }
  const outputPath = path.resolve(workDir, `page-${pageNumber}.png`);
  if (!outputPath.startsWith(workDir + path.sep)) {
    throw new Error('Path render sementara tidak valid.');
  }
  await execFileAsync(
    GS_BIN,
    [
      '-dSAFER',
      '-dBATCH',
      '-dNOPAUSE',
      '-dQUIET',
      '-sDEVICE=png16m',
      '-r180',
      `-dFirstPage=${pageNumber}`,
      `-dLastPage=${pageNumber}`,
      `-sOutputFile=${outputPath}`,
      pdfPath,
    ],
    { timeout: 45_000, maxBuffer: 1024 * 1024 }
  );
  if (!fs.existsSync(outputPath)) {
    throw new Error(`Gagal merender halaman ${pageNumber} PDF menjadi gambar untuk OCR.`);
  }
  const pngBuffer = fs.readFileSync(outputPath);
  fs.rmSync(outputPath, { force: true });
  return pngBuffer;
}

function reconstructPdfPageTextAndHeadings(items: TextItemLike[]): {
  text: string;
  headings: PageHeading[];
} {
  interface PlacedToken {
    str: string;
    x: number;
    y: number;
    height: number;
  }

  const tokens: PlacedToken[] = [];
  for (const item of items) {
    const str = typeof item.str === 'string' ? item.str : '';
    if (!str.trim()) continue;
    const transform = Array.isArray(item.transform) ? item.transform : [10, 0, 0, 10, 0, 0];
    const x = Number(transform[4] ?? 0);
    const y = Number(transform[5] ?? 0);
    const h = Math.abs(Number(item.height || transform[3] || transform[0] || 10));
    tokens.push({ str, x, y, height: h });
  }

  if (tokens.length === 0) {
    return { text: '', headings: [] };
  }

  // Median font height for heading detection
  const heights = tokens.map((t) => t.height).filter((h) => h > 0).sort((a, b) => a - b);
  const medianHeight = heights[Math.floor(heights.length / 2)] || 10;

  // Group into lines by Y proximity
  tokens.sort((a, b) => b.y - a.y);
  const rows: Array<{ y: number; items: PlacedToken[]; maxH: number }> = [];
  for (const t of tokens) {
    const tol = Math.max(2.5, medianHeight * 0.35);
    const last = rows[rows.length - 1];
    if (last && Math.abs(last.y - t.y) <= tol) {
      last.items.push(t);
      if (t.height > last.maxH) last.maxH = t.height;
    } else {
      rows.push({ y: t.y, items: [t], maxH: t.height });
    }
  }

  const lines: string[] = [];
  const headings: PageHeading[] = [];
  const seenHead = new Set<string>();
  let prevY: number | null = null;

  for (const row of rows) {
    const joinedSample = row.items.map((i) => i.str).join('');
    const isRtlRow = detectDirection(joinedSample) === 'rtl';
    row.items.sort((a, b) => (isRtlRow ? b.x - a.x : a.x - b.x));

    const lineText = row.items
      .map((i) => i.str)
      .join(' ')
      .replace(/\s{2,}/g, ' ')
      .trim();

    if (!lineText) continue;

    if (prevY !== null && prevY - row.y > Math.max(14, medianHeight * 1.65)) {
      lines.push('');
    }
    lines.push(lineText);
    prevY = row.y;

    // Detect visual headings (significantly larger font than body median)
    if (row.maxH >= medianHeight * 1.24 && lineText.length >= 3 && lineText.length <= 120) {
      const key = lineText.toLowerCase();
      if (!seenHead.has(key) && headings.length < 20) {
        seenHead.add(key);
        const level: 1 | 2 | 3 = row.maxH >= medianHeight * 1.55 ? 1 : 2;
        headings.push({ title: lineText, level });
      }
    }
  }

  const text = normalizeLineWhitespace(lines.join('\n'));
  const patternHeadings = detectHeadingsFromText(text);
  for (const h of patternHeadings) {
    if (!seenHead.has(h.title.toLowerCase()) && headings.length < 25) {
      seenHead.add(h.title.toLowerCase());
      headings.push(h);
    }
  }

  return { text, headings };
}

async function extractPdfOutlineSafe(pdfDoc: {
  getOutline: () => Promise<unknown>;
  getDestination: (dest: string) => Promise<unknown>;
  getPageIndex: (ref: unknown) => Promise<number>;
}): Promise<OutlineItem[]> {
  const result: OutlineItem[] = [];
  try {
    const outline = (await pdfDoc.getOutline()) as Array<{
      title?: string;
      dest?: unknown;
      items?: unknown[];
    }> | null;
    if (!Array.isArray(outline)) return result;

    const walk = async (nodes: typeof outline, depth: number) => {
      for (const node of nodes) {
        if (result.length >= 500) break;
        const title = String(node?.title ?? '').trim();
        let pageNumber = 1;
        try {
          let dest = node?.dest;
          if (typeof dest === 'string') {
            dest = await pdfDoc.getDestination(dest);
          }
          if (Array.isArray(dest) && dest[0]) {
            const idx = await pdfDoc.getPageIndex(dest[0]);
            if (typeof idx === 'number' && idx >= 0) pageNumber = idx + 1;
          }
        } catch {
          // Ignore unresolvable outline destination
        }
        if (title) {
          result.push({
            title: title.slice(0, 220),
            level: Math.min(4, Math.max(1, depth)) as 1 | 2 | 3 | 4,
            pageNumber,
          });
        }
        if (Array.isArray(node?.items) && node.items.length > 0 && depth < 4) {
          await walk(node.items as typeof outline, depth + 1);
        }
      }
    };

    await walk(outline, 1);
  } catch {
    // Outline optional
  }
  return result;
}

async function processPdf(
  job: DocumentJobRecord,
  pdfPath: string,
  pageMap: Map<number, ExtractedPageRecord>
): Promise<OutlineItem[]> {
  const pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const rawBuffer = fs.readFileSync(pdfPath);
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(rawBuffer),
    useSystemFonts: true,
    disableFontFace: true,
    verbosity: 0,
  });

  const pdfDoc = await loadingTask.promise;
  const totalPages = Math.min(pdfDoc.numPages, MAX_PDF_PAGES_GUARD);
  if (pdfDoc.numPages > MAX_PDF_PAGES_GUARD) {
    throw new Error(
      `Jumlah halaman PDF (${pdfDoc.numPages}) melebihi batas pemrosesan ${MAX_PDF_PAGES_GUARD} halaman.`
    );
  }

  const outline = await extractPdfOutlineSafe(pdfDoc as unknown as Parameters<typeof extractPdfOutlineSafe>[0]);
  updateJobProgress(job, pageMap, {
    totalPages,
    processingStatus: 'extracting',
    errorMessage: null,
  });

  const workDir = createTempWorkDir(`pdf-${job.docId}`);
  const failedPages: number[] = [];
  let ocrNeededCount = 0;
  let ocrSucceededCount = 0;
  let unsavedCount = 0;

  try {
    for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
      // Resume support: skip already extracted pages unless forceOcr is active and page wasn't OCR'd yet
      const existingPage = pageMap.get(pageNum);
      if (existingPage && (!job.forceOcr || existingPage.ocrUsed)) {
        continue;
      }

      const page = await pdfDoc.getPage(pageNum);
      const textContent = await page.getTextContent();
      const reconstructed = reconstructPdfPageTextAndHeadings(textContent.items as TextItemLike[]);
      const nonSpaceLen = reconstructed.text.replace(/\s+/g, '').length;
      const isLikelyScanned =
        job.forceOcr || nonSpaceLen < 25 || detectGarbledPdfText(reconstructed.text);

      if (isLikelyScanned) {
        ocrNeededCount++;
        updateJobProgress(job, pageMap, {
          processingStatus: 'ocr_processing',
          ocrStatus: 'processing',
        });

        if (!isGeminiOcrAvailable()) {
          failedPages.push(pageNum);
          throw new Error(
            'Halaman PDF terdeteksi sebagai scan/gambar, tetapi layanan OCR server (GEMINI_API_KEY) belum dikonfigurasi.'
          );
        }

        try {
          const pngBuffer = await renderPdfPageToPng(pdfPath, pageNum, workDir);
          const ocrResult = await runImageOcrWithGemini(pngBuffer, 'image/png', pageNum);
          ocrSucceededCount++;
          pageMap.set(
            pageNum,
            buildPageRecord(pageNum, ocrResult.text, {
              ocrUsed: true,
              ocrStatus: ocrResult.unreadableCount > 0 ? 'partial' : 'completed',
              extractionMethod: 'ocr_gemini',
              headings: ocrResult.headings,
              detectedLanguages: ocrResult.detectedLanguages,
              unreadableCount: ocrResult.unreadableCount,
            })
          );
          writeAllPagesMap(job.uid, job.docId, pageMap);
          unsavedCount = 0;
          updateJobProgress(job, pageMap, { failedPages });
        } catch (err) {
          failedPages.push(pageNum);
          // Persist progress before aborting so Retry can resume cleanly
          writeAllPagesMap(job.uid, job.docId, pageMap);
          updateJobProgress(job, pageMap, {
            failedPages,
            ocrStatus: ocrSucceededCount > 0 ? 'partial' : 'failed',
          });
          throw err;
        }
      } else {
        pageMap.set(
          pageNum,
          buildPageRecord(pageNum, reconstructed.text, {
            ocrUsed: false,
            ocrStatus: 'not_needed',
            extractionMethod: 'pdf_text',
            headings: reconstructed.headings,
          })
        );
        unsavedCount++;
        if (unsavedCount >= PDF_BATCH_SAVE_SIZE || pageNum === totalPages) {
          writeAllPagesMap(job.uid, job.docId, pageMap);
          unsavedCount = 0;
          updateJobProgress(job, pageMap, { processingStatus: 'extracting' });
        }
      }

      if (typeof page.cleanup === 'function') {
        page.cleanup();
      }
    }
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
    const destroyable = pdfDoc as unknown as { destroy?: () => Promise<void> };
    if (typeof destroyable.destroy === 'function') {
      await destroyable.destroy().catch(() => undefined);
    } else if (typeof loadingTask.destroy === 'function') {
      await loadingTask.destroy().catch(() => undefined);
    }
  }

  writeAllPagesMap(job.uid, job.docId, pageMap);

  const ocrStatus: DocumentJobRecord['ocrStatus'] =
    ocrNeededCount === 0
      ? 'not_needed'
      : failedPages.length === 0
      ? Array.from(pageMap.values()).some((p) => p.unreadableCount > 0)
        ? 'partial'
        : 'completed'
      : ocrSucceededCount > 0
      ? 'partial'
      : 'failed';

  updateJobProgress(job, pageMap, { ocrStatus, failedPages });
  return outline;
}

async function processDocx(
  job: DocumentJobRecord,
  docxPath: string,
  pageMap: Map<number, ExtractedPageRecord>
): Promise<OutlineItem[]> {
  updateJobProgress(job, pageMap, { processingStatus: 'extracting', errorMessage: null });
  const buffer = fs.readFileSync(docxPath);
  await assertSafeZip(buffer);

  const htmlResult = await mammoth.convertToHtml({ buffer });
  const html = htmlResult.value || '';

  const blockRe = /<(h[1-4]|p|li|tr)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  const blocks: Array<{ text: string; headingLevel?: 1 | 2 | 3 | 4 }> = [];
  let match: RegExpExecArray | null;
  while ((match = blockRe.exec(html)) !== null) {
    const tag = match[1].toLowerCase();
    const text = stripHtmlTags(match[2]);
    if (!text) continue;
    if (tag.startsWith('h')) {
      const level = Math.min(4, Math.max(1, Number(tag.slice(1)))) as 1 | 2 | 3 | 4;
      blocks.push({ text, headingLevel: level });
    } else {
      blocks.push({ text });
    }
  }

  if (blocks.length === 0) {
    const rawResult = await mammoth.extractRawText({ buffer });
    const rawLines = normalizeLineWhitespace(rawResult.value || '')
      .split(/\n{2,}/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const line of rawLines) blocks.push({ text: line });
  }

  if (blocks.length === 0) {
    throw new Error('Dokumen DOCX tidak mengandung teks yang dapat diekstrak.');
  }

  // Group into balanced logical pages (~2200 chars each, breaking neatly on top-level headings)
  const MAX_PAGE_CHARS = 2200;
  const pagesData: Array<{ lines: string[]; headings: PageHeading[] }> = [{ lines: [], headings: [] }];
  let currentLen = 0;

  for (const b of blocks) {
    const cur = pagesData[pagesData.length - 1];
    if (
      cur.lines.length > 0 &&
      (currentLen + b.text.length > MAX_PAGE_CHARS || (b.headingLevel === 1 && currentLen > 450))
    ) {
      pagesData.push({ lines: [], headings: [] });
      currentLen = 0;
    }
    const target = pagesData[pagesData.length - 1];
    target.lines.push(b.text);
    currentLen += b.text.length + 2;
    if (b.headingLevel) {
      target.headings.push({ title: b.text.slice(0, 180), level: b.headingLevel });
    }
  }

  pageMap.clear();
  for (let i = 0; i < pagesData.length; i++) {
    const entry = pagesData[i];
    pageMap.set(
      i + 1,
      buildPageRecord(i + 1, entry.lines.join('\n\n'), {
        ocrUsed: false,
        ocrStatus: 'not_needed',
        extractionMethod: 'docx',
        headings: entry.headings,
      })
    );
  }
  writeAllPagesMap(job.uid, job.docId, pageMap);
  updateJobProgress(job, pageMap, { totalPages: pagesData.length, ocrStatus: 'not_needed' });
  return [];
}

function collectXmlTextNodes(node: unknown, out: string[]): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) collectXmlTextNodes(item, out);
    return;
  }
  const obj = node as Record<string, unknown>;
  for (const [k, v] of Object.entries(obj)) {
    if (k === 'a:t' && (typeof v === 'string' || typeof v === 'number')) {
      const s = String(v).trim();
      if (s) out.push(s);
    } else if (k === 'a:p' && v) {
      const paraTokens: string[] = [];
      collectXmlTextNodes(v, paraTokens);
      if (paraTokens.length > 0) out.push(paraTokens.join(' '));
    } else {
      collectXmlTextNodes(v, out);
    }
  }
}

async function processPptx(
  job: DocumentJobRecord,
  pptxPath: string,
  pageMap: Map<number, ExtractedPageRecord>
): Promise<OutlineItem[]> {
  updateJobProgress(job, pageMap, { processingStatus: 'extracting', errorMessage: null });
  const buffer = fs.readFileSync(pptxPath);
  const zip = await assertSafeZip(buffer);
  const parser = new XMLParser({ ignoreAttributes: false, parseTagValue: false });

  const slideNames = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const na = Number(a.match(/slide(\d+)\.xml$/i)?.[1] ?? 0);
      const nb = Number(b.match(/slide(\d+)\.xml$/i)?.[1] ?? 0);
      return na - nb;
    });

  if (slideNames.length === 0) {
    throw new Error('Berkas PPTX tidak memiliki slide yang dapat dibaca.');
  }

  pageMap.clear();
  for (let i = 0; i < slideNames.length; i++) {
    const xmlStr = await zip.files[slideNames[i]].async('string');
    const parsed = parser.parse(xmlStr);
    const lines: string[] = [];
    collectXmlTextNodes(parsed, lines);

    const slideTitle = lines[0]?.slice(0, 160);
    const slideNum = i + 1;
    const text = normalizeLineWhitespace(lines.join('\n\n'));
    const headings: PageHeading[] = slideTitle
      ? [{ title: `Slide ${slideNum}: ${slideTitle}`, level: 1 }]
      : [];

    pageMap.set(
      slideNum,
      buildPageRecord(slideNum, text || `[Slide ${slideNum} tidak memiliki teks]`, {
        ocrUsed: false,
        ocrStatus: 'not_needed',
        extractionMethod: 'pptx',
        headings,
      })
    );
  }

  writeAllPagesMap(job.uid, job.docId, pageMap);
  updateJobProgress(job, pageMap, { totalPages: slideNames.length, ocrStatus: 'not_needed' });
  return [];
}

function decodeTextBuffer(buffer: Buffer): string {
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return buffer.subarray(2).toString('utf16le');
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    // Convert UTF-16BE to LE
    const body = buffer.subarray(2);
    const swapped = Buffer.alloc(body.length - (body.length % 2));
    for (let i = 0; i < swapped.length; i += 2) {
      swapped[i] = body[i + 1];
      swapped[i + 1] = body[i];
    }
    return swapped.toString('utf16le');
  }
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return buffer.subarray(3).toString('utf8');
  }
  return buffer.toString('utf8');
}

async function processTxt(
  job: DocumentJobRecord,
  txtPath: string,
  pageMap: Map<number, ExtractedPageRecord>
): Promise<OutlineItem[]> {
  updateJobProgress(job, pageMap, { processingStatus: 'extracting', errorMessage: null });
  const raw = decodeTextBuffer(fs.readFileSync(txtPath));
  const normalized = normalizeLineWhitespace(raw);
  if (!normalized) {
    throw new Error('Berkas TXT kosong atau tidak berisi teks yang dapat dibaca.');
  }

  let chunks: string[] = [];
  if (normalized.includes('\f')) {
    chunks = normalized
      .split('\f')
      .map((s) => s.trim())
      .filter(Boolean);
  } else {
    const paragraphs = normalized.split(/\n{2,}/);
    let current = '';
    for (const p of paragraphs) {
      if (current && current.length + p.length + 2 > 2200) {
        chunks.push(current.trim());
        current = p;
      } else {
        current = current ? `${current}\n\n${p}` : p;
      }
    }
    if (current.trim()) chunks.push(current.trim());
  }

  pageMap.clear();
  for (let i = 0; i < chunks.length; i++) {
    pageMap.set(
      i + 1,
      buildPageRecord(i + 1, chunks[i], {
        ocrUsed: false,
        ocrStatus: 'not_needed',
        extractionMethod: 'txt',
      })
    );
  }
  writeAllPagesMap(job.uid, job.docId, pageMap);
  updateJobProgress(job, pageMap, { totalPages: chunks.length, ocrStatus: 'not_needed' });
  return [];
}

async function processImage(
  job: DocumentJobRecord,
  imagePath: string,
  pageMap: Map<number, ExtractedPageRecord>
): Promise<OutlineItem[]> {
  updateJobProgress(job, pageMap, {
    totalPages: 1,
    processingStatus: 'ocr_processing',
    ocrStatus: 'processing',
    errorMessage: null,
  });

  if (!isGeminiOcrAvailable()) {
    throw new Error(
      'Layanan OCR AI belum terkonfigurasi di server. Pastikan GEMINI_API_KEY aktif pada pengaturan Secrets.'
    );
  }

  const buffer = fs.readFileSync(imagePath);
  const mime = job.fileType === 'PNG' ? 'image/png' : 'image/jpeg';
  const result = await runImageOcrWithGemini(buffer, mime, 1);

  pageMap.set(
    1,
    buildPageRecord(1, result.text, {
      ocrUsed: true,
      ocrStatus: result.unreadableCount > 0 ? 'partial' : 'completed',
      extractionMethod: 'ocr_gemini',
      headings: result.headings,
      detectedLanguages: result.detectedLanguages,
      unreadableCount: result.unreadableCount,
    })
  );
  writeAllPagesMap(job.uid, job.docId, pageMap);
  updateJobProgress(job, pageMap, {
    totalPages: 1,
    ocrStatus: result.unreadableCount > 0 ? 'partial' : 'completed',
  });
  return [];
}

export async function runDocumentExtraction(job: DocumentJobRecord): Promise<void> {
  const filePath = getOriginalFilePath(job.uid, job);
  if (!filePath) {
    throw new Error('Berkas asli dokumen tidak ditemukan di penyimpanan server.');
  }

  const pageMap = readAllPagesMap(job.uid, job.docId);
  updateJobProgress(job, pageMap, { processingStatus: 'processing', errorMessage: null });

  let pdfOutline: OutlineItem[] = [];
  if (job.fileType === 'PDF') {
    pdfOutline = await processPdf(job, filePath, pageMap);
  } else if (job.fileType === 'DOCX') {
    pdfOutline = await processDocx(job, filePath, pageMap);
  } else if (job.fileType === 'PPTX') {
    pdfOutline = await processPptx(job, filePath, pageMap);
  } else if (job.fileType === 'TXT') {
    pdfOutline = await processTxt(job, filePath, pageMap);
  } else if (job.fileType === 'JPG' || job.fileType === 'PNG') {
    pdfOutline = await processImage(job, filePath, pageMap);
  } else {
    throw new Error(`Format dokumen ${job.fileType} tidak didukung.`);
  }

  const sortedPages = Array.from(pageMap.values()).sort((a, b) => a.pageNumber - b.pageNumber);
  const chapters = buildChaptersFromPages(sortedPages, pdfOutline);
  const chunks = buildChunksFromPages(job.docId, job.title, sortedPages, chapters);

  saveChapters(job.uid, job.docId, chapters);
  saveChunks(job.uid, job.docId, chunks);

  updateJobProgress(job, pageMap, {
    totalPages: Math.max(job.totalPages, sortedPages.length),
    chapterCount: chapters.length,
    totalChunks: chunks.length,
    progressPercent: 100,
    processingStatus: 'completed',
    errorMessage: null,
    completedAt: new Date().toISOString(),
  });
}
