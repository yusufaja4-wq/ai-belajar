export type ChatDocScope = 'single' | 'multi' | 'library' | 'general';

export type ChatResponseMode = 'simple' | 'academic' | 'detailed' | 'teacher' | 'exam';

export type SmartChatTool =
  | 'explain'
  | 'summarize'
  | 'examples'
  | 'simpler'
  | 'deeper'
  | 'compare'
  | 'questions'
  | 'references';

export interface ChatSourceCitation {
  citationKey: string; // e.g. "S1", "S2"
  docId: string;
  documentTitle: string;
  chunkId: string;
  pageStart: number;
  pageEnd: number;
  chapterTitle?: string;
  excerpt: string;
  score: number;
  hasArabic: boolean;
}

export interface ChatMessageRecord {
  id: string;
  threadId: string;
  role: 'user' | 'assistant' | 'system_notice';
  content: string;
  mode?: ChatResponseMode;
  smartTool?: SmartChatTool | null;
  documentScope?: ChatDocScope;
  documentIds?: string[];
  sources?: ChatSourceCitation[];
  notFoundInSource?: boolean;
  retrievalMethod?: 'hybrid_vector' | 'lexical_fallback' | 'none';
  model?: string;
  createdAt: string;
}

export interface ChatThreadRecord {
  id: string;
  uid: string;
  title: string;
  scope: ChatDocScope;
  documentIds: string[];
  responseMode: ChatResponseMode;
  messages: ChatMessageRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface ChatThreadSummary {
  id: string;
  title: string;
  scope: ChatDocScope;
  documentIds: string[];
  responseMode: ChatResponseMode;
  messageCount: number;
  userMessageCount: number;
  lastMessagePreview: string;
  createdAt: string;
  updatedAt: string;
}

export interface VectorChunkEntry {
  chunkId: string;
  chunkIndex: number;
  pageStart: number;
  pageEnd: number;
  chapterTitle?: string;
  hasArabic: boolean;
  vector: number[];
}

export interface DocumentVectorIndex {
  docId: string;
  uid: string;
  model: string;
  dimensions: number;
  totalChunks: number;
  indexedChunks: number;
  entries: VectorChunkEntry[];
  updatedAt: string;
}

export interface RetrievedChunkResult {
  citationKey: string;
  docId: string;
  documentTitle: string;
  chunkId: string;
  chunkIndex: number;
  pageStart: number;
  pageEnd: number;
  chapterTitle?: string;
  contentText: string;
  excerpt: string;
  hasArabic: boolean;
  score: number;
  lexicalScore: number;
  semanticScore: number;
}
