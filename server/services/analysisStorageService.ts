import crypto from 'crypto';
import fs from 'fs';
import { resolveSafeFileInDocDir } from './documentStorageService.ts';
import type {
  AnalysisBatchDigest,
  AnalysisInteractionRecord,
  FullAnalysisRecord,
} from './analysisTypes.ts';

function writeJsonAtomic(filePath: string, data: unknown): void {
  const tmpPath = `${filePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

export function saveAnalysisRecord(record: FullAnalysisRecord): void {
  const filePath = resolveSafeFileInDocDir(record.uid, record.docId, 'analysis.json');
  writeJsonAtomic(filePath, record);
}

export function loadAnalysisRecord(uid: string, docId: string): FullAnalysisRecord | null {
  const filePath = resolveSafeFileInDocDir(uid, docId, 'analysis.json');
  if (!fs.existsSync(filePath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as FullAnalysisRecord;
    if (parsed.uid !== uid || parsed.docId !== docId) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveBatchDigests(
  uid: string,
  docId: string,
  digests: AnalysisBatchDigest[]
): void {
  const filePath = resolveSafeFileInDocDir(uid, docId, 'analysis_batches.json');
  writeJsonAtomic(filePath, digests);
}

export function loadBatchDigests(uid: string, docId: string): AnalysisBatchDigest[] {
  const filePath = resolveSafeFileInDocDir(uid, docId, 'analysis_batches.json');
  if (!fs.existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return Array.isArray(parsed) ? (parsed as AnalysisBatchDigest[]) : [];
  } catch {
    return [];
  }
}

export function clearBatchDigests(uid: string, docId: string): void {
  const filePath = resolveSafeFileInDocDir(uid, docId, 'analysis_batches.json');
  if (fs.existsSync(filePath)) {
    fs.rmSync(filePath, { force: true });
  }
}

export function loadInteractions(uid: string, docId: string): AnalysisInteractionRecord[] {
  const filePath = resolveSafeFileInDocDir(uid, docId, 'analysis_interactions.json');
  if (!fs.existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return Array.isArray(parsed) ? (parsed as AnalysisInteractionRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveInteraction(
  uid: string,
  docId: string,
  item: AnalysisInteractionRecord
): AnalysisInteractionRecord[] {
  const filePath = resolveSafeFileInDocDir(uid, docId, 'analysis_interactions.json');
  const existing = loadInteractions(uid, docId);
  const next = [item, ...existing].slice(0, 60);
  writeJsonAtomic(filePath, next);
  return next;
}

export function deleteInteraction(
  uid: string,
  docId: string,
  interactionId: string
): AnalysisInteractionRecord[] {
  const filePath = resolveSafeFileInDocDir(uid, docId, 'analysis_interactions.json');
  const existing = loadInteractions(uid, docId);
  const next = existing.filter((i) => i.id !== interactionId);
  writeJsonAtomic(filePath, next);
  return next;
}
