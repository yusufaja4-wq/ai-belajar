import { useCallback, useEffect, useState } from 'react';
import { INITIAL_STATE } from '../data/initialData';
import type {
  ActivityRecord,
  ActivityType,
  AppState,
  ArabicStudyEntry,
  ChatThread,
  DocumentAnalysis,
  FlashcardItem,
  MindMapNode,
  QuizAttempt,
  QuizQuestion,
  StudyDocument,
  SummaryNote,
  UserSettings,
} from '../types';

const STORAGE_KEY = 'ai_study_master_state_v1';

function loadState(): AppState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return INITIAL_STATE;
    const parsed = JSON.parse(raw) as Partial<AppState>;
    return {
      ...INITIAL_STATE,
      ...parsed,
      settings: {
        ...INITIAL_STATE.settings,
        ...(parsed.settings ?? {}),
        notifications: {
          ...INITIAL_STATE.settings.notifications,
          ...(parsed.settings?.notifications ?? {}),
        },
      },
    };
  } catch {
    return INITIAL_STATE;
  }
}

export function createId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function useAppState() {
  const [state, setState] = useState<AppState>(() => loadState());

  // Persist to localStorage whenever state changes
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota errors cleanly (e.g. very large image previews)
    }
  }, [state]);

  // Sync dark/light class & html lang attribute
  useEffect(() => {
    const root = document.documentElement;
    if (state.settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    root.lang = state.settings.language;
  }, [state.settings.theme, state.settings.language]);

  const appendActivity = useCallback(
    (prev: AppState, type: ActivityType, title: string, description: string): ActivityRecord[] => {
      const next: ActivityRecord = {
        id: createId('act'),
        type,
        title,
        description,
        timestamp: new Date().toISOString(),
      };
      return [next, ...prev.activities].slice(0, 120);
    },
    []
  );

  const logActivity = useCallback(
    (type: ActivityType, title: string, description: string) => {
      setState((prev) => ({
        ...prev,
        activities: appendActivity(prev, type, title, description),
      }));
    },
    [appendActivity]
  );

  // Documents
  const addDocument = useCallback(
    (doc: StudyDocument) => {
      setState((prev) => ({
        ...prev,
        documents: [doc, ...prev.documents],
        activities: appendActivity(
          prev,
          'upload',
          `Mengunggah ${doc.title}`,
          `${doc.fileName} (${doc.fileType}) disimpan di penyimpanan lokal.`
        ),
      }));
    },
    [appendActivity]
  );

  const updateDocument = useCallback(
    (id: string, patch: Partial<StudyDocument>) => {
      setState((prev) => ({
        ...prev,
        documents: prev.documents.map((d) => (d.id === id ? { ...d, ...patch } : d)),
      }));
    },
    []
  );

  const saveDocumentAnalysis = useCallback(
    (docId: string, analysis: DocumentAnalysis) => {
      setState((prev) => {
        const doc = prev.documents.find((d) => d.id === docId);
        return {
          ...prev,
          documents: prev.documents.map((d) =>
            d.id === docId
              ? { ...d, analysis, analysisStatus: 'catatan_pribadi', lastOpenedAt: new Date().toISOString() }
              : d
          ),
          activities: appendActivity(
            prev,
            'catatan',
            `Memperbarui catatan analisis`,
            doc ? doc.title : 'Dokumen belajar'
          ),
        };
      });
    },
    [appendActivity]
  );

  const deleteDocument = useCallback(
    (id: string) => {
      setState((prev) => {
        const target = prev.documents.find((d) => d.id === id);
        return {
          ...prev,
          documents: prev.documents.filter((d) => d.id !== id),
          activities: appendActivity(
            prev,
            'perpustakaan',
            'Menghapus dokumen',
            target ? target.title : 'Dokumen dihapus dari perpustakaan.'
          ),
        };
      });
    },
    [appendActivity]
  );

  // Folders
  const addFolder = useCallback(
    (name: string) => {
      const folder = { id: createId('fld'), name: name.trim(), createdAt: new Date().toISOString() };
      setState((prev) => ({
        ...prev,
        folders: [...prev.folders, folder],
        activities: appendActivity(prev, 'perpustakaan', 'Membuat folder baru', folder.name),
      }));
      return folder;
    },
    [appendActivity]
  );

  const renameFolder = useCallback((id: string, name: string) => {
    setState((prev) => ({
      ...prev,
      folders: prev.folders.map((f) => (f.id === id ? { ...f, name: name.trim() } : f)),
    }));
  }, []);

  const deleteFolder = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      folders: prev.folders.filter((f) => f.id !== id),
      documents: prev.documents.map((d) => (d.folderId === id ? { ...d, folderId: null } : d)),
    }));
  }, []);

  // Summaries
  const upsertSummary = useCallback(
    (note: SummaryNote, isNew: boolean) => {
      setState((prev) => ({
        ...prev,
        summaries: isNew
          ? [note, ...prev.summaries]
          : prev.summaries.map((s) => (s.id === note.id ? note : s)),
        activities: appendActivity(
          prev,
          'catatan',
          isNew ? 'Menambah ringkasan pelajaran' : 'Memperbarui ringkasan pelajaran',
          note.title
        ),
      }));
    },
    [appendActivity]
  );

  const deleteSummary = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      summaries: prev.summaries.filter((s) => s.id !== id),
    }));
  }, []);

  // Chat Threads
  const addChatThread = useCallback((thread: ChatThread) => {
    setState((prev) => ({
      ...prev,
      chatThreads: [thread, ...prev.chatThreads],
    }));
  }, []);

  const addMessageToThread = useCallback(
    (threadId: string, content: string) => {
      const nowIso = new Date().toISOString();
      const userMsg = {
        id: createId('msg'),
        role: 'user' as const,
        content,
        timestamp: nowIso,
      };
      const honestNotice = {
        id: createId('msg'),
        role: 'system_notice' as const,
        content:
          'Pertanyaan Anda telah disimpan di riwayat lokal. Mesin respons AI belum diintegrasikan pada Tahap 1 — jawaban otomatis dari dosen AI akan aktif pada Tahap 2 setelah backend terhubung.',
        timestamp: nowIso,
      };
      setState((prev) => ({
        ...prev,
        chatThreads: prev.chatThreads.map((t) =>
          t.id === threadId
            ? {
                ...t,
                title: t.messages.filter((m) => m.role === 'user').length === 0
                  ? content.slice(0, 42) + (content.length > 42 ? '…' : '')
                  : t.title,
                messages: [...t.messages, userMsg, honestNotice],
                updatedAt: nowIso,
              }
            : t
        ),
        activities: appendActivity(
          prev,
          'chat',
          'Menyimpan pertanyaan di Study Chat',
          content.slice(0, 64) + (content.length > 64 ? '…' : '')
        ),
      }));
    },
    [appendActivity]
  );

  const deleteChatThread = useCallback((threadId: string) => {
    setState((prev) => ({
      ...prev,
      chatThreads: prev.chatThreads.filter((t) => t.id !== threadId),
    }));
  }, []);

  // Arabic Entries
  const addArabicEntry = useCallback(
    (entry: ArabicStudyEntry) => {
      setState((prev) => ({
        ...prev,
        arabicEntries: [entry, ...prev.arabicEntries],
        activities: appendActivity(prev, 'arab', 'Menyimpan catatan teks Arab', entry.title),
      }));
    },
    [appendActivity]
  );

  const deleteArabicEntry = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      arabicEntries: prev.arabicEntries.filter((e) => e.id !== id),
    }));
  }, []);

  // Mind Map
  const addMindMapNode = useCallback(
    (node: MindMapNode) => {
      setState((prev) => ({
        ...prev,
        mindMapNodes: [...prev.mindMapNodes, node],
        activities: appendActivity(prev, 'mindmap', 'Menambah simpul Mind Map', node.title),
      }));
    },
    [appendActivity]
  );

  const updateMindMapNode = useCallback((id: string, patch: Partial<MindMapNode>) => {
    setState((prev) => ({
      ...prev,
      mindMapNodes: prev.mindMapNodes.map((n) => (n.id === id ? { ...n, ...patch } : n)),
    }));
  }, []);

  const deleteMindMapNode = useCallback((id: string) => {
    setState((prev) => {
      const toRemove = new Set<string>([id]);
      let changed = true;
      while (changed) {
        changed = false;
        for (const node of prev.mindMapNodes) {
          if (node.parentId && toRemove.has(node.parentId) && !toRemove.has(node.id)) {
            toRemove.add(node.id);
            changed = true;
          }
        }
      }
      return {
        ...prev,
        mindMapNodes: prev.mindMapNodes.filter((n) => !toRemove.has(n.id)),
      };
    });
  }, []);

  const resetMindMap = useCallback(() => {
    setState((prev) => ({
      ...prev,
      mindMapNodes: INITIAL_STATE.mindMapNodes,
      activities: appendActivity(prev, 'mindmap', 'Mengatur ulang Mind Map', 'Kembali ke peta konsep contoh.'),
    }));
  }, [appendActivity]);

  // Flashcards
  const addFlashcard = useCallback(
    (card: FlashcardItem) => {
      setState((prev) => ({
        ...prev,
        flashcards: [card, ...prev.flashcards],
        activities: appendActivity(prev, 'flashcard', 'Menambah Flashcard baru', card.front.slice(0, 60)),
      }));
    },
    [appendActivity]
  );

  const rateFlashcard = useCallback(
    (id: string, mastery: FlashcardItem['mastery']) => {
      setState((prev) => ({
        ...prev,
        flashcards: prev.flashcards.map((c) =>
          c.id === id ? { ...c, mastery, lastReviewedAt: new Date().toISOString() } : c
        ),
      }));
    },
    []
  );

  const deleteFlashcard = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      flashcards: prev.flashcards.filter((c) => c.id !== id),
    }));
  }, []);

  // Quiz & Exam
  const addQuestion = useCallback((q: QuizQuestion) => {
    setState((prev) => ({
      ...prev,
      questions: [...prev.questions, q],
    }));
  }, []);

  const recordQuizAttempt = useCallback(
    (attempt: QuizAttempt) => {
      setState((prev) => ({
        ...prev,
        quizAttempts: [attempt, ...prev.quizAttempts],
        activities: appendActivity(
          prev,
          'quiz',
          `Menyelesaikan ${attempt.mode === 'exam' ? 'Examination' : 'Quiz Cepat'}`,
          `${attempt.topic} — Skor ${attempt.score}/${attempt.total}`
        ),
      }));
    },
    [appendActivity]
  );

  // History
  const clearActivities = useCallback(() => {
    setState((prev) => ({ ...prev, activities: [] }));
  }, []);

  // Settings
  const updateSettings = useCallback(
    (patch: Partial<UserSettings>) => {
      setState((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          ...patch,
          notifications: patch.notifications
            ? { ...prev.settings.notifications, ...patch.notifications }
            : prev.settings.notifications,
        },
        activities: appendActivity(prev, 'pengaturan', 'Memperbarui pengaturan', 'Preferensi akun lokal disimpan.'),
      }));
    },
    [appendActivity]
  );

  const resetAllData = useCallback(() => {
    window.localStorage.removeItem(STORAGE_KEY);
    setState(INITIAL_STATE);
  }, []);

  return {
    state,
    logActivity,
    addDocument,
    updateDocument,
    saveDocumentAnalysis,
    deleteDocument,
    addFolder,
    renameFolder,
    deleteFolder,
    upsertSummary,
    deleteSummary,
    addChatThread,
    addMessageToThread,
    deleteChatThread,
    addArabicEntry,
    deleteArabicEntry,
    addMindMapNode,
    updateMindMapNode,
    deleteMindMapNode,
    resetMindMap,
    addFlashcard,
    rateFlashcard,
    deleteFlashcard,
    addQuestion,
    recordQuizAttempt,
    clearActivities,
    updateSettings,
    resetAllData,
  };
}
