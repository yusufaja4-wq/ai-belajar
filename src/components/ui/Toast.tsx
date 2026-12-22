import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

export interface ToastMessage {
  id: number;
  type: 'success' | 'error' | 'info';
  text: string;
}

interface ToastProps {
  toast: ToastMessage | null;
  onDismiss: () => void;
}

export function Toast({ toast, onDismiss }: ToastProps) {
  if (!toast) return null;

  const Icon =
    toast.type === 'success' ? CheckCircle2 : toast.type === 'error' ? AlertCircle : Info;
  const tone =
    toast.type === 'success'
      ? 'border-emerald-300 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
      : toast.type === 'error'
      ? 'border-red-300 dark:border-red-500/30 text-red-700 dark:text-red-300'
      : 'border-indigo-300 dark:border-indigo-500/30 text-indigo-700 dark:text-indigo-300';

  return (
    <div className="fixed bottom-5 right-5 z-50 max-w-sm">
      <div
        role="status"
        className={`flex items-center gap-3 px-4 py-3 rounded-xl bg-white dark:bg-[#161923] border shadow-xl ${tone}`}
      >
        <Icon className="w-4 h-4 shrink-0" />
        <p className="text-xs font-medium text-slate-900 dark:text-zinc-100 leading-snug">
          {toast.text}
        </p>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Tutup pemberitahuan"
          className="p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 transition-colors"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
