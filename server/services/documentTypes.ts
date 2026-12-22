export type DocumentFileType = 'PDF' | 'DOCX' | 'PPTX' | 'TXT' | 'JPG' | 'PNG';

export type ProcessingStatus =
  | 'waiting'
  | 'uploading'
  | 'processing'
  | 'extracting'
  | 'ocr_processing'
  | 'completed'
  | 'failed';

export type OcrStatus =
  | 'not_needed'
  | 'pending'
  | 'processing'
  | 'completed'
  | 'partial'
  | 'failed';

export type ExtractionMethod =
  | 'pdf_text'
  | 'ocr_gemini'
  | 'docx'
  | 'pptx'
  | 'txt'
  | 'manual';

export interface PageHeading {
  title: string;
  level: 1 | 2 | 3 | 4;
}

export interface ExtractedPageRecord {
  pageNumber: number;
  contentText: string;
  ocrUsed: boolean;
  ocrStatus: OcrStatus;
  hasArabic: boolean;
  direction: 'ltr' | 'rtl';
  unreadableCount: number;
  extractionMethod: ExtractionMethod;
  sectionTitle?: string;
  headings: PageHeading[];
  charCount: number;
  detectedLanguages: string[];
  extractedAt: string;
}

export interface ChapterItem {
  id: string;
  title: string;
  level: 1 | 2 | 3 | 4;
  pageNumber: number;
  orderIndex: number;
}

export interface DocumentChunkRecord {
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

export interface DocumentJobRecord {
  docId: string;
  uid: string;
  title: string;
  fileName: string;
  fileType: DocumentFileType;
  mimeType: string;
  fileSizeBytes: number;
  sha256: string;
  category: string;
  folderId: string | null;
  storageKey: string;
  processingStatus: ProcessingStatus;
  ocrStatus: OcrStatus;
  totalPages: number;
  processedPages: number;
  lastProcessedPage: number;
  progressPercent: number;
  ocrPagesCount: number;
  failedPages: number[];
  totalChunks: number;
  chapterCount: number;
  hasArabic: boolean;
  detectedLanguages: string[];
  forceOcr: boolean;
  errorMessage: string | null;
  previewText: string;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}
