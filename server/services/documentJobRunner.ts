import { runDocumentExtraction } from './documentExtractorService.ts';
import { loadJob, saveJob } from './documentStorageService.ts';

const activeJobs = new Set<string>();

function jobKey(uid: string, docId: string): string {
  return `${uid}:${docId}`;
}

export function isJobRunning(uid: string, docId: string): boolean {
  return activeJobs.has(jobKey(uid, docId));
}

export function enqueueDocumentJob(
  uid: string,
  docId: string,
  options: { forceOcr?: boolean } = {}
): void {
  const key = jobKey(uid, docId);
  if (activeJobs.has(key)) return;

  const job = loadJob(uid, docId);
  if (!job) return;

  if (options.forceOcr !== undefined) {
    job.forceOcr = options.forceOcr;
  }
  job.processingStatus = 'waiting';
  job.errorMessage = null;
  job.updatedAt = new Date().toISOString();
  saveJob(job);

  activeJobs.add(key);

  // Fire-and-forget async extraction loop with strict error capture
  setImmediate(async () => {
    try {
      const fresh = loadJob(uid, docId);
      if (!fresh) return;
      await runDocumentExtraction(fresh);
    } catch (err) {
      const latest = loadJob(uid, docId);
      if (latest) {
        const rawMsg = err instanceof Error ? err.message : 'Gagal memproses dokumen.';
        latest.processingStatus = 'failed';
        latest.errorMessage = rawMsg.slice(0, 800);
        latest.updatedAt = new Date().toISOString();
        saveJob(latest);
      }
    } finally {
      activeJobs.delete(key);
    }
  });
}

export async function runDocumentJobSync(
  uid: string,
  docId: string,
  options: { forceOcr?: boolean } = {}
): Promise<void> {
  const key = jobKey(uid, docId);
  if (activeJobs.has(key)) {
    throw new Error('Dokumen sedang diproses. Mohon tunggu.');
  }
  const job = loadJob(uid, docId);
  if (!job) throw new Error('Dokumen tidak ditemukan.');
  if (options.forceOcr !== undefined) job.forceOcr = options.forceOcr;
  saveJob(job);
  activeJobs.add(key);
  try {
    await runDocumentExtraction(job);
  } catch (err) {
    const latest = loadJob(uid, docId);
    if (latest) {
      latest.processingStatus = 'failed';
      latest.errorMessage = (err instanceof Error ? err.message : 'Gagal memproses dokumen.').slice(0, 800);
      latest.updatedAt = new Date().toISOString();
      saveJob(latest);
    }
    throw err;
  } finally {
    activeJobs.delete(key);
  }
}
