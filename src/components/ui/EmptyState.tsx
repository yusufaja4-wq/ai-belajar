import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
}

export function EmptyState({ icon: Icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-14 px-6 border border-dashed border-slate-300 dark:border-zinc-800 rounded-xl bg-slate-100/50 dark:bg-[#11131A]/50">
      <div className="w-11 h-11 rounded-lg bg-slate-200/80 dark:bg-zinc-800/80 flex items-center justify-center text-slate-600 dark:text-zinc-400 mb-4">
        <Icon className="w-5 h-5" strokeWidth={1.6} />
      </div>
      <h3 className="text-base font-semibold text-slate-900 dark:text-zinc-100 mb-1.5">
        {title}
      </h3>
      <p className="text-sm text-slate-600 dark:text-zinc-400 max-w-md mb-5 leading-relaxed">
        {description}
      </p>
      {action && <div className="flex items-center gap-3">{action}</div>}
    </div>
  );
}
