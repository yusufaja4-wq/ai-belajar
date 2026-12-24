import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type {
  ChapterItem,
  DocumentChunkRecord,
  DocumentFileType,
  DocumentJobRecord,
  ExtractedPageRecord,
} from './documentTypes.ts';

const ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

export const IS_SERVERLESS = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
export const UPLOAD_ROOT = IS_SERVERLESS
  ? path.resolve(os.tmpdir(), 'ai-study-master', 'uploads')
  : path.resolve(process.cwd(), '.data', 'uploads');

function assertValidId(value: string, label: string): string {
  if (!value || !ID_PATTERN.test(value)) {
    throw new Error(`${label} tidak valid.`);
  }
  return value;
}

function ensureDir(dirPath: string): void {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true, mode: 0o700 });
  }
}

export function getUserStorageDir(uid: string): string {
  const safeUid = assertValidId(uid, 'Identitas pengguna');
  ensureDir(UPLOAD_ROOT);
  const resolved = path.resolve(UPLOAD_ROOT, safeUid);
  if (!resolved.startsWith(UPLOAD_ROOT + path.sep)) {
    throw new Error('Akses direktori tidak diizinkan.');
  }
  return resolved;
}

export function getDocumentStorageDir(uid: string, docId: string): string {
  const userDir = getUserStorageDir(uid);
  const safeDocId = assertValidId(docId, 'ID dokumen');
  const resolved = path.resolve(userDir, safeDocId);
  if (!resolved.startsWith(userDir + path.sep)) {
    throw new Error('Akses direktori dokumen tidak diizinkan.');
  }
  return resolved;
}

export function resolveSafeFileInDocDir(uid: string, docId: string, fileName: string): string {
  const docDir = getDocumentStorageDir(uid, docId);
  const baseName = path.basename(fileName);
  const resolved = path.resolve(docDir, baseName);
  if (!resolved.startsWith(docDir + path.sep)) {
    throw new Error('Path berkas tidak valid.');
  }
  return resolved;
}

export function sanitizeDisplayFileName(rawName: string): string {
  const normalized = path.basename(rawName || 'dokumen').replace(/[\u0000-\u001f\u007f]/g, '').trim();
  const cleaned = normalized.replace(/[<>:"/\\|?*]+/g, '_');
  return cleaned.slice(0, 220) || 'dokumen';
}

export function extensionForFileType(fileType: DocumentFileType): string {
  switch (fileType) {
    case 'PDF':
      return 'pdf';
    case 'DOCX':
      return 'docx';
    case 'PPTX':
      return 'pptx';
    case 'TXT':
      return 'txt';
    case 'JPG':
      return 'jpg';
    case 'PNG':
      return 'png';
  }
}

export function mimeForFileType(fileType: DocumentFileType): string {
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

export function validateMagicBytes(buffer: Buffer, fileType: DocumentFileType): boolean {
  if (buffer.length === 0) return false;

  if (fileType === 'PDF') {
    // Allow optional leading whitespace/BOM before %PDF-
    const head = buffer.subarray(0, 1024).toString('latin1');
    return head.includes('%PDF-');
  }
  if (fileType === 'PNG') {
    return (
      buffer.length >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  if (fileType === 'JPG') {
    return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (fileType === 'DOCX' || fileType === 'PPTX') {
    // Office Open XML files are ZIP archives starting with PK\x03\x04
    return (
      buffer.length >= 4 &&
      buffer[0] === 0x50 &&
      buffer[1] === 0x4b &&
      (buffer[2] === 0x03 || buffer[2] === 0x05 || buffer[2] === 0x07) &&
      (buffer[3] === 0x04 || buffer[3] === 0x06 || buffer[3] === 0x08)
    );
  }
  if (fileType === 'TXT') {
    // Reject obvious null-byte binary files unless UTF-16 BOM
    const isUtf16 =
      (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) ||
      (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff);
    if (isUtf16) return true;
    const sample = buffer.subarray(0, Math.min(buffer.length, 4096));
    let nulls = 0;
    for (const byte of sample) {
      if (byte === 0) nulls++;
    }
    return nulls === 0;
  }
  return false;
}

export function sha256Hex(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function writeJsonAtomic(filePath: string, data: unknown): void {
  const tmpPath = `${filePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

export function saveOriginalFile(
  uid: string,
  docId: string,
  fileType: DocumentFileType,
  buffer: Buffer
): { filePath: string; storageKey: string; sha256: string } {
  const docDir = getDocumentStorageDir(uid, docId);
  ensureDir(docDir);
  const ext = extensionForFileType(fileType);
  const fileName = `original.${ext}`;
  const filePath = resolveSafeFileInDocDir(uid, docId, fileName);
  fs.writeFileSync(filePath, buffer, { mode: 0o600 });
  return {
    filePath,
    storageKey: `${docId}/${fileName}`,
    sha256: sha256Hex(buffer),
  };
}

export function getOriginalFilePath(uid: string, job: DocumentJobRecord): string | null {
  const ext = extensionForFileType(job.fileType);
  const filePath = resolveSafeFileInDocDir(uid, job.docId, `original.${ext}`);
  return fs.existsSync(filePath) ? filePath : null;
}

export function saveJob(job: DocumentJobRecord): void {
  const docDir = getDocumentStorageDir(job.uid, job.docId);
  ensureDir(docDir);
  const jobPath = resolveSafeFileInDocDir(job.uid, job.docId, 'job.json');
  writeJsonAtomic(jobPath, job);
}

export function loadJob(uid: string, docId: string): DocumentJobRecord | null {
  const jobPath = resolveSafeFileInDocDir(uid, docId, 'job.json');
  if (!fs.existsSync(jobPath)) return null;
  try {
    const raw = fs.readFileSync(jobPath, 'utf8');
    const parsed = JSON.parse(raw) as DocumentJobRecord;
    if (parsed.uid !== uid || parsed.docId !== docId) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function listUserJobs(uid: string): DocumentJobRecord[] {
  const userDir = getUserStorageDir(uid);
  if (!fs.existsSync(userDir)) return [];
  const entries = fs.readdirSync(userDir, { withFileTypes: true });
  const jobs: DocumentJobRecord[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !ID_PATTERN.test(entry.name)) continue;
    const job = loadJob(uid, entry.name);
    if (job) jobs.push(job);
  }
  jobs.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return jobs;
}

export function writeAllPagesMap(uid: string, docId: string, pageMap: Map<number, ExtractedPageRecord>): void {
  const docDir = getDocumentStorageDir(uid, docId);
  ensureDir(docDir);
  const pagesPath = resolveSafeFileInDocDir(uid, docId, 'pages.jsonl');
  const sorted = Array.from(pageMap.values()).sort((a, b) => a.pageNumber - b.pageNumber);
  const lines = sorted.map((p) => JSON.stringify(p)).join('\n');
  const tmpPath = `${pagesPath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, lines ? `${lines}\n` : '', { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, pagesPath);
}

export function readAllPagesMap(uid: string, docId: string): Map<number, ExtractedPageRecord> {
  const pagesPath = resolveSafeFileInDocDir(uid, docId, 'pages.jsonl');
  const map = new Map<number, ExtractedPageRecord>();
  if (!fs.existsSync(pagesPath)) return map;
  const content = fs.readFileSync(pagesPath, 'utf8');
  for (const line of content.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const page = JSON.parse(trimmed) as ExtractedPageRecord;
      if (typeof page.pageNumber === 'number' && page.pageNumber >= 1) {
        map.set(page.pageNumber, page);
      }
    } catch {
      // Skip malformed trailing line
    }
  }
  return map;
}

export function readAllPages(uid: string, docId: string): ExtractedPageRecord[] {
  return Array.from(readAllPagesMap(uid, docId).values()).sort((a, b) => a.pageNumber - b.pageNumber);
}

export function saveChapters(uid: string, docId: string, chapters: ChapterItem[]): void {
  const docDir = getDocumentStorageDir(uid, docId);
  ensureDir(docDir);
  const chaptersPath = resolveSafeFileInDocDir(uid, docId, 'chapters.json');
  writeJsonAtomic(chaptersPath, chapters);
}

export function readChapters(uid: string, docId: string): ChapterItem[] {
  const chaptersPath = resolveSafeFileInDocDir(uid, docId, 'chapters.json');
  if (!fs.existsSync(chaptersPath)) return [];
  try {
    return JSON.parse(fs.readFileSync(chaptersPath, 'utf8')) as ChapterItem[];
  } catch {
    return [];
  }
}

export function saveChunks(uid: string, docId: string, chunks: DocumentChunkRecord[]): void {
  const docDir = getDocumentStorageDir(uid, docId);
  ensureDir(docDir);
  const chunksPath = resolveSafeFileInDocDir(uid, docId, 'chunks.json');
  writeJsonAtomic(chunksPath, chunks);
}

export function readChunks(uid: string, docId: string): DocumentChunkRecord[] {
  const chunksPath = resolveSafeFileInDocDir(uid, docId, 'chunks.json');
  if (!fs.existsSync(chunksPath)) return [];
  try {
    return JSON.parse(fs.readFileSync(chunksPath, 'utf8')) as DocumentChunkRecord[];
  } catch {
    return [];
  }
}

export function deleteDocumentStorage(uid: string, docId: string): boolean {
  const docDir = getDocumentStorageDir(uid, docId);
  if (!fs.existsSync(docDir)) return false;
  fs.rmSync(docDir, { recursive: true, force: true });
  return true;
}

export function createTempWorkDir(prefix: string): string {
  const base = IS_SERVERLESS
    ? path.resolve(os.tmpdir(), 'ai-study-master', 'tmp')
    : path.resolve(process.cwd(), '.data', 'tmp');
  ensureDir(base);
  const dir = path.resolve(base, `${prefix}-${crypto.randomBytes(8).toString('hex')}`);
  if (!dir.startsWith(base + path.sep)) {
    throw new Error('Direktori sementara tidak valid.');
  }
  ensureDir(dir);
  return dir;
}
