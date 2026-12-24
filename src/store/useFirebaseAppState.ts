import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { auth } from '../lib/firebase';
import {
  deleteServerDocument,
  fetchDocumentChapters,
  fetchDocumentChunks,
  fetchDocumentPages,
  fetchDocumentStatus,
  fetchServerDocuments,
  patchServerDocument,
  retryServerDocument,
  validateDocumentOnServer,
  validateProfileOnServer,
  validateQuizResultOnServer,
  verifyBackendSession,
  type ServerDocumentJob,
} from '../lib/apiClient';
import { getLocalDocumentStructure } from '../lib/localDocStore';
import {
  appendChatMessages,
  clearAllHistory,
  createConversationDoc,
  ensureUserAccountDocs,
  loadAllUserData,
  logTutorSessionDoc,
  patchDocumentDoc,
  patchFlashcardMastery,
  patchMindMapNodeDoc,
  removeArabicEntryDoc,
  removeConversationDoc,
  removeDocumentDoc,
  removeFlashcardDoc,
  removeFolderDoc,
  removeMindMapNodes,
  removeStudyNoteDoc,
  saveAiAnalysisSnapshot,
  saveAnalysisDoc,
  saveArabicEntryDoc,
  saveDocumentDoc,
  saveFlashcardDoc,
  saveFolderDoc,
  saveMindMapNodeDoc,
  saveQuizQuestionDoc,
  saveQuizResultDoc,
  saveSettingsAndProfile,
  saveStudyNoteDoc,
  syncExtractedStructureToFirestore,
  writeHistory,
} from '../lib/firestoreService';
import type {
  ActivityRecord,
  ActivityType,
  AppState,
  ArabicStudyEntry,
  ChatThread,
  DocumentAnalysis,
  FlashcardItem,
  FullAiAnalysis,
  MindMapNode,
  QuizAttempt,
  QuizQuestion,
  StudyDocument,
  SummaryNote,
  UserSettings,
} from '../types';

export function createId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

const EMPTY_STATE: AppState = {
  documents: [],
  folders: [],
  summaries: [],
  chatThreads: [],
  arabicEntries: [],
  mindMapNodes: [],
  flashcards: [],
  questions: [],
  quizAttempts: [],
  activities: [],
  settings: {
    name: 'Penuntut Ilmu',
    role: 'Mahasiswa & Pembelajar Mandiri',
    email: '',
    bio: '',
    language: 'id',
    theme: 'dark',
    dailyGoalMinutes: 45,
    notifications: {
      studyReminder: true,
      weeklySummary: true,
      soundEffects: false,
    },
  },
};

export function useFirebaseAppState() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [dataLoading, setDataLoading] = useState(false);
  const [studyMaterialCount, setStudyMaterialCount] = useState(0);
  const [state, setState] = useState<AppState>(EMPTY_STATE);

  // Sync dark/light class & html lang attribute
  useEffect(() => {
    const root = document.documentElement;
    if (state.settings.theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    root.lang = state.settings.language;
  }, [state.settings.theme, state.settings.language]);

  const hydrateForUser = useCallback(async (activeUser: User) => {
    setDataLoading(true);
    try {
      // Verify ID token on Express backend middleware
      await verifyBackendSession().catch((err) => {
        console.warn('Backend session verify warning:', err);
      });
      await ensureUserAccountDocs(activeUser);
      const loaded = await loadAllUserData(activeUser.uid);
      // Merge live server / local IndexedDB status & any local-only documents into hydrated documents
      let mergedDocs = loaded.documents;
      try {
        const srv = await fetchServerDocuments();
        const srvMap = new Map(srv.documents.map((j) => [j.docId, j]));
        const firestoreIds = new Set(loaded.documents.map((d) => d.id));
        mergedDocs = loaded.documents.map((d) => {
          const j = srvMap.get(d.id);
          if (!j) return d;
          return {
            ...d,
            processingStatus: j.processingStatus,
            ocrStatus: j.ocrStatus,
            totalPages: j.totalPages,
            processedPages: j.processedPages,
            progressPercent: j.progressPercent,
            totalChunks: j.totalChunks,
            chapterCount: j.chapterCount,
            ocrPagesCount: j.ocrPagesCount,
            errorMessage: j.errorMessage,
            detectedLanguages: j.detectedLanguages,
            hasArabic: j.hasArabic,
            previewText: d.previewText || j.previewText || undefined,
          };
        });
        for (const j of srv.documents) {
          if (!firestoreIds.has(j.docId) && j.storageKey.startsWith('local:')) {
            mergedDocs.unshift({
              id: j.docId,
              title: j.title,
              fileName: j.fileName,
              fileType: j.fileType,
              fileSizeBytes: j.fileSizeBytes,
              category: j.category as StudyDocument['category'],
              folderId: j.folderId,
              uploadedAt: j.createdAt,
              progress: 0,
              analysisStatus: 'belum_dianalisis',
              processingStatus: j.processingStatus,
              ocrStatus: j.ocrStatus,
              totalPages: j.totalPages,
              processedPages: j.processedPages,
              progressPercent: j.progressPercent,
              totalChunks: j.totalChunks,
              chapterCount: j.chapterCount,
              ocrPagesCount: j.ocrPagesCount,
              errorMessage: j.errorMessage,
              detectedLanguages: j.detectedLanguages,
              hasArabic: j.hasArabic,
              previewText: j.previewText || undefined,
              storageKey: j.storageKey,
              mimeType: j.mimeType,
              sha256: j.sha256,
              isSample: false,
            });
          }
        }
      } catch {
        // Keep Firestore metadata when server job directory is empty
      }

      setStudyMaterialCount(loaded.studyMaterialCount);
      setState({
        documents: mergedDocs,
        folders: loaded.folders,
        summaries: loaded.summaries,
        chatThreads: loaded.chatThreads,
        arabicEntries: loaded.arabicEntries,
        mindMapNodes: loaded.mindMapNodes,
        flashcards: loaded.flashcards,
        questions: loaded.questions,
        quizAttempts: loaded.quizAttempts,
        activities: loaded.activities,
        settings: loaded.settings,
      });
    } catch (err) {
      console.error('Hydrate user data error:', err);
    } finally {
      setDataLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (current) => {
      setUser(current);
      setAuthReady(true);
      if (current) {
        void hydrateForUser(current);
      } else {
        setState(EMPTY_STATE);
        setStudyMaterialCount(0);
      }
    });
    return unsubscribe;
  }, [hydrateForUser]);

  const refreshUser = useCallback(async () => {
    if (!auth.currentUser) return;
    await auth.currentUser.reload();
    const fresh = auth.currentUser;
    setUser(fresh);
    await hydrateForUser(fresh);
  }, [hydrateForUser]);

  const pushActivity = useCallback(
    async (type: ActivityType, title: string, description: string) => {
      if (!user || !user.emailVerified) return;
      const rec: ActivityRecord = {
        id: createId('act'),
        type,
        title,
        description,
        timestamp: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        activities: [rec, ...prev.activities].slice(0, 120),
      }));
      await writeHistory(user.uid, rec.id, type, title, description);
    },
    [user]
  );

  // Poll active background extraction / OCR jobs and sync completed structure to Firestore
  useEffect(() => {
    if (!user || !user.emailVerified) return;
    const activeDocs = state.documents.filter((d) =>
      d.processingStatus &&
      ['waiting', 'uploading', 'processing', 'extracting', 'ocr_processing'].includes(
        d.processingStatus
      )
    );
    if (activeDocs.length === 0) return;

    let cancelled = false;
    const timer = window.setInterval(async () => {
      if (cancelled) return;
      for (const d of activeDocs) {
        try {
          const { document: job } = await fetchDocumentStatus(d.id);
          if (cancelled) return;

          setState((prev) => ({
            ...prev,
            documents: prev.documents.map((item) =>
              item.id === d.id
                ? {
                    ...item,
                    processingStatus: job.processingStatus,
                    ocrStatus: job.ocrStatus,
                    totalPages: job.totalPages,
                    processedPages: job.processedPages,
                    progressPercent: job.progressPercent,
                    totalChunks: job.totalChunks,
                    chapterCount: job.chapterCount,
                    ocrPagesCount: job.ocrPagesCount,
                    errorMessage: job.errorMessage,
                    detectedLanguages: job.detectedLanguages,
                    hasArabic: job.hasArabic,
                    previewText: job.previewText || item.previewText,
                  }
                : item
            ),
          }));

          if (job.processingStatus === 'completed' || job.processingStatus === 'failed') {
            await patchDocumentDoc(user.uid, d.id, {
              processingStatus: job.processingStatus,
              ocrStatus: job.ocrStatus,
              totalPages: job.totalPages,
              processedPages: job.processedPages,
              progressPercent: job.progressPercent,
              totalChunks: job.totalChunks,
              errorMessage: job.errorMessage,
              detectedLanguages: job.detectedLanguages,
              hasArabic: job.hasArabic,
              previewText: job.previewText || undefined,
            });

            if (job.processingStatus === 'completed') {
              const [pagesRes, chRes, chkRes] = await Promise.all([
                fetchDocumentPages(d.id, 1, 150),
                fetchDocumentChapters(d.id),
                fetchDocumentChunks(d.id, 0, 100),
              ]);
              await syncExtractedStructureToFirestore(user.uid, d.id, {
                pages: pagesRes.pages,
                chapters: chRes.chapters,
                chunks: chkRes.chunks,
              });
            }
          }
        } catch {
          // Ignore transient polling failure and retry on next tick
        }
      }
    }, 1800);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [user, state.documents]);

  // Documents
  const addDocument = useCallback(
    async (docItem: StudyDocument) => {
      if (!user || !user.emailVerified) return;
      await validateDocumentOnServer({
        title: docItem.title,
        fileName: docItem.fileName,
        fileType: docItem.fileType,
        fileSizeBytes: docItem.fileSizeBytes,
        category: docItem.category,
        folderId: docItem.folderId,
      });
      await saveDocumentDoc(user.uid, docItem);
      setState((prev) => ({ ...prev, documents: [docItem, ...prev.documents] }));
      await pushActivity('upload', `Mengunggah ${docItem.title}`, `${docItem.fileName} (${docItem.fileType})`);
    },
    [user, pushActivity]
  );

  const registerUploadedServerJob = useCallback(
    async (job: ServerDocumentJob) => {
      if (!user || !user.emailVerified) return;
      const docItem: StudyDocument = {
        id: job.docId,
        title: job.title,
        fileName: job.fileName,
        fileType: job.fileType,
        fileSizeBytes: job.fileSizeBytes,
        category: job.category as StudyDocument['category'],
        folderId: job.folderId,
        uploadedAt: job.createdAt,
        progress: 0,
        analysisStatus: 'belum_dianalisis',
        processingStatus: job.processingStatus,
        ocrStatus: job.ocrStatus,
        totalPages: job.totalPages,
        processedPages: job.processedPages,
        progressPercent: job.progressPercent,
        totalChunks: job.totalChunks,
        chapterCount: job.chapterCount,
        ocrPagesCount: job.ocrPagesCount,
        errorMessage: job.errorMessage,
        detectedLanguages: job.detectedLanguages,
        hasArabic: job.hasArabic,
        previewText: job.previewText || undefined,
        storageKey: job.storageKey,
        mimeType: job.mimeType,
        sha256: job.sha256,
        isSample: false,
      };
      setState((prev) => ({ ...prev, documents: [docItem, ...prev.documents] }));
      await saveDocumentDoc(user.uid, docItem).catch(() => {});

      if (job.storageKey.startsWith('local:') && job.processingStatus === 'completed') {
        const localStruct = await getLocalDocumentStructure(user.uid, job.docId);
        if (localStruct && localStruct.pages.length > 0) {
          await syncExtractedStructureToFirestore(user.uid, job.docId, localStruct).catch(() => {});
        }
      }

      await pushActivity(
        'upload',
        `Mengunggah ${docItem.title}`,
        job.storageKey.startsWith('local:')
          ? `${docItem.fileName} (${docItem.fileType}) — tersimpan di browser & siap dibaca.`
          : `${docItem.fileName} (${docItem.fileType}) — diproses mesin pembaca.`
      );
    },
    [user, pushActivity]
  );

  const retryDocumentProcessing = useCallback(
    async (docId: string, forceOcr = false) => {
      if (!user || !user.emailVerified) return;
      const { document: job } = await retryServerDocument(docId, forceOcr);
      setState((prev) => ({
        ...prev,
        documents: prev.documents.map((d) =>
          d.id === docId
            ? {
                ...d,
                processingStatus: job.processingStatus,
                ocrStatus: job.ocrStatus,
                totalPages: job.totalPages,
                processedPages: job.processedPages,
                progressPercent: job.progressPercent,
                totalChunks: job.totalChunks,
                chapterCount: job.chapterCount,
                errorMessage: job.errorMessage,
              }
            : d
        ),
      }));
      await patchDocumentDoc(user.uid, docId, {
        processingStatus: job.processingStatus,
        ocrStatus: job.ocrStatus,
        totalPages: job.totalPages,
        processedPages: job.processedPages,
        progressPercent: job.progressPercent,
        totalChunks: job.totalChunks,
        errorMessage: job.errorMessage,
      }).catch(() => {});
      if (job.storageKey.startsWith('local:') && job.processingStatus === 'completed') {
        const localStruct = await getLocalDocumentStructure(user.uid, docId);
        if (localStruct && localStruct.pages.length > 0) {
          await syncExtractedStructureToFirestore(user.uid, docId, localStruct).catch(() => {});
        }
      }
    },
    [user]
  );

  const updateDocument = useCallback(
    async (id: string, patch: Partial<StudyDocument>) => {
      if (!user || !user.emailVerified) return;
      setState((prev) => ({
        ...prev,
        documents: prev.documents.map((d) => (d.id === id ? { ...d, ...patch } : d)),
      }));
      await patchDocumentDoc(user.uid, id, {
        title: patch.title,
        category: patch.category,
        folderId: patch.folderId,
        progress: patch.progress,
        analysisStatus: patch.analysisStatus,
        touchOpened: Boolean(patch.lastOpenedAt),
      });
      if (patch.title !== undefined || patch.category !== undefined || patch.folderId !== undefined) {
        await patchServerDocument(id, {
          title: patch.title,
          category: patch.category,
          folderId: patch.folderId,
        }).catch(() => undefined);
      }
    },
    [user]
  );

  const saveDocumentAnalysis = useCallback(
    async (docId: string, analysis: DocumentAnalysis) => {
      if (!user || !user.emailVerified) return;
      await saveAnalysisDoc(user.uid, docId, analysis);
      const target = state.documents.find((d) => d.id === docId);
      setState((prev) => ({
        ...prev,
        documents: prev.documents.map((d) =>
          d.id === docId
            ? { ...d, analysis, analysisStatus: 'catatan_pribadi', lastOpenedAt: new Date().toISOString() }
            : d
        ),
      }));
      await pushActivity('catatan', 'Menyimpan analisis materi', target?.title ?? 'Dokumen');
    },
    [user, state.documents, pushActivity]
  );

  const syncAiAnalysisResult = useCallback(
    async (docId: string, aiAnalysis: FullAiAnalysis) => {
      if (!user || !user.emailVerified || aiAnalysis.status !== 'completed') return;
      const summaryText = aiAnalysis.bookSummary?.overview || '';
      const deepText = aiAnalysis.deepExplanation?.deep || aiAnalysis.deepExplanation?.medium || '';
      const keyPointsList = (aiAnalysis.keyPointExtractor?.keyPoints || []).map(
        (kp) => `${kp.point} [hal. ${kp.pageStart}${kp.pageEnd > kp.pageStart ? `–${kp.pageEnd}` : ''}]`
      );
      const termsList = (aiAnalysis.keyPointExtractor?.definitions || []).map((t) => ({
        term: t.term,
        definition: `${t.definition} [hal. ${t.pageStart}]`,
      }));
      const conclusionText = aiAnalysis.bookSummary?.conclusion || aiAnalysis.studyReport?.conclusion || '';
      const reportJson = JSON.stringify(aiAnalysis);

      await saveAiAnalysisSnapshot(user.uid, docId, {
        summary: summaryText,
        deepAnalysis: deepText,
        keyPoints: keyPointsList,
        importantTerms: termsList,
        conclusion: conclusionText,
        structuredReportJson: reportJson,
      });

      const target = state.documents.find((d) => d.id === docId);
      setState((prev) => ({
        ...prev,
        documents: prev.documents.map((d) =>
          d.id === docId
            ? {
                ...d,
                analysisStatus: 'dianalisis_ai',
                analysis: {
                  summary: summaryText,
                  deepAnalysis: deepText,
                  keyPoints: keyPointsList,
                  importantTerms: termsList,
                  conclusion: conclusionText,
                  updatedAt: aiAnalysis.completedAt || new Date().toISOString(),
                },
              }
            : d
        ),
      }));
      await pushActivity(
        'catatan',
        'Menyelesaikan analisis AI',
        `${target?.title ?? aiAnalysis.documentTitle} (${aiAnalysis.pagesCovered}/${aiAnalysis.totalPages} hal.)`
      );
    },
    [user, state.documents, pushActivity]
  );

  const deleteDocument = useCallback(
    async (id: string) => {
      if (!user || !user.emailVerified) return;
      const target = state.documents.find((d) => d.id === id);
      await Promise.allSettled([removeDocumentDoc(user.uid, id), deleteServerDocument(id)]);
      setState((prev) => ({ ...prev, documents: prev.documents.filter((d) => d.id !== id) }));
      await pushActivity('perpustakaan', 'Menghapus dokumen', target?.title ?? 'Dokumen');
    },
    [user, state.documents, pushActivity]
  );

  // Folders
  const addFolder = useCallback(
    async (name: string) => {
      if (!user || !user.emailVerified) return null;
      const folder = { id: createId('fld'), name: name.trim(), createdAt: new Date().toISOString() };
      await saveFolderDoc(user.uid, folder);
      setState((prev) => ({ ...prev, folders: [...prev.folders, folder] }));
      await pushActivity('perpustakaan', 'Membuat folder baru', folder.name);
      return folder;
    },
    [user, pushActivity]
  );

  const deleteFolder = useCallback(
    async (id: string) => {
      if (!user || !user.emailVerified) return;
      await removeFolderDoc(user.uid, id);
      setState((prev) => ({
        ...prev,
        folders: prev.folders.filter((f) => f.id !== id),
        documents: prev.documents.map((d) => (d.folderId === id ? { ...d, folderId: null } : d)),
      }));
    },
    [user]
  );

  // Summaries (Study Notes)
  const upsertSummary = useCallback(
    async (note: SummaryNote, isNew: boolean) => {
      if (!user || !user.emailVerified) return;
      await saveStudyNoteDoc(user.uid, note, isNew);
      setState((prev) => ({
        ...prev,
        summaries: isNew
          ? [note, ...prev.summaries]
          : prev.summaries.map((s) => (s.id === note.id ? note : s)),
      }));
      if (isNew) setStudyMaterialCount((c) => c + 1);
      await pushActivity(
        'catatan',
        isNew ? 'Menambah ringkasan pelajaran' : 'Memperbarui ringkasan pelajaran',
        note.title
      );
    },
    [user, pushActivity]
  );

  const deleteSummary = useCallback(
    async (id: string) => {
      if (!user || !user.emailVerified) return;
      await removeStudyNoteDoc(user.uid, id);
      setState((prev) => ({ ...prev, summaries: prev.summaries.filter((s) => s.id !== id) }));
      setStudyMaterialCount((c) => Math.max(0, c - 1));
    },
    [user]
  );

  // Chat Threads
  const addChatThread = useCallback(
    async (thread: ChatThread) => {
      if (!user || !user.emailVerified) return;
      await createConversationDoc(user.uid, thread);
      setState((prev) => ({ ...prev, chatThreads: [thread, ...prev.chatThreads] }));
    },
    [user]
  );

  const addMessageToThread = useCallback(
    async (threadId: string, content: string) => {
      if (!user || !user.emailVerified) return;
      const nowIso = new Date().toISOString();
      const userMsg = { id: createId('msg'), role: 'user' as const, content, timestamp: nowIso };
      const noticeMsg = {
        id: createId('msg'),
        role: 'system_notice' as const,
        content:
          'Pertanyaan Anda telah disimpan di database akun Anda. Mesin balasan otomatis AI dijadwalkan aktif pada Tahap 3.',
        timestamp: nowIso,
      };
      const existing = state.chatThreads.find((t) => t.id === threadId);
      const isFirstUserMsg = !existing?.messages.some((m) => m.role === 'user');
      const nextTitle = isFirstUserMsg
        ? content.slice(0, 42) + (content.length > 42 ? '…' : '')
        : existing?.title || 'Diskusi';
      const totalCount = (existing?.messages.length ?? 0) + 2;

      await appendChatMessages(user.uid, threadId, nextTitle, totalCount, userMsg, noticeMsg);
      setState((prev) => ({
        ...prev,
        chatThreads: prev.chatThreads.map((t) =>
          t.id === threadId
            ? { ...t, title: nextTitle, messages: [...t.messages, userMsg, noticeMsg], updatedAt: nowIso }
            : t
        ),
      }));
      await pushActivity('chat', 'Menyimpan pertanyaan di Study Chat', content.slice(0, 64));
    },
    [user, state.chatThreads, pushActivity]
  );

  const deleteChatThread = useCallback(
    async (threadId: string) => {
      if (!user || !user.emailVerified) return;
      await removeConversationDoc(user.uid, threadId);
      setState((prev) => ({
        ...prev,
        chatThreads: prev.chatThreads.filter((t) => t.id !== threadId),
      }));
    },
    [user]
  );

  // Arabic Entries
  const addArabicEntry = useCallback(
    async (entry: ArabicStudyEntry) => {
      if (!user || !user.emailVerified) return;
      await saveArabicEntryDoc(user.uid, entry);
      setState((prev) => ({ ...prev, arabicEntries: [entry, ...prev.arabicEntries] }));
      await pushActivity('arab', 'Menyimpan kajian teks Arab', entry.title);
    },
    [user, pushActivity]
  );

  const deleteArabicEntry = useCallback(
    async (id: string) => {
      if (!user || !user.emailVerified) return;
      await removeArabicEntryDoc(user.uid, id);
      setState((prev) => ({
        ...prev,
        arabicEntries: prev.arabicEntries.filter((e) => e.id !== id),
      }));
    },
    [user]
  );

  // Mind Map
  const addMindMapNode = useCallback(
    async (node: MindMapNode) => {
      if (!user || !user.emailVerified) return;
      await saveMindMapNodeDoc(user.uid, node);
      setState((prev) => ({ ...prev, mindMapNodes: [...prev.mindMapNodes, node] }));
      await pushActivity('mindmap', 'Menambah simpul Mind Map', node.title);
    },
    [user, pushActivity]
  );

  const updateMindMapNode = useCallback(
    async (id: string, patch: Partial<MindMapNode>) => {
      if (!user || !user.emailVerified) return;
      await patchMindMapNodeDoc(user.uid, id, patch);
      setState((prev) => ({
        ...prev,
        mindMapNodes: prev.mindMapNodes.map((n) => (n.id === id ? { ...n, ...patch } : n)),
      }));
    },
    [user]
  );

  const deleteMindMapNode = useCallback(
    async (id: string) => {
      if (!user || !user.emailVerified) return;
      const toRemove = new Set<string>([id]);
      let changed = true;
      while (changed) {
        changed = false;
        for (const node of state.mindMapNodes) {
          if (node.parentId && toRemove.has(node.parentId) && !toRemove.has(node.id)) {
            toRemove.add(node.id);
            changed = true;
          }
        }
      }
      await removeMindMapNodes(user.uid, Array.from(toRemove));
      setState((prev) => ({
        ...prev,
        mindMapNodes: prev.mindMapNodes.filter((n) => !toRemove.has(n.id)),
      }));
    },
    [user, state.mindMapNodes]
  );

  const resetMindMap = useCallback(async () => {
    if (!user || !user.emailVerified) return;
    if (state.mindMapNodes.length > 0) {
      await removeMindMapNodes(user.uid, state.mindMapNodes.map((n) => n.id));
    }
    const rootNode: MindMapNode = {
      id: createId('mm'),
      parentId: null,
      title: 'Konsep Utama',
      description: 'Klik untuk mengubah atau menambah sub-cabang baru.',
      category: 'Pusat',
    };
    await saveMindMapNodeDoc(user.uid, rootNode);
    setState((prev) => ({ ...prev, mindMapNodes: [rootNode] }));
  }, [user, state.mindMapNodes]);

  // Flashcards
  const addFlashcard = useCallback(
    async (card: FlashcardItem) => {
      if (!user || !user.emailVerified) return;
      await saveFlashcardDoc(user.uid, card);
      setState((prev) => ({ ...prev, flashcards: [card, ...prev.flashcards] }));
      await pushActivity('flashcard', 'Menambah Flashcard baru', card.front.slice(0, 60));
    },
    [user, pushActivity]
  );

  const rateFlashcard = useCallback(
    async (id: string, mastery: FlashcardItem['mastery']) => {
      if (!user || !user.emailVerified) return;
      await patchFlashcardMastery(user.uid, id, mastery);
      setState((prev) => ({
        ...prev,
        flashcards: prev.flashcards.map((c) =>
          c.id === id ? { ...c, mastery, lastReviewedAt: new Date().toISOString() } : c
        ),
      }));
    },
    [user]
  );

  const deleteFlashcard = useCallback(
    async (id: string) => {
      if (!user || !user.emailVerified) return;
      await removeFlashcardDoc(user.uid, id);
      setState((prev) => ({ ...prev, flashcards: prev.flashcards.filter((c) => c.id !== id) }));
    },
    [user]
  );

  // Quiz & Exam
  const addQuestion = useCallback(
    async (q: QuizQuestion) => {
      if (!user || !user.emailVerified) return;
      await saveQuizQuestionDoc(user.uid, q);
      setState((prev) => ({ ...prev, questions: [...prev.questions, q] }));
    },
    [user]
  );

  const recordQuizAttempt = useCallback(
    async (attempt: QuizAttempt) => {
      if (!user || !user.emailVerified) return;
      await validateQuizResultOnServer({
        mode: attempt.mode,
        topic: attempt.topic,
        score: attempt.score,
        total: attempt.total,
        durationSeconds: attempt.durationSeconds,
      });
      await saveQuizResultDoc(user.uid, attempt);
      setState((prev) => ({ ...prev, quizAttempts: [attempt, ...prev.quizAttempts] }));
      await pushActivity(
        'quiz',
        `Menyelesaikan ${attempt.mode === 'exam' ? 'Examination' : 'Quiz Cepat'}`,
        `${attempt.topic} — Skor ${attempt.score}/${attempt.total}`
      );
    },
    [user, pushActivity]
  );

  // History
  const clearActivities = useCallback(async () => {
    if (!user || !user.emailVerified) return;
    await clearAllHistory(user.uid, state.activities.map((a) => a.id));
    setState((prev) => ({ ...prev, activities: [] }));
  }, [user, state.activities]);

  // Settings
  const updateSettings = useCallback(
    async (patch: Partial<UserSettings>) => {
      if (!user || !user.emailVerified) return;
      const merged: UserSettings = {
        ...state.settings,
        ...patch,
        notifications: patch.notifications
          ? { ...state.settings.notifications, ...patch.notifications }
          : state.settings.notifications,
      };
      await validateProfileOnServer({
        displayName: merged.name,
        academicRole: merged.role,
        bio: merged.bio,
        dailyGoalMinutes: merged.dailyGoalMinutes,
      });
      setState((prev) => ({ ...prev, settings: merged }));
      await saveSettingsAndProfile(user.uid, merged);
      await pushActivity('pengaturan', 'Memperbarui pengaturan akun', 'Preferensi tersimpan di database.');
    },
    [user, state.settings, pushActivity]
  );

  const recordTutorPreview = useCallback(
    async (lang: 'id' | 'en' | 'ar') => {
      if (!user || !user.emailVerified) return;
      await logTutorSessionDoc(user.uid, createId('tut'), lang);
    },
    [user]
  );

  const logout = useCallback(async () => {
    await signOut(auth);
  }, []);

  return {
    user,
    authReady,
    dataLoading,
    studyMaterialCount,
    state,
    refreshUser,
    logout,
    logActivity: pushActivity,
    addDocument,
    registerUploadedServerJob,
    retryDocumentProcessing,
    updateDocument,
    saveDocumentAnalysis,
    syncAiAnalysisResult,
    deleteDocument,
    addFolder,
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
    recordTutorPreview,
  };
}
