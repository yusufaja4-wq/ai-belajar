import { useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  Copy,
  FileText,
  GraduationCap,
  RefreshCw,
} from 'lucide-react';
import type { ChatMessage, ChatResponseMode, ChatSourceCitation } from '../../types';

const ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;

const MODE_LABELS: Record<ChatResponseMode, string> = {
  simple: 'Simple',
  academic: 'Academic',
  detailed: 'Detailed',
  teacher: 'Teacher',
  exam: 'Exam Prep',
};

function isPredominantlyArabic(line: string): boolean {
  const letters = line.replace(/[\s\d\p{P}\p{S}]/gu, '');
  if (letters.length === 0) return false;
  const arMatches = letters.match(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/g) ?? [];
  return arMatches.length / letters.length >= 0.45;
}

/**
 * Safely renders inline bold (**text**), inline code (`code`), and citation badges ([S1])
 * using pure React elements (zero dangerouslySetInnerHTML).
 */
function renderInlineTokens(text: string, onClickCitation?: (key: string) => void) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[S\d+\])/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-900 dark:text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="px-1 py-0.5 rounded bg-slate-200/70 dark:bg-white/10 font-mono text-[12px]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (/^\[S\d+\]$/.test(part)) {
      const key = part.slice(1, -1);
      return (
        <button
          key={idx}
          type="button"
          onClick={() => onClickCitation?.(key)}
          className="inline-flex items-center px-1.5 py-0.5 mx-0.5 rounded text-[10px] font-mono font-semibold bg-indigo-100 dark:bg-indigo-500/25 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-200 dark:hover:bg-indigo-500/40 transition-colors align-baseline"
          title={`Lihat sumber ${key}`}
        >
          {key}
        </button>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function RichMessageContent({
  content,
  isUser,
  onClickCitation,
}: {
  content: string;
  isUser: boolean;
  onClickCitation?: (key: string) => void;
}) {
  if (isUser) {
    const dir = isPredominantlyArabic(content) ? 'rtl' : 'ltr';
    return (
      <p
        dir={dir}
        className={`whitespace-pre-wrap leading-relaxed ${
          dir === 'rtl' ? 'font-arabic text-lg leading-loose' : 'text-sm'
        }`}
      >
        {content}
      </p>
    );
  }

  const lines = content.split('\n');
  return (
    <div className="space-y-2 text-sm leading-relaxed text-slate-800 dark:text-zinc-200">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) return <div key={idx} className="h-1" />;

        if (isPredominantlyArabic(line)) {
          return (
            <p
              key={idx}
              dir="rtl"
              className="font-arabic text-xl leading-[2] text-slate-900 dark:text-zinc-50 bg-indigo-50/50 dark:bg-indigo-500/10 border-r-2 border-indigo-500 rounded-lg px-3.5 py-2"
            >
              {line}
            </p>
          );
        }

        if (/^###\s+/.test(line)) {
          return (
            <h4 key={idx} className="text-sm font-semibold text-slate-900 dark:text-white pt-2">
              {renderInlineTokens(line.replace(/^###\s+/, ''), onClickCitation)}
            </h4>
          );
        }

        if (/^##?\s+/.test(line)) {
          return (
            <h3 key={idx} className="text-[15px] font-semibold text-slate-900 dark:text-white pt-2">
              {renderInlineTokens(line.replace(/^##?\s+/, ''), onClickCitation)}
            </h3>
          );
        }

        if (/^[-*•]\s+/.test(line)) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span className="text-indigo-500 mt-0.5 shrink-0">•</span>
              <span className="flex-1 min-w-0">
                {renderInlineTokens(line.replace(/^[-*•]\s+/, ''), onClickCitation)}
              </span>
            </div>
          );
        }

        const numMatch = line.match(/^(\d+)[.)]\s+(.*)$/);
        if (numMatch) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span className="font-mono text-xs text-indigo-600 dark:text-indigo-400 pt-0.5 shrink-0 tabular-nums">
                {numMatch[1]}.
              </span>
              <span className="flex-1 min-w-0">
                {renderInlineTokens(numMatch[2], onClickCitation)}
              </span>
            </div>
          );
        }

        return (
          <p key={idx} className={ARABIC_RE.test(line) ? 'leading-loose' : 'leading-relaxed'}>
            {renderInlineTokens(line, onClickCitation)}
          </p>
        );
      })}
    </div>
  );
}

interface ChatMessageBubbleProps {
  message: ChatMessage;
  isStreaming?: boolean;
  isLastAssistant?: boolean;
  onCopy: (id: string, text: string) => void;
  copiedId: string | null;
  onRegenerate?: () => void;
  onViewSource: (docId: string, pageNumber: number) => void;
}

export function ChatMessageBubble({
  message,
  isStreaming,
  isLastAssistant,
  onCopy,
  copiedId,
  onRegenerate,
  onViewSource,
}: ChatMessageBubbleProps) {
  const [expandedSource, setExpandedSource] = useState<string | null>(null);
  const isUser = message.role === 'user';
  const isNotice = message.role === 'system_notice';

  const sources: ChatSourceCitation[] = message.sources ?? [];

  const handleCitationJump = (key: string) => {
    const match = sources.find((s) => s.citationKey === key);
    if (match) {
      setExpandedSource(match.chunkId);
    }
  };

  if (isNotice) {
    return (
      <div className="flex justify-center">
        <div className="max-w-xl rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/80 dark:bg-white/[0.03] px-4 py-2.5 text-xs text-slate-600 dark:text-zinc-400 text-center">
          {message.content}
        </div>
      </div>
    );
  }

  return (
    <div className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
      <div
        className={`flex gap-3 max-w-[92%] sm:max-w-[85%] ${
          isUser ? 'flex-row-reverse' : 'flex-row'
        }`}
      >
        {!isUser && (
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-violet-600 to-blue-600 flex items-center justify-center text-white shrink-0 mt-0.5">
            <GraduationCap className="w-4 h-4" />
          </div>
        )}

        <div className="min-w-0 flex-1 space-y-2">
          <div
            className={`rounded-2xl px-4 py-3.5 ${
              isUser
                ? 'bg-gradient-to-br from-indigo-600 to-violet-600 text-white'
                : 'bg-white dark:bg-[#141722] border border-slate-200 dark:border-white/[0.08] text-slate-800 dark:text-zinc-200'
            }`}
          >
            {!isUser && message.notFoundInSource && (
              <div className="mb-3 flex items-start gap-2 rounded-lg border border-amber-300/70 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>
                  Jawaban tidak ditemukan langsung di dalam dokumen yang dipilih. AI tidak mengarang isi sumber.
                </span>
              </div>
            )}

            <RichMessageContent
              content={message.content}
              isUser={isUser}
              onClickCitation={handleCitationJump}
            />

            {isStreaming && (
              <span
                className="inline-block w-1.5 h-4 ml-1 align-middle bg-indigo-500 animate-pulse rounded-sm"
                aria-label="Menulis"
              />
            )}

            {/* Footer Metadata & Actions */}
            <div
              className={`flex flex-wrap items-center justify-between gap-3 mt-3 pt-2 border-t text-[11px] ${
                isUser
                  ? 'border-white/15 text-indigo-100'
                  : 'border-slate-200/70 dark:border-white/[0.06] text-slate-500 dark:text-zinc-400'
              }`}
            >
              <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
                <span>{isUser ? 'Anda' : 'AI Professor'}</span>
                {!isUser && message.mode && (
                  <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/[0.06]">
                    {MODE_LABELS[message.mode]}
                  </span>
                )}
                {!isUser && message.retrievalMethod === 'hybrid_vector' && (
                  <span className="text-emerald-600 dark:text-emerald-400">
                    Vector RAG
                  </span>
                )}
                {!isUser && message.retrievalMethod === 'lexical_fallback' && (
                  <span className="text-blue-600 dark:text-blue-400">
                    RAG Sumber
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                {!isUser && isLastAssistant && !isStreaming && onRegenerate && (
                  <button
                    type="button"
                    onClick={onRegenerate}
                    className="inline-flex items-center gap-1 hover:text-indigo-600 dark:hover:text-indigo-300 transition-colors"
                    title="Buat ulang jawaban"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Regenerate</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onCopy(message.id, message.content)}
                  className={`inline-flex items-center gap-1 transition-colors ${
                    isUser
                      ? 'hover:text-white'
                      : 'hover:text-slate-900 dark:hover:text-zinc-100'
                  }`}
                  aria-label="Salin pesan"
                  title="Salin jawaban"
                >
                  {copiedId === message.id ? (
                    <Check className="w-3 h-3" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  <span>{copiedId === message.id ? 'Disalin' : 'Copy'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Verified Document Sources & View Source Buttons */}
          {!isUser && sources.length > 0 && (
            <div className="space-y-1.5 pl-1">
              <p className="text-[11px] font-medium text-slate-500 dark:text-zinc-400 flex items-center gap-1.5">
                <FileText className="w-3 h-3 text-indigo-500" />
                <span>Referensi Sumber Terverifikasi ({sources.length})</span>
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {sources.map((src) => {
                  const isExpanded = expandedSource === src.chunkId;
                  const pageLabel =
                    src.pageStart === src.pageEnd
                      ? `Hal. ${src.pageStart}`
                      : `Hal. ${src.pageStart}–${src.pageEnd}`;
                  return (
                    <div
                      key={src.chunkId}
                      className={`rounded-xl border p-3 text-xs transition-colors ${
                        isExpanded
                          ? 'border-indigo-400 dark:border-indigo-500/60 bg-indigo-50/50 dark:bg-indigo-950/20'
                          : 'border-slate-200 dark:border-white/[0.08] bg-slate-50/70 dark:bg-[#101219]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className="inline-block font-mono text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 mr-1.5">
                            [{src.citationKey}]
                          </span>
                          <span className="font-semibold text-slate-900 dark:text-zinc-100 truncate">
                            {src.documentTitle}
                          </span>
                          <p className="text-[11px] font-mono text-slate-500 dark:text-zinc-400 mt-0.5">
                            {pageLabel}
                            {src.chapterTitle ? ` · ${src.chapterTitle}` : ''}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onViewSource(src.docId, src.pageStart)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[10px] font-medium shrink-0 transition-colors whitespace-nowrap"
                        >
                          <BookOpen className="w-3 h-3" />
                          <span>View Source</span>
                        </button>
                      </div>
                      <p
                        dir={src.hasArabic ? 'rtl' : 'ltr'}
                        className={`mt-2 text-[11px] text-slate-600 dark:text-zinc-400 border-l-2 border-indigo-400/50 pl-2 ${
                          src.hasArabic ? 'font-arabic text-sm leading-relaxed border-l-0 border-r-2 pr-2' : 'line-clamp-3'
                        }`}
                      >
                        “{src.excerpt}”
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
