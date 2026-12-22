import { loadJob } from './documentStorageService.ts';
import { loadAnalysisRecord, saveAnalysisRecord } from './analysisStorageService.ts';
import type { FullAnalysisRecord } from './analysisTypes.ts';
import { runFullDocumentAnalysis } from './geminiAnalysisService.ts';

const activeJobs = new Map<string, Promise<void>>();

function keyFor(uid: string, docId: string): string {
  return `${uid}:${docId}`;
}

export function isAnalysisJobRunning(uid: string, docId: string): boolean {
  return activeJobs.has(keyFor(uid, docId));
}

export function enqueueAnalysisJob(
  uid: string,
  docId: string,
  options: { forceRestart?: boolean } = {}
): FullAnalysisRecord {
  const job = loadJob(uid, docId);
  if (!job) {
    throw new Error('Dokumen tidak ditemukan pada akun Anda.');
  }
  if (job.processingStatus !== 'completed') {
    throw new Error(
      'Dokumen belum selesai diekstrak oleh mesin pembaca Tahap 3. Tunggu hingga selesai atau klik Retry pada Upload Materi.'
    );
  }

  const jobKey = keyFor(uid, docId);
  const existing = loadAnalysisRecord(uid, docId);

  if (activeJobs.has(jobKey) && existing) {
    return existing;
  }

  const now = new Date().toISOString();
  const initialRecord: FullAnalysisRecord =
    existing && !options.forceRestart && existing.status === 'failed'
      ? {
          ...existing,
          status: 'waiting',
          errorMessage: null,
          currentStep: 'Melanjutkan analisis yang tertunda...',
          updatedAt: now,
        }
      : {
          uid,
          docId,
          documentTitle: job.title,
          status: 'waiting',
          progressPercent: 2,
          currentStep: 'Menyiapkan dokumen dan antrean analisis AI...',
          errorMessage: null,
          batchesCompleted: 0,
          totalBatches: 0,
          pagesCovered: 0,
          totalPages: job.totalPages,
          source: 'ai_gemini',
          model: 'gemini-helium',
          bookSummary: null,
          chapterSummaries: [],
          keyPointExtractor: null,
          deepExplanation: null,
          arabicAnalysis: null,
          studyReport: null,
          externalKnowledgeNote: '',
          createdAt: now,
          updatedAt: now,
          completedAt: null,
        };

  saveAnalysisRecord(initialRecord);

  const task = (async () => {
    try {
      await runFullDocumentAnalysis(initialRecord, { forceRestart: options.forceRestart });
    } catch (err) {
      const latest = loadAnalysisRecord(uid, docId) ?? initialRecord;
      latest.status = 'failed';
      latest.errorMessage =
        err instanceof Error ? err.message : 'Terjadi kesalahan saat menganalisis dokumen dengan AI.';
      latest.currentStep = 'Analisis gagal — klik Analisis Ulang untuk melanjutkan.';
      latest.updatedAt = new Date().toISOString();
      saveAnalysisRecord(latest);
    } finally {
      activeJobs.delete(jobKey);
    }
  })();

  activeJobs.set(jobKey, task);
  return initialRecord;
}
