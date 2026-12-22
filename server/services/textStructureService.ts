import type {
  ChapterItem,
  DocumentChunkRecord,
  ExtractedPageRecord,
  PageHeading,
} from './documentTypes.ts';

const ARABIC_CHAR_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/g;
const LATIN_CHAR_RE = /[A-Za-zÀ-ÿ]/g;
const UNREADABLE_RE = /\[(?:tidak terbaca|unreadable|illegible|غير مقروء)\]/gi;

const INDONESIAN_STOPWORDS = [
  'yang', 'dan', 'di', 'ke', 'dari', 'ini', 'itu', 'adalah', 'untuk', 'dengan', 'pada',
  'dalam', 'tidak', 'atau', 'sebagai', 'oleh', 'juga', 'dapat', 'bahwa', 'bab', 'halaman',
  'kitab', 'ilmu', 'kata', 'pengertian', 'pembahasan', 'kesimpulan',
];

const ENGLISH_STOPWORDS = [
  'the', 'and', 'of', 'to', 'in', 'is', 'that', 'for', 'with', 'as', 'are', 'this',
  'from', 'or', 'by', 'be', 'chapter', 'section', 'introduction', 'conclusion', 'page',
];

export function hasArabicText(text: string): boolean {
  const matches = text.match(ARABIC_CHAR_RE);
  return Boolean(matches && matches.length >= 3);
}

export function detectDirection(text: string): 'ltr' | 'rtl' {
  const arabicCount = (text.match(ARABIC_CHAR_RE) || []).length;
  const latinCount = (text.match(LATIN_CHAR_RE) || []).length;
  if (arabicCount === 0) return 'ltr';
  return arabicCount >= latinCount * 0.45 ? 'rtl' : 'ltr';
}

export function detectLanguages(text: string): string[] {
  const langs: string[] = [];
  if (hasArabicText(text)) langs.push('ar');

  const lower = ` ${text.toLowerCase().replace(/[^a-zà-ÿ\s]/g, ' ')} `;
  let idHits = 0;
  let enHits = 0;
  for (const w of INDONESIAN_STOPWORDS) {
    if (lower.includes(` ${w} `)) idHits++;
  }
  for (const w of ENGLISH_STOPWORDS) {
    if (lower.includes(` ${w} `)) enHits++;
  }
  if (idHits >= 2) langs.push('id');
  if (enHits >= 2) langs.push('en');
  if (langs.length === 0 && (text.match(LATIN_CHAR_RE) || []).length > 0) {
    langs.push('id');
  }
  return langs;
}

export function countUnreadableMarkers(text: string): number {
  return (text.match(UNREADABLE_RE) || []).length;
}

export function normalizeLineWhitespace(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[\u00A0\u200B\uFEFF]/g, (m) => (m === '\u00A0' ? ' ' : ''))
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function detectGarbledPdfText(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length === 0) return true;
  const replacementCount = (trimmed.match(/\uFFFD/g) || []).length;
  if (replacementCount / trimmed.length > 0.08) return true;
  const controlCount = (trimmed.match(/[\u0000-\u0008\u000B\u000E-\u001F]/g) || []).length;
  if (controlCount / trimmed.length > 0.05) return true;
  return false;
}

const AR_END = '(?=$|\\s|[:؛\\-–—])';
const CHAPTER_PATTERNS: Array<{ re: RegExp; level: 1 | 2 | 3 }> = [
  { re: new RegExp(`^(?:KITAB|كتاب|الكتاب|كِتَابُ)${AR_END}`, 'i'), level: 1 },
  { re: new RegExp(`^(?:BAB|CHAPTER|PART|BAGIAN|بَابُ|باب|الباب|القسم|الفصل|فَصْلٌ|فصل)${AR_END}`, 'i'), level: 1 },
  { re: new RegExp(`^(?:PENDAHULUAN|DAFTAR ISI|KATA PENGANTAR|KESIMPULAN|DAFTAR PUSTAKA|INTRODUCTION|PREFACE|CONCLUSION|REFERENCES|مقدمة|مُقَدِّمَةٌ|فهرس|خاتمة|الخاتمة)${AR_END}`, 'i'), level: 1 },
  { re: new RegExp(`^(?:SUBBAB|SECTION|المبحث|المطلب|الدرس|المسألة|مَسْأَلَةٌ|فائدة)${AR_END}`, 'i'), level: 2 },
  { re: /^(?:[IVXLC]+|\d+)\.\s+[A-Z\u0600-\u06FF].{2,80}$/, level: 2 },
  { re: /^\d+\.\d+(?:\.\d+)?\s+.{2,80}$/, level: 3 },
];

export function detectHeadingsFromText(text: string): PageHeading[] {
  const headings: PageHeading[] = [];
  const seen = new Set<string>();
  const lines = text.split('\n');

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line.length < 3 || line.length > 110) continue;
    if (/[.!؟؛,،]$/.test(line) && line.length > 45) continue;

    for (const pat of CHAPTER_PATTERNS) {
      if (pat.re.test(line)) {
        const key = line.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          headings.push({ title: line.slice(0, 180), level: pat.level });
        }
        break;
      }
    }

    if (headings.length >= 25) break;
  }

  return headings;
}

export function buildChaptersFromPages(
  pages: ExtractedPageRecord[],
  pdfOutline: Array<{ title: string; level: 1 | 2 | 3 | 4; pageNumber: number }> = []
): ChapterItem[] {
  const result: ChapterItem[] = [];
  const seen = new Set<string>();

  const pushUnique = (title: string, level: 1 | 2 | 3 | 4, pageNumber: number) => {
    const cleanTitle = title.replace(/\s+/g, ' ').trim().slice(0, 220);
    if (cleanTitle.length < 2) return;
    const clampedPage = Math.max(1, pageNumber);
    const key = `${clampedPage}:${cleanTitle.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    result.push({
      id: `ch-${result.length + 1}`,
      title: cleanTitle,
      level,
      pageNumber: clampedPage,
      orderIndex: result.length,
    });
  };

  for (const item of pdfOutline) {
    pushUnique(item.title, item.level, item.pageNumber);
  }

  for (const page of pages) {
    for (const h of page.headings) {
      pushUnique(h.title, h.level, page.pageNumber);
    }
  }

  result.sort((a, b) => a.pageNumber - b.pageNumber || a.orderIndex - b.orderIndex);
  return result.slice(0, 1000).map((c, idx) => ({ ...c, id: `ch-${idx + 1}`, orderIndex: idx }));
}

export function buildChunksFromPages(
  documentId: string,
  documentTitle: string,
  pages: ExtractedPageRecord[],
  chapters: ChapterItem[],
  maxChunkChars = 2400
): DocumentChunkRecord[] {
  const chunks: DocumentChunkRecord[] = [];
  if (pages.length === 0) return chunks;

  const sortedChapters = [...chapters].sort(
    (a, b) => a.pageNumber - b.pageNumber || a.orderIndex - b.orderIndex
  );
  const chapterForPage = (pageNum: number): string | undefined => {
    let active: ChapterItem | undefined;
    for (const ch of sortedChapters) {
      if (ch.pageNumber < pageNum) {
        active = ch;
      } else if (ch.pageNumber === pageNum) {
        // On the exact starting page, keep the primary (lowest level number) or first heading
        if (!active || active.pageNumber < pageNum || ch.level < active.level) {
          active = ch;
        }
      } else {
        break;
      }
    }
    return active?.title;
  };

  let buffer = '';
  let pageStart = pages[0].pageNumber;
  let pageEnd = pages[0].pageNumber;

  const flush = () => {
    const content = buffer.trim();
    if (!content) return;
    chunks.push({
      id: `chk-${chunks.length + 1}`,
      documentId,
      documentTitle: documentTitle.slice(0, 200),
      chunkIndex: chunks.length,
      pageStart,
      pageEnd,
      chapterTitle: chapterForPage(pageStart),
      contentText: content.slice(0, 7800),
      hasArabic: hasArabicText(content),
      charCount: Math.min(content.length, 7800),
    });
    buffer = '';
  };

  for (const page of pages) {
    const cleanText = page.contentText.trim();
    if (!cleanText) continue;

    const paragraphs = cleanText.split(/\n{2,}/);
    for (const rawPara of paragraphs) {
      const para = rawPara.trim();
      if (!para) continue;

      if (para.length > maxChunkChars) {
        if (buffer) flush();
        // Hard-split huge single paragraph with small overlap
        let cursor = 0;
        while (cursor < para.length) {
          const slice = para.slice(cursor, cursor + maxChunkChars);
          buffer = slice;
          pageStart = page.pageNumber;
          pageEnd = page.pageNumber;
          flush();
          if (cursor + maxChunkChars >= para.length) break;
          cursor += Math.max(200, maxChunkChars - 180);
        }
        continue;
      }

      if (!buffer) {
        pageStart = page.pageNumber;
        pageEnd = page.pageNumber;
        buffer = para;
      } else if (buffer.length + 2 + para.length <= maxChunkChars) {
        buffer = `${buffer}\n\n${para}`;
        pageEnd = page.pageNumber;
      } else {
        flush();
        pageStart = page.pageNumber;
        pageEnd = page.pageNumber;
        buffer = para;
      }
    }
  }

  flush();
  return chunks;
}
