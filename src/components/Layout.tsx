import { useState, type ReactNode } from 'react';
import {
  LayoutDashboard,
  AudioLines,
  Upload,
  BookOpen,
  FileSearch,
  BookMarked,
  MessageSquareText,
  Languages,
  GitBranch,
  Layers,
  ClipboardCheck,
  Library,
  History,
  Settings,
  Menu,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  Sun,
  Moon,
  GraduationCap,
  LogOut,
  RefreshCcw,
  HelpCircle,
  BarChart3,
  Target,
} from 'lucide-react';
import { NAV_GROUPS, NAV_ITEMS } from '../data/translations';
import type { RouteId, SupportedLanguage, ThemeMode } from '../types';

const ROUTE_ICONS: Record<RouteId, typeof LayoutDashboard> = {
  dashboard: LayoutDashboard,
  tutor: AudioLines,
  upload: Upload,
  reader: BookOpen,
  analysis: FileSearch,
  summary: BookMarked,
  chat: MessageSquareText,
  arabic: Languages,
  mindmap: GitBranch,
  flashcard: Layers,
  review: RefreshCcw,
  quiz: ClipboardCheck,
  questions: HelpCircle,
  stats: BarChart3,
  personal: Target,
  library: Library,
  history: History,
  settings: Settings,
};

interface LayoutProps {
  activeRoute: RouteId;
  onNavigate: (route: RouteId) => void;
  language: SupportedLanguage;
  theme: ThemeMode;
  onToggleTheme: () => void;
  userName: string;
  userRole: string;
  onLogout: () => void;
  children: ReactNode;
}

export function Layout({
  activeRoute,
  onNavigate,
  language,
  theme,
  onToggleTheme,
  userName,
  userRole,
  onLogout,
  children,
}: LayoutProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  const currentItem = NAV_ITEMS.find((n) => n.id === activeRoute) ?? NAV_ITEMS[0];
  const currentGroup = NAV_GROUPS.find((g) => g.id === currentItem.group);

  const handleSelect = (route: RouteId) => {
    onNavigate(route);
    setSidebarOpen(false);
  };

  const renderNavContent = (isCompact: boolean) => (
    <div className="flex flex-col h-full">
      {/* Brand mark */}
      <div
        className={`flex items-center ${
          isCompact ? 'justify-center px-2' : 'justify-between px-5'
        } h-16 border-b border-slate-200/80 dark:border-white/[0.06] shrink-0`}
      >
        <button
          type="button"
          onClick={() => handleSelect('dashboard')}
          className="flex items-center gap-3 text-left group min-w-0"
          aria-label="Kembali ke Dashboard AI STUDY MASTER"
        >
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-violet-600 to-blue-600 flex items-center justify-center text-white shrink-0">
            <GraduationCap className="w-4 h-4" strokeWidth={2} />
          </div>
          {!isCompact && (
            <span className="text-[14px] font-semibold tracking-tight text-slate-900 dark:text-zinc-100 whitespace-nowrap truncate">
              AI STUDY MASTER
            </span>
          )}
        </button>

        {!isCompact && (
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06]"
            aria-label="Tutup menu navigasi"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Navigation groups */}
      <nav
        aria-label="Navigasi utama"
        className="flex-1 overflow-y-auto py-4 px-3 space-y-5"
      >
        {NAV_GROUPS.map((group) => {
          const items = NAV_ITEMS.filter((i) => i.group === group.id);
          return (
            <div key={group.id}>
              {!isCompact && (
                <div className="px-2.5 mb-1.5 text-[11px] font-medium tracking-wide text-slate-500 dark:text-zinc-500">
                  {group.title[language]}
                </div>
              )}
              <div className="space-y-0.5">
                {items.map((item) => {
                  const Icon = ROUTE_ICONS[item.id];
                  const isActive = activeRoute === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelect(item.id)}
                      title={isCompact ? item.label[language] : undefined}
                      className={`w-full flex items-center ${
                        isCompact ? 'justify-center px-2' : 'gap-2.5 px-2.5'
                      } py-2 rounded-lg text-[13px] transition-colors duration-150 ${
                        isActive
                          ? 'bg-indigo-50 text-indigo-700 font-semibold dark:bg-indigo-500/15 dark:text-indigo-200'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-zinc-400 dark:hover:text-zinc-100 dark:hover:bg-white/[0.04]'
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          isActive
                            ? 'text-indigo-600 dark:text-indigo-400'
                            : 'text-slate-500 dark:text-zinc-500'
                        }`}
                        strokeWidth={isActive ? 2 : 1.7}
                      />
                      {!isCompact && (
                        <span className="truncate whitespace-nowrap">
                          {item.label[language]}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      {/* Footer profile */}
      <div className="border-t border-slate-200/80 dark:border-white/[0.06] p-3 shrink-0">
        {!isCompact ? (
          <div className="flex items-center justify-between gap-2 px-2 py-1.5">
            <button
              type="button"
              onClick={() => handleSelect('settings')}
              className="flex items-center gap-2.5 min-w-0 text-left hover:opacity-90 transition-opacity"
            >
              <div className="w-8 h-8 rounded-lg bg-slate-200 dark:bg-zinc-800 flex items-center justify-center text-xs font-semibold text-slate-700 dark:text-zinc-200 shrink-0">
                {userName.slice(0, 2).toUpperCase()}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900 dark:text-zinc-100 truncate">
                  {userName}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-zinc-500 truncate">
                  {userRole}
                </p>
              </div>
            </button>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onLogout}
                className="p-1.5 rounded-md text-slate-400 hover:text-red-500 dark:text-zinc-500 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-white/[0.05] transition-colors shrink-0"
                aria-label="Keluar dari akun"
                title="Keluar"
              >
                <LogOut className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setCollapsed(true)}
                className="hidden lg:inline-flex p-1.5 rounded-md text-slate-400 hover:text-slate-800 dark:text-zinc-500 dark:hover:text-zinc-200 hover:bg-slate-100 dark:hover:bg-white/[0.05] transition-colors shrink-0"
                aria-label="Perkecil sidebar"
                title="Perkecil sidebar"
              >
                <PanelLeftClose className="w-4 h-4" />
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={() => setCollapsed(false)}
              className="p-2 rounded-md text-slate-500 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.05] transition-colors"
              aria-label="Perluas sidebar"
              title="Perluas sidebar"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900 dark:bg-[#09090C] dark:text-[#F4F4F6]">
      {/* Desktop sidebar */}
      <aside
        className={`hidden lg:flex flex-col fixed inset-y-0 left-0 z-30 border-r border-slate-200/80 dark:border-white/[0.06] bg-white dark:bg-[#0D0F15] transition-[width] duration-200 ease-out ${
          collapsed ? 'w-[68px]' : 'w-[252px]'
        }`}
      >
        {renderNavContent(collapsed)}
      </aside>

      {/* Mobile drawer overlay */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
            onClick={() => setSidebarOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-50 w-[264px] max-w-[85vw] h-full bg-white dark:bg-[#0D0F15] border-r border-slate-200 dark:border-white/[0.08]">
            {renderNavContent(false)}
          </aside>
        </div>
      )}

      {/* Main area */}
      <div
        className={`flex-1 flex flex-col min-w-0 transition-[padding] duration-200 ease-out ${
          collapsed ? 'lg:pl-[68px]' : 'lg:pl-[252px]'
        }`}
      >
        {/* Clean workspace top bar */}
        <header className="sticky top-0 z-20 h-16 flex items-center justify-between gap-4 px-4 sm:px-6 lg:px-8 border-b border-slate-200/80 dark:border-white/[0.06] bg-white/85 dark:bg-[#09090C]/85 backdrop-blur-md">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 -ml-1 rounded-lg text-slate-600 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100 hover:bg-slate-100 dark:hover:bg-white/[0.06]"
              aria-label="Buka menu navigasi"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              {currentGroup && (
                <>
                  <span className="hidden sm:inline text-slate-500 dark:text-zinc-500 whitespace-nowrap shrink-0">
                    {currentGroup.title[language]}
                  </span>
                  <span className="hidden sm:inline text-slate-300 dark:text-zinc-700" aria-hidden="true">
                    /
                  </span>
                </>
              )}
              <span className="font-semibold text-slate-900 dark:text-zinc-100 truncate whitespace-nowrap">
                {currentItem.label[language]}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              className="p-2 rounded-lg text-slate-600 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100 hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors"
              aria-label={theme === 'dark' ? 'Beralih ke tema terang' : 'Beralih ke tema gelap'}
              title={theme === 'dark' ? 'Tema Terang' : 'Tema Gelap'}
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            {activeRoute !== 'upload' && (
              <button
                type="button"
                onClick={() => onNavigate('upload')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white transition-colors whitespace-nowrap shrink-0"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Upload Materi</span>
              </button>
            )}
          </div>
        </header>

        {/* Page viewport */}
        <main className="flex-1 w-full max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-8">
          <div key={activeRoute} className="view-enter">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
