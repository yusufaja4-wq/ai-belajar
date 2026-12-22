import { CheckCircle2, Clock, Loader2, AlertTriangle, ScanText } from 'lucide-react';
import type { OcrStatus, ProcessingStatus } from '../../types';

const STATUS_META: Record<
  ProcessingStatus,
  { label: string; className: string; spinning?: boolean }
> = {
  waiting: {
    label: 'Waiting',
    className: 'text-slate-600 dark:text-zinc-400 bg-slate-100 dark:bg-white/[0.06]',
  },
  uploading: {
    label: 'Uploading',
    className: 'text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-500/15',
    spinning: true,
  },
  processing: {
    label: 'Processing',
    className: 'text-violet-700 dark:text-violet-300 bg-violet-50 dark:bg-violet-500/15',
    spinning: true,
  },
  extracting: {
    label: 'Extracting',
    className: 'text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-500/15',
    spinning: true,
  },
  ocr_processing: {
    label: 'OCR Processing',
    className: 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-500/15',
    spinning: true,
  },
  completed: {
    label: 'Completed',
    className: 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-500/15',
  },
  failed: {
    label: 'Failed',
    className: 'text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-500/15',
  },
};

export function DocumentStatusBadge({
  status,
  ocrStatus,
}: {
  status?: ProcessingStatus;
  ocrStatus?: OcrStatus;
}) {
  const effective = status ?? 'completed';
  const meta = STATUS_META[effective] ?? STATUS_META.waiting;

  return (
    <span className="inline-flex items-center gap-1.5 flex-wrap">
      <span
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium whitespace-nowrap ${meta.className}`}
      >
        {meta.spinning ? (
          <Loader2 className="w-3 h-3 animate-spin" />
        ) : effective === 'completed' ? (
          <CheckCircle2 className="w-3 h-3" />
        ) : effective === 'failed' ? (
          <AlertTriangle className="w-3 h-3" />
        ) : (
          <Clock className="w-3 h-3" />
        )}
        <span>{meta.label}</span>
      </span>

      {ocrStatus && ocrStatus !== 'not_needed' && ocrStatus !== 'pending' && (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium whitespace-nowrap text-slate-600 dark:text-zinc-300 bg-slate-100 dark:bg-white/[0.05]">
          <ScanText className="w-3 h-3 text-indigo-500" />
          <span>
            {ocrStatus === 'partial'
              ? 'OCR Sebagian'
              : ocrStatus === 'failed'
              ? 'OCR Gagal'
              : ocrStatus === 'processing'
              ? 'OCR Aktif'
              : 'OCR'}
          </span>
        </span>
      )}
    </span>
  );
}
