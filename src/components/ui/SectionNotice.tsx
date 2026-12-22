import { Info } from 'lucide-react';

interface SectionNoticeProps {
  title: string;
  description: string;
}

export function SectionNotice({ title, description }: SectionNoticeProps) {
  return (
    <div
      className="flex items-start gap-3 px-4 py-3 rounded-lg border border-indigo-200/80 dark:border-indigo-500/20 bg-indigo-50/70 dark:bg-indigo-950/20 text-slate-700 dark:text-zinc-300"
      role="status"
    >
      <Info className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" strokeWidth={1.75} />
      <div className="text-xs leading-relaxed">
        <span className="font-semibold text-slate-900 dark:text-zinc-100">{title}</span>
        <span className="mx-1.5 text-slate-400 dark:text-zinc-600" aria-hidden="true">·</span>
        <span>{description}</span>
      </div>
    </div>
  );
}
