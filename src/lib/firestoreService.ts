import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebase';
import type {
  ActivityRecord,
  ActivityType,
  AppState,
  ArabicStudyEntry,
  ChatThread,
  DocumentAnalysis,
  FlashcardItem,
  LibraryFolder,
  MindMapNode,
  QuizAttempt,
  QuizQuestion,
  StudyDocument,
  SummaryNote,
  UserSettings,
} from '../types';

function toIso(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

function clamp(text: string, max: number): string {
  return text.length > max ? text.slice(0, max) : text;
}

export async function ensureUserAccountDocs(user: User): Promise<void> {
  if (!user.emailVerified) return;
  const uid = user.uid;
  const userRef = doc(db, 'users', uid);
  const profileRef = doc(db, 'users', uid, 'private', 'profile');
  const settingsRef = doc(db, 'users', uid, 'settings', 'preferences');
  const displayName = clamp(user.displayName?.trim() || 'Penuntut Ilmu', 120);

  try {
    const existingUser = await getDoc(userRef);
    if (!existingUser.exists()) {
      await setDoc(userRef, {
        uid,
        displayName,
        role: 'student',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
  }

  try {
    const existingProfile = await getDoc(profileRef);
    if (!existingProfile.exists()) {
      await setDoc(profileRef, {
        uid,
        email: clamp(user.email || 'user@aistudymaster.local', 200),
        displayName,
        academicRole: 'Mahasiswa & Pembelajar Mandiri',
        bio: '',
        avatarUrl: user.photoURL ? clamp(user.photoURL, 500) : null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}/private/profile`);
  }

  try {
    const existingSettings = await getDoc(settingsRef);
    if (!existingSettings.exists()) {
      await setDoc(settingsRef, {
        uid,
        language: 'id',
        theme: 'dark',
        dailyGoalMinutes: 45,
        notifyStudyReminder: true,
        notifyWeeklySummary: true,
        notifySoundEffects: false,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}/settings/preferences`);
  }
}

export interface LoadedUserState extends AppState {
  studyMaterialCount: number;
}

export async function loadAllUserData(uid: string): Promise<LoadedUserState> {
  const safeList = async (colName: string, maxDocs = 50) => {
    const path = `users/${uid}/${colName}`;
    try {
      const q = query(collection(db, path), where('uid', '==', uid), limit(maxDocs));
      const snap = await getDocs(q);
      return snap.docs.map((d) => ({ id: d.id, data: d.data() }));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  };

  const [
    profileSnap,
    settingsSnap,
    folderRows,
    docRows,
    analysisRows,
    noteRows,
    materialRows,
    convRows,
    arabicRows,
    mindRows,
    cardRows,
    questionRows,
    resultRows,
    historyRows,
  ] = await Promise.all([
    getDoc(doc(db, 'users', uid, 'private', 'profile')).catch((e) =>
      handleFirestoreError(e, OperationType.GET, `users/${uid}/private/profile`)
    ),
    getDoc(doc(db, 'users', uid, 'settings', 'preferences')).catch((e) =>
      handleFirestoreError(e, OperationType.GET, `users/${uid}/settings/preferences`)
    ),
    safeList('folders', 40),
    safeList('documents', 60),
    safeList('analysisResults', 60),
    safeList('studyNotes', 60),
    safeList('studyMaterials', 60),
    safeList('conversations', 30),
    safeList('arabicEntries', 40),
    safeList('mindMapNodes', 80),
    safeList('flashcards', 100),
    safeList('quizQuestions', 80),
    safeList('quizResults', 60),
    safeList('studyHistory', 80),
  ]);

  const analysisByDoc = new Map<string, DocumentAnalysis>();
  for (const row of analysisRows) {
    const d = row.data;
    analysisByDoc.set(String(d.documentId), {
      summary: String(d.summary ?? ''),
      deepAnalysis: String(d.deepAnalysis ?? ''),
      keyPoints: Array.isArray(d.keyPoints) ? d.keyPoints.map(String) : [],
      importantTerms: Array.isArray(d.importantTerms)
        ? d.importantTerms.map((t: Record<string, unknown>) => ({
            term: String(t?.term ?? ''),
            definition: String(t?.definition ?? ''),
          }))
        : [],
      conclusion: String(d.conclusion ?? ''),
      updatedAt: toIso(d.updatedAt),
    });
  }

  const folders: LibraryFolder[] = folderRows
    .map((r) => ({
      id: r.id,
      name: String(r.data.name ?? ''),
      createdAt: toIso(r.data.createdAt),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const documents: StudyDocument[] = docRows
    .map((r) => ({
      id: r.id,
      title: String(r.data.title ?? ''),
      fileName: String(r.data.fileName ?? ''),
      fileType: r.data.fileType as StudyDocument['fileType'],
      fileSizeBytes: Number(r.data.fileSizeBytes ?? 0),
      category: r.data.category as StudyDocument['category'],
      folderId: typeof r.data.folderId === 'string' ? r.data.folderId : null,
      uploadedAt: toIso(r.data.createdAt),
      lastOpenedAt: r.data.lastOpenedAt ? toIso(r.data.lastOpenedAt) : undefined,
      progress: Number(r.data.progress ?? 0),
      previewText: typeof r.data.previewText === 'string' ? r.data.previewText : undefined,
      analysisStatus: r.data.analysisStatus as StudyDocument['analysisStatus'],
      analysis: analysisByDoc.get(r.id),
      processingStatus: typeof r.data.processingStatus === 'string'
        ? (r.data.processingStatus as StudyDocument['processingStatus'])
        : undefined,
      ocrStatus: typeof r.data.ocrStatus === 'string'
        ? (r.data.ocrStatus as StudyDocument['ocrStatus'])
        : undefined,
      totalPages: typeof r.data.totalPages === 'number' ? r.data.totalPages : undefined,
      processedPages: typeof r.data.processedPages === 'number' ? r.data.processedPages : undefined,
      progressPercent: typeof r.data.progressPercent === 'number' ? r.data.progressPercent : undefined,
      totalChunks: typeof r.data.totalChunks === 'number' ? r.data.totalChunks : undefined,
      errorMessage: typeof r.data.errorMessage === 'string' ? r.data.errorMessage : null,
      detectedLanguages: Array.isArray(r.data.detectedLanguages)
        ? r.data.detectedLanguages.map(String)
        : undefined,
      hasArabic: typeof r.data.hasArabic === 'boolean' ? r.data.hasArabic : undefined,
      storageKey: typeof r.data.storageKey === 'string' ? r.data.storageKey : undefined,
      mimeType: typeof r.data.mimeType === 'string' ? r.data.mimeType : undefined,
      sha256: typeof r.data.sha256 === 'string' ? r.data.sha256 : undefined,
      isSample: false,
    }))
    .sort((a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime());

  const summaries: SummaryNote[] = noteRows
    .map((r) => ({
      id: r.id,
      documentId: typeof r.data.documentId === 'string' ? r.data.documentId : null,
      title: String(r.data.title ?? ''),
      subject: String(r.data.subject ?? ''),
      content: String(r.data.content ?? ''),
      keyTakeaways: Array.isArray(r.data.keyTakeaways)
        ? r.data.keyTakeaways.map(String)
        : [],
      updatedAt: toIso(r.data.updatedAt),
      isSample: false,
    }))
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

  // Load messages for conversations (bounded to latest 15 threads to respect quota)
  const chatThreads: ChatThread[] = await Promise.all(
    convRows.slice(0, 15).map(async (r) => {
      const msgPath = `users/${uid}/conversations/${r.id}/messages`;
      let messages: ChatThread['messages'] = [];
      try {
        const mq = query(collection(db, msgPath), where('uid', '==', uid), limit(50));
        const mSnap = await getDocs(mq);
        messages = mSnap.docs
          .map((m) => ({
            id: m.id,
            role: (m.data().role as 'user' | 'system_notice') || 'user',
            content: String(m.data().content ?? ''),
            timestamp: toIso(m.data().createdAt),
          }))
          .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, msgPath);
      }

      return {
        id: r.id,
        title: String(r.data.title ?? 'Diskusi'),
        documentId: typeof r.data.documentId === 'string' ? r.data.documentId : null,
        messages,
        updatedAt: toIso(r.data.updatedAt),
      };
    })
  );
  chatThreads.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

  const arabicEntries: ArabicStudyEntry[] = arabicRows
    .map((r) => ({
      id: r.id,
      title: String(r.data.title ?? ''),
      source: String(r.data.source ?? ''),
      withHarakat: String(r.data.withHarakat ?? ''),
      withoutHarakat: String(r.data.withoutHarakat ?? ''),
      sentenceTranslation: String(r.data.sentenceTranslation ?? ''),
      paragraphTranslation: String(r.data.paragraphTranslation ?? ''),
      nahwuNotes: String(r.data.nahwuNotes ?? ''),
      sharafNotes: String(r.data.sharafNotes ?? ''),
      irabSummary: String(r.data.irabSummary ?? ''),
      syarahKitab: String(r.data.syarahKitab ?? ''),
      words: Array.isArray(r.data.words) ? (r.data.words as ArabicStudyEntry['words']) : [],
      savedAt: toIso(r.data.createdAt),
      isSample: false,
    }))
    .sort((a, b) => new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime());

  const mindMapNodes: MindMapNode[] = mindRows.map((r) => ({
    id: r.id,
    parentId: typeof r.data.parentId === 'string' ? r.data.parentId : null,
    title: String(r.data.title ?? ''),
    description: String(r.data.description ?? ''),
    category: typeof r.data.category === 'string' ? r.data.category : undefined,
  }));

  const flashcards: FlashcardItem[] = cardRows
    .map((r) => ({
      id: r.id,
      deck: String(r.data.deck ?? 'Umum'),
      front: String(r.data.front ?? ''),
      back: String(r.data.back ?? ''),
      arabicHint: typeof r.data.arabicHint === 'string' ? r.data.arabicHint : undefined,
      mastery: (r.data.mastery as FlashcardItem['mastery']) || 'baru',
      lastReviewedAt: r.data.lastReviewedAt ? toIso(r.data.lastReviewedAt) : undefined,
      isSample: false,
    }));

  const questions: QuizQuestion[] = questionRows.map((r) => ({
    id: r.id,
    mode: r.data.mode as 'quiz' | 'exam',
    topic: String(r.data.topic ?? 'Umum'),
    question: String(r.data.question ?? ''),
    arabicText: typeof r.data.arabicText === 'string' ? r.data.arabicText : undefined,
    options: Array.isArray(r.data.options) ? r.data.options.map(String) : [],
    correctIndex: Number(r.data.correctIndex ?? 0),
    explanation: String(r.data.explanation ?? ''),
    isSample: false,
  }));

  const quizAttempts: QuizAttempt[] = resultRows
    .map((r) => ({
      id: r.id,
      mode: r.data.mode as 'quiz' | 'exam',
      topic: String(r.data.topic ?? ''),
      score: Number(r.data.score ?? 0),
      total: Number(r.data.total ?? 1),
      durationSeconds: Number(r.data.durationSeconds ?? 0),
      completedAt: toIso(r.data.createdAt),
    }))
    .sort((a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime());

  const activities: ActivityRecord[] = historyRows
    .map((r) => ({
      id: r.id,
      type: r.data.type as ActivityType,
      title: String(r.data.title ?? ''),
      description: String(r.data.description ?? ''),
      timestamp: toIso(r.data.createdAt),
    }))
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  const pData = profileSnap.exists() ? profileSnap.data() : {};
  const sData = settingsSnap.exists() ? settingsSnap.data() : {};

  const settings: UserSettings = {
    name: String(pData.displayName ?? 'Penuntut Ilmu'),
    role: String(pData.academicRole ?? 'Mahasiswa & Pembelajar Mandiri'),
    email: String(pData.email ?? ''),
    bio: String(pData.bio ?? ''),
    language: (sData.language as UserSettings['language']) || 'id',
    theme: (sData.theme as UserSettings['theme']) || 'dark',
    dailyGoalMinutes: Number(sData.dailyGoalMinutes ?? 45),
    notifications: {
      studyReminder: Boolean(sData.notifyStudyReminder ?? true),
      weeklySummary: Boolean(sData.notifyWeeklySummary ?? true),
      soundEffects: Boolean(sData.notifySoundEffects ?? false),
    },
  };

  return {
    documents,
    folders,
    summaries,
    chatThreads,
    arabicEntries,
    mindMapNodes,
    flashcards,
    questions,
    quizAttempts,
    activities,
    settings,
    studyMaterialCount: materialRows.length + noteRows.length,
  };
}

// ---- Individual Mutations ----

export async function writeHistory(
  uid: string,
  id: string,
  type: ActivityType | 'auth',
  title: string,
  description: string
) {
  const path = `users/${uid}/studyHistory/${id}`;
  try {
    await setDoc(doc(db, path), {
      uid,
      type,
      title: clamp(title, 200),
      description: clamp(description, 500),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function clearAllHistory(uid: string, ids: string[]) {
  const batch = writeBatch(db);
  for (const id of ids.slice(0, 400)) {
    batch.delete(doc(db, 'users', uid, 'studyHistory', id));
  }
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}/studyHistory`);
  }
}

export async function saveFolderDoc(uid: string, folder: LibraryFolder) {
  const path = `users/${uid}/folders/${folder.id}`;
  try {
    await setDoc(doc(db, path), {
      uid,
      name: clamp(folder.name, 100),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function removeFolderDoc(uid: string, id: string) {
  const path = `users/${uid}/folders/${id}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveDocumentDoc(uid: string, d: StudyDocument) {
  const path = `users/${uid}/documents/${d.id}`;
  const payload: Record<string, unknown> = {
    uid,
    title: clamp(d.title, 200),
    fileName: clamp(d.fileName, 240),
    fileType: d.fileType,
    fileSizeBytes: Math.min(52428800, Math.max(0, Math.round(d.fileSizeBytes))),
    category: d.category,
    folderId: d.folderId ?? null,
    progress: Math.min(100, Math.max(0, Math.round(d.progress))),
    analysisStatus:
      d.analysisStatus === 'dianalisis_ai'
        ? 'dianalisis_ai'
        : d.analysisStatus === 'catatan_pribadi'
        ? 'catatan_pribadi'
        : 'belum_dianalisis',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (d.previewText) payload.previewText = clamp(d.previewText, 12000);
  if (d.processingStatus) payload.processingStatus = d.processingStatus;
  if (d.ocrStatus) payload.ocrStatus = d.ocrStatus;
  if (typeof d.totalPages === 'number') payload.totalPages = Math.min(5000, Math.max(0, Math.round(d.totalPages)));
  if (typeof d.processedPages === 'number') payload.processedPages = Math.min(5000, Math.max(0, Math.round(d.processedPages)));
  if (typeof d.progressPercent === 'number') payload.progressPercent = Math.min(100, Math.max(0, Math.round(d.progressPercent)));
  if (typeof d.totalChunks === 'number') payload.totalChunks = Math.min(15000, Math.max(0, Math.round(d.totalChunks)));
  if (typeof d.errorMessage === 'string') payload.errorMessage = clamp(d.errorMessage, 1000);
  if (typeof d.hasArabic === 'boolean') payload.hasArabic = d.hasArabic;
  if (d.storageKey) payload.storageKey = clamp(d.storageKey, 200);
  if (d.mimeType) payload.mimeType = clamp(d.mimeType, 120);
  if (d.sha256) payload.sha256 = clamp(d.sha256, 80);
  if (Array.isArray(d.detectedLanguages)) payload.detectedLanguages = d.detectedLanguages.slice(0, 10).map((l) => clamp(l, 16));

  try {
    await setDoc(doc(db, path), payload);
    // Sync Learning Progress record
    await setDoc(doc(db, 'users', uid, 'learningProgress', `doc-${d.id}`), {
      uid,
      documentId: d.id,
      moduleType: 'dokumen',
      completionPercent: Math.min(100, Math.max(0, Math.round(d.progress))),
      minutesSpent: 0,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function patchDocumentDoc(
  uid: string,
  id: string,
  patch: Partial<
    Pick<
      StudyDocument,
      | 'title'
      | 'category'
      | 'folderId'
      | 'progress'
      | 'analysisStatus'
      | 'previewText'
      | 'processingStatus'
      | 'ocrStatus'
      | 'totalPages'
      | 'processedPages'
      | 'progressPercent'
      | 'totalChunks'
      | 'errorMessage'
      | 'detectedLanguages'
      | 'hasArabic'
      | 'storageKey'
      | 'mimeType'
      | 'sha256'
    >
  > & {
    touchOpened?: boolean;
  }
) {
  const path = `users/${uid}/documents/${id}`;
  const data: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.title !== undefined) data.title = clamp(patch.title, 200);
  if (patch.category !== undefined) data.category = patch.category;
  if (patch.folderId !== undefined) data.folderId = patch.folderId;
  if (patch.progress !== undefined) data.progress = Math.min(100, Math.max(0, Math.round(patch.progress)));
  if (patch.analysisStatus !== undefined) {
    data.analysisStatus =
      patch.analysisStatus === 'dianalisis_ai'
        ? 'dianalisis_ai'
        : patch.analysisStatus === 'catatan_pribadi'
        ? 'catatan_pribadi'
        : 'belum_dianalisis';
  }
  if (patch.previewText !== undefined) data.previewText = clamp(patch.previewText, 12000);
  if (patch.processingStatus !== undefined) data.processingStatus = patch.processingStatus;
  if (patch.ocrStatus !== undefined) data.ocrStatus = patch.ocrStatus;
  if (patch.totalPages !== undefined) data.totalPages = Math.min(5000, Math.max(0, Math.round(patch.totalPages)));
  if (patch.processedPages !== undefined) data.processedPages = Math.min(5000, Math.max(0, Math.round(patch.processedPages)));
  if (patch.progressPercent !== undefined) data.progressPercent = Math.min(100, Math.max(0, Math.round(patch.progressPercent)));
  if (patch.totalChunks !== undefined) data.totalChunks = Math.min(15000, Math.max(0, Math.round(patch.totalChunks)));
  if (patch.errorMessage !== undefined) data.errorMessage = patch.errorMessage ? clamp(patch.errorMessage, 1000) : null;
  if (patch.hasArabic !== undefined) data.hasArabic = patch.hasArabic;
  if (patch.storageKey !== undefined) data.storageKey = clamp(patch.storageKey, 200);
  if (patch.mimeType !== undefined) data.mimeType = clamp(patch.mimeType, 120);
  if (patch.sha256 !== undefined) data.sha256 = clamp(patch.sha256, 80);
  if (patch.detectedLanguages !== undefined) {
    data.detectedLanguages = patch.detectedLanguages.slice(0, 10).map((l) => clamp(l, 16));
  }
  if (patch.touchOpened) data.lastOpenedAt = serverTimestamp();

  try {
    await updateDoc(doc(db, path), data);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function syncExtractedStructureToFirestore(
  uid: string,
  docId: string,
  payload: {
    pages: Array<{
      pageNumber: number;
      contentText: string;
      ocrUsed: boolean;
      ocrStatus: 'not_needed' | 'pending' | 'processing' | 'completed' | 'partial' | 'failed';
      hasArabic: boolean;
      direction: 'ltr' | 'rtl';
      unreadableCount: number;
      extractionMethod: 'pdf_text' | 'ocr_gemini' | 'docx' | 'pptx' | 'txt' | 'manual';
      sectionTitle?: string;
      headings: Array<{ title: string; level: 1 | 2 | 3 | 4 }>;
      charCount: number;
    }>;
    chapters: Array<{ id: string; title: string; level: 1 | 2 | 3 | 4; pageNumber: number; orderIndex: number }>;
    chunks: Array<{
      id: string;
      documentId: string;
      documentTitle: string;
      chunkIndex: number;
      pageStart: number;
      pageEnd: number;
      chapterTitle?: string;
      contentText: string;
      hasArabic: boolean;
      charCount: number;
    }>;
  }
) {
  // Commit in safe bounded batches (respect Firestore 500 writes/batch & quota)
  const ops: Array<{ ref: ReturnType<typeof doc>; data: Record<string, unknown> }> = [];

  for (const p of payload.pages.slice(0, 150)) {
    ops.push({
      ref: doc(db, 'users', uid, 'documents', docId, 'pages', `page-${p.pageNumber}`),
      data: {
        uid,
        documentId: docId,
        pageNumber: Math.min(5000, Math.max(1, p.pageNumber)),
        contentText: clamp(p.contentText, 29000),
        ocrUsed: Boolean(p.ocrUsed),
        ocrStatus: p.ocrStatus,
        hasArabic: Boolean(p.hasArabic),
        direction: p.direction === 'rtl' ? 'rtl' : 'ltr',
        unreadableCount: Math.min(5000, Math.max(0, Math.round(p.unreadableCount || 0))),
        extractionMethod: p.extractionMethod,
        sectionTitle: p.sectionTitle ? clamp(p.sectionTitle, 240) : null,
        headings: p.headings.slice(0, 30).map((h) => clamp(h.title, 180)),
        charCount: Math.min(50000, Math.max(0, p.contentText.length)),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });
  }

  for (const ch of payload.chapters.slice(0, 100)) {
    const safeId = ch.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80) || `ch-${ch.orderIndex + 1}`;
    ops.push({
      ref: doc(db, 'users', uid, 'documents', docId, 'chapters', safeId),
      data: {
        uid,
        documentId: docId,
        title: clamp(ch.title, 240),
        level: Math.min(4, Math.max(1, ch.level)),
        pageNumber: Math.min(5000, Math.max(1, ch.pageNumber)),
        orderIndex: Math.min(5000, Math.max(0, ch.orderIndex)),
        createdAt: serverTimestamp(),
      },
    });
  }

  for (const ck of payload.chunks.slice(0, 100)) {
    const safeId = ck.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80) || `chk-${ck.chunkIndex + 1}`;
    ops.push({
      ref: doc(db, 'users', uid, 'documents', docId, 'chunks', safeId),
      data: {
        uid,
        documentId: docId,
        documentTitle: clamp(ck.documentTitle, 200),
        chunkIndex: Math.min(15000, Math.max(0, ck.chunkIndex)),
        pageStart: Math.min(5000, Math.max(1, ck.pageStart)),
        pageEnd: Math.min(5000, Math.max(ck.pageStart, ck.pageEnd)),
        chapterTitle: ck.chapterTitle ? clamp(ck.chapterTitle, 240) : null,
        contentText: clamp(ck.contentText, 7800),
        hasArabic: Boolean(ck.hasArabic),
        charCount: Math.max(1, Math.min(7800, ck.contentText.length)),
        createdAt: serverTimestamp(),
      },
    });
  }

  for (let i = 0; i < ops.length; i += 200) {
    const slice = ops.slice(i, i + 200);
    const batch = writeBatch(db);
    for (const op of slice) {
      batch.set(op.ref, op.data, { merge: false });
    }
    try {
      await batch.commit();
    } catch {
      // Ignore individual overwrite conflicts cleanly if already synced
    }
  }
}

export async function loadDocumentStructureFromFirestore(uid: string, docId: string) {
  const [pagesSnap, chaptersSnap] = await Promise.all([
    getDocs(query(collection(db, `users/${uid}/documents/${docId}/pages`), where('uid', '==', uid), limit(200))),
    getDocs(query(collection(db, `users/${uid}/documents/${docId}/chapters`), where('uid', '==', uid), limit(150))),
  ]);

  const pages = pagesSnap.docs
    .map((d) => {
      const r = d.data();
      return {
        pageNumber: Number(r.pageNumber ?? 1),
        contentText: String(r.contentText ?? ''),
        ocrUsed: Boolean(r.ocrUsed),
        ocrStatus: (r.ocrStatus as StudyDocument['ocrStatus']) ?? 'not_needed',
        hasArabic: Boolean(r.hasArabic),
        direction: (r.direction === 'rtl' ? 'rtl' : 'ltr') as 'ltr' | 'rtl',
        unreadableCount: Number(r.unreadableCount ?? 0),
        extractionMethod: (r.extractionMethod as 'pdf_text' | 'ocr_gemini' | 'docx' | 'pptx' | 'txt' | 'manual') ?? 'pdf_text',
        sectionTitle: typeof r.sectionTitle === 'string' ? r.sectionTitle : undefined,
        headings: Array.isArray(r.headings)
          ? r.headings.map((h) => ({ title: String(h), level: 1 as const }))
          : [],
        charCount: Number(r.charCount ?? String(r.contentText ?? '').length),
      };
    })
    .sort((a, b) => a.pageNumber - b.pageNumber);

  const chapters = chaptersSnap.docs
    .map((d) => {
      const r = d.data();
      return {
        id: d.id,
        title: String(r.title ?? ''),
        level: Math.min(4, Math.max(1, Number(r.level ?? 1))) as 1 | 2 | 3 | 4,
        pageNumber: Number(r.pageNumber ?? 1),
        orderIndex: Number(r.orderIndex ?? 0),
      };
    })
    .sort((a, b) => a.orderIndex - b.orderIndex);

  return { pages, chapters };
}

export async function removeDocumentDoc(uid: string, id: string) {
  const path = `users/${uid}/documents/${id}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveAnalysisDoc(uid: string, docId: string, analysis: DocumentAnalysis) {
  const path = `users/${uid}/analysisResults/ana-${docId}`;
  try {
    const existing = await getDoc(doc(db, path));
    if (existing.exists()) {
      await updateDoc(doc(db, path), {
        summary: clamp(analysis.summary, 10000),
        deepAnalysis: clamp(analysis.deepAnalysis, 15000),
        keyPoints: analysis.keyPoints.slice(0, 50).map((p) => clamp(p, 500)),
        importantTerms: analysis.importantTerms.slice(0, 50),
        conclusion: clamp(analysis.conclusion, 6000),
        source: 'manual',
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, path), {
        uid,
        documentId: docId,
        summary: clamp(analysis.summary, 10000),
        deepAnalysis: clamp(analysis.deepAnalysis, 15000),
        keyPoints: analysis.keyPoints.slice(0, 50).map((p) => clamp(p, 500)),
        importantTerms: analysis.importantTerms.slice(0, 50),
        conclusion: clamp(analysis.conclusion, 6000),
        source: 'manual',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await updateDoc(doc(db, 'users', uid, 'documents', docId), {
      analysisStatus: 'catatan_pribadi',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function saveAiAnalysisSnapshot(
  uid: string,
  docId: string,
  payload: {
    summary: string;
    deepAnalysis: string;
    keyPoints: string[];
    importantTerms: Array<{ term: string; definition: string }>;
    conclusion: string;
    structuredReportJson: string;
  }
) {
  const path = `users/${uid}/analysisResults/ana-${docId}`;
  const safeJson = payload.structuredReportJson.length <= 240000 ? payload.structuredReportJson : '';
  try {
    const existing = await getDoc(doc(db, path));
    const fields: Record<string, unknown> = {
      summary: clamp(payload.summary, 10000),
      deepAnalysis: clamp(payload.deepAnalysis, 15000),
      keyPoints: payload.keyPoints.slice(0, 50).map((p) => clamp(p, 500)),
      importantTerms: payload.importantTerms.slice(0, 50).map((t) => ({
        term: clamp(t.term, 140),
        definition: clamp(t.definition, 500),
      })),
      conclusion: clamp(payload.conclusion, 6000),
      source: 'ai_gemini',
      updatedAt: serverTimestamp(),
    };
    if (safeJson) fields.structuredReportJson = safeJson;

    if (existing.exists()) {
      await updateDoc(doc(db, path), fields);
    } else {
      await setDoc(doc(db, path), {
        uid,
        documentId: docId,
        ...fields,
        createdAt: serverTimestamp(),
      });
    }
    await updateDoc(doc(db, 'users', uid, 'documents', docId), {
      analysisStatus: 'dianalisis_ai',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function loadAiAnalysisSnapshot(
  uid: string,
  docId: string
): Promise<Record<string, unknown> | null> {
  const path = `users/${uid}/analysisResults/ana-${docId}`;
  try {
    const snap = await getDoc(doc(db, path));
    if (!snap.exists()) return null;
    const raw = snap.data().structuredReportJson;
    if (typeof raw !== 'string' || !raw.trim()) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export async function saveStudyNoteDoc(uid: string, note: SummaryNote, isNew: boolean) {
  const path = `users/${uid}/studyNotes/${note.id}`;
  try {
    if (isNew) {
      await setDoc(doc(db, path), {
        uid,
        documentId: note.documentId ?? null,
        title: clamp(note.title, 200),
        subject: clamp(note.subject, 100),
        content: clamp(note.content, 15000),
        keyTakeaways: note.keyTakeaways.slice(0, 40).map((t) => clamp(t, 400)),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, path), {
        documentId: note.documentId ?? null,
        title: clamp(note.title, 200),
        subject: clamp(note.subject, 100),
        content: clamp(note.content, 15000),
        keyTakeaways: note.keyTakeaways.slice(0, 40).map((t) => clamp(t, 400)),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function removeStudyNoteDoc(uid: string, id: string) {
  const path = `users/${uid}/studyNotes/${id}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function createConversationDoc(uid: string, thread: ChatThread) {
  const path = `users/${uid}/conversations/${thread.id}`;
  try {
    await setDoc(doc(db, path), {
      uid,
      documentId: thread.documentId ?? null,
      title: clamp(thread.title, 160),
      messageCount: thread.messages.length,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    for (const msg of thread.messages) {
      await setDoc(doc(db, 'users', uid, 'conversations', thread.id, 'messages', msg.id), {
        uid,
        conversationId: thread.id,
        role: msg.role,
        content: clamp(msg.content, 8000),
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function appendChatMessages(
  uid: string,
  threadId: string,
  newTitle: string,
  totalCount: number,
  userMsg: { id: string; content: string },
  noticeMsg: { id: string; content: string }
) {
  const convPath = `users/${uid}/conversations/${threadId}`;
  try {
    await setDoc(doc(db, convPath, 'messages', userMsg.id), {
      uid,
      conversationId: threadId,
      role: 'user',
      content: clamp(userMsg.content, 8000),
      createdAt: serverTimestamp(),
    });
    await setDoc(doc(db, convPath, 'messages', noticeMsg.id), {
      uid,
      conversationId: threadId,
      role: 'system_notice',
      content: clamp(noticeMsg.content, 8000),
      createdAt: serverTimestamp(),
    });
    await updateDoc(doc(db, convPath), {
      title: clamp(newTitle, 160),
      messageCount: totalCount,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, convPath);
  }
}

export async function removeConversationDoc(uid: string, id: string) {
  const path = `users/${uid}/conversations/${id}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveArabicEntryDoc(uid: string, entry: ArabicStudyEntry) {
  const path = `users/${uid}/arabicEntries/${entry.id}`;
  try {
    await setDoc(doc(db, path), {
      uid,
      title: clamp(entry.title, 200),
      source: clamp(entry.source, 160),
      withHarakat: clamp(entry.withHarakat, 4000),
      withoutHarakat: clamp(entry.withoutHarakat, 4000),
      sentenceTranslation: clamp(entry.sentenceTranslation, 4000),
      paragraphTranslation: clamp(entry.paragraphTranslation, 6000),
      nahwuNotes: clamp(entry.nahwuNotes, 4000),
      sharafNotes: clamp(entry.sharafNotes, 4000),
      irabSummary: clamp(entry.irabSummary, 4000),
      syarahKitab: clamp(entry.syarahKitab, 6000),
      words: entry.words.slice(0, 100),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function removeArabicEntryDoc(uid: string, id: string) {
  const path = `users/${uid}/arabicEntries/${id}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveMindMapNodeDoc(uid: string, node: MindMapNode) {
  const path = `users/${uid}/mindMapNodes/${node.id}`;
  try {
    await setDoc(doc(db, path), {
      uid,
      parentId: node.parentId ?? null,
      title: clamp(node.title, 160),
      description: clamp(node.description, 600),
      category: node.category ? clamp(node.category, 60) : 'Sub-cabang',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function patchMindMapNodeDoc(uid: string, id: string, patch: Partial<MindMapNode>) {
  const path = `users/${uid}/mindMapNodes/${id}`;
  const data: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.title !== undefined) data.title = clamp(patch.title, 160);
  if (patch.description !== undefined) data.description = clamp(patch.description, 600);
  if (patch.category !== undefined) data.category = clamp(patch.category, 60);
  try {
    await updateDoc(doc(db, path), data);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function removeMindMapNodes(uid: string, ids: string[]) {
  const batch = writeBatch(db);
  ids.forEach((id) => batch.delete(doc(db, 'users', uid, 'mindMapNodes', id)));
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}/mindMapNodes`);
  }
}

export async function saveFlashcardDoc(uid: string, card: FlashcardItem) {
  const path = `users/${uid}/flashcards/${card.id}`;
  const payload: Record<string, unknown> = {
    uid,
    deck: clamp(card.deck, 100),
    front: clamp(card.front, 1000),
    back: clamp(card.back, 2500),
    mastery: card.mastery,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (card.arabicHint) payload.arabicHint = clamp(card.arabicHint, 500);
  try {
    await setDoc(doc(db, path), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function patchFlashcardMastery(
  uid: string,
  id: string,
  mastery: FlashcardItem['mastery']
) {
  const path = `users/${uid}/flashcards/${id}`;
  try {
    await updateDoc(doc(db, path), {
      mastery,
      lastReviewedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function removeFlashcardDoc(uid: string, id: string) {
  const path = `users/${uid}/flashcards/${id}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveQuizQuestionDoc(uid: string, q: QuizQuestion) {
  const path = `users/${uid}/quizQuestions/${q.id}`;
  const payload: Record<string, unknown> = {
    uid,
    mode: q.mode,
    topic: clamp(q.topic, 120),
    question: clamp(q.question, 1000),
    options: q.options.slice(0, 4).map((o) => clamp(o, 400)),
    correctIndex: q.correctIndex,
    explanation: clamp(q.explanation, 1500),
    createdAt: serverTimestamp(),
  };
  if (q.arabicText) payload.arabicText = clamp(q.arabicText, 600);
  try {
    await setDoc(doc(db, path), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function saveQuizResultDoc(uid: string, att: QuizAttempt) {
  const path = `users/${uid}/quizResults/${att.id}`;
  try {
    await setDoc(doc(db, path), {
      uid,
      mode: att.mode,
      topic: clamp(att.topic, 160),
      score: att.score,
      total: att.total,
      durationSeconds: Math.max(0, Math.round(att.durationSeconds)),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function saveSettingsAndProfile(uid: string, settings: UserSettings) {
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: clamp(settings.name, 120),
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'users', uid, 'private', 'profile'), {
      displayName: clamp(settings.name, 120),
      academicRole: clamp(settings.role, 120),
      bio: clamp(settings.bio, 600),
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'users', uid, 'settings', 'preferences'), {
      language: settings.language,
      theme: settings.theme,
      dailyGoalMinutes: Math.max(10, Math.min(360, Math.round(settings.dailyGoalMinutes))),
      notifyStudyReminder: settings.notifications.studyReminder,
      notifyWeeklySummary: settings.notifications.weeklySummary,
      notifySoundEffects: settings.notifications.soundEffects,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}/settings/preferences`);
  }
}

export async function logTutorSessionDoc(uid: string, id: string, language: 'id' | 'en' | 'ar') {
  const path = `users/${uid}/tutorSessions/${id}`;
  try {
    await setDoc(doc(db, path), {
      uid,
      language,
      status: 'preview',
      notes: 'Pratinjau UI Tahap 2 — integrasi suara AI dijadwalkan pada Tahap 3.',
      transcriptCount: 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}
