import type { IncomingMessage, Server as HttpServer } from 'node:http';
import { GoogleGenAI, Modality, Type, type FunctionDeclaration, type LiveServerMessage } from '@google/genai';
import { WebSocket, WebSocketServer } from 'ws';
import { z } from 'zod';
import { isAllowedOrigin } from '../middleware/originHelper.ts';
import { adminAuth } from '../config/firebaseAdmin.ts';
import {
  addSessionCitations,
  appendTutorTurn,
  createTutorSession,
  finalizeTutorSession,
  loadTutorSession,
  saveTutorSession,
} from './tutorStorageService.ts';
import {
  buildDocumentContextBrief,
  buildLiveProfessorSystemInstruction,
  runLiveTutorRagSearch,
} from './tutorPromptService.ts';
import type {
  TutorLanguage,
  TutorSessionRecord,
  TutorTeachingMode,
  TutorVoiceName,
} from './tutorTypes.ts';
import type { ChatSourceCitation } from './chatTypes.ts';

// Dedicated module-scope Live API client (v1beta required for BidiGenerateContent).
const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const LIVE_MODEL = 'gemini-4-live';
const MAX_SESSION_MS = 25 * 60_000; // 25-minute continuous voice safety limit
const AUTH_TIMEOUT_MS = 10_000;

const startSchema = z.object({
  type: z.literal('start'),
  token: z.string().min(10).max(4096),
  resumeSessionId: z.string().regex(/^[a-zA-Z0-9_-]{3,80}$/).optional(),
  topic: z.string().max(200).optional(),
  mode: z.enum(['explain', 'discussion', 'question', 'exam', 'socratic', 'revision']).default('explain'),
  language: z.enum(['id', 'ar', 'en']).default('id'),
  voiceName: z.enum(['Charon', 'Zephyr', 'Kore', 'Puck']).default('Charon'),
  documentIds: z.array(z.string().regex(/^[a-zA-Z0-9_-]{2,80}$/)).max(8).default([]),
  focusChapter: z.string().max(160).optional().nullable(),
  focusPage: z.number().int().min(1).max(10000).optional().nullable(),
});

const searchStudyDocumentsTool: FunctionDeclaration = {
  name: 'searchStudyDocuments',
  description:
    'Mencari isi, definisi, dalil, bab, atau halaman tertentu di dalam dokumen/kitab yang dipilih pengguna. Panggil alat ini setiap kali pengguna menanyakan konten dokumen agar penjelasan berdasarkan sumber asli dan menyertakan nomor halaman.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      query: {
        type: Type.STRING,
        description: 'Kata kunci atau pertanyaan pencarian dalam bahasa Indonesia, Arab, atau Inggris.',
      },
      pageHint: {
        type: Type.INTEGER,
        description: 'Nomor halaman spesifik jika pengguna menyebut halaman tertentu (opsional).',
      },
    },
    required: ['query'],
  },
};

function sendJson(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function isQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /429|RESOURCE_EXHAUSTED|quota|rate limit/i.test(msg);
}

function friendlyLiveError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (isQuotaError(err)) {
    return 'Kuota Live AI sedang penuh sementara. Tunggu beberapa saat lalu coba mulai ulang sesi.';
  }
  if (/API_KEY|PERMISSION_DENIED|UNAUTHENTICATED|403/i.test(msg)) {
    return 'Akses Gemini Live API gagal diverifikasi di server. Periksa pengaturan Secrets.';
  }
  return 'Koneksi suara AI terputus atau mengalami gangguan. Anda dapat menyambung kembali.';
}

export function attachLiveTutorWebSocket(httpServer: HttpServer): WebSocketServer {
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 2 * 1024 * 1024, // 2 MB max per audio chunk frame
  });

  // Route only /ws/live-tutor upgrades here so other upgrade handlers
  // (e.g., Vite's /__vite_hmr dev socket) never receive a 400 written to their socket.
  httpServer.on('upgrade', (req: IncomingMessage, socket, head) => {
    let pathname = '';
    try {
      pathname = new URL(req.url || '/', 'http://localhost').pathname;
    } catch {
      return;
    }
    if (pathname !== '/ws/live-tutor') {
      return;
    }

    const origin = req.headers.origin;
    if (!isAllowedOrigin(origin, req)) {
      socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Type: text/plain\r\n\r\nUnauthorized origin');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (clientWs: WebSocket) => {
    let authenticatedUid: string | null = null;
    let activeSessionRecord: TutorSessionRecord | null = null;
    let liveSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    let closing = false;
    let sessionStartedAtMs = Date.now();
    let maxTimer: NodeJS.Timeout | null = null;
    let authTimer: NodeJS.Timeout | null = null;

    // Current turn transcription buffers
    let currentUserText = '';
    let currentProfText = '';
    let currentTurnCitations: ChatSourceCitation[] = [];
    let currentMode: TutorTeachingMode = 'explain';
    let currentLanguage: TutorLanguage = 'id';
    let currentVoice: TutorVoiceName = 'Charon';
    let currentDocIds: string[] = [];
    let currentFocusChapter: string | null = null;
    let currentFocusPage: number | null = null;
    let currentDocTitles: string[] = [];
    let pendingToolCalls = 0;

    const flushUserTurn = () => {
      const text = currentUserText.trim();
      currentUserText = '';
      if (!text || !activeSessionRecord) return;
      const saved = appendTutorTurn(activeSessionRecord, {
        role: 'user',
        text,
      });
      sendJson(clientWs, { type: 'turn_saved', turn: saved });
    };

    const flushProfTurn = (interrupted = false) => {
      const text = currentProfText.trim();
      const cits = [...currentTurnCitations];
      currentProfText = '';
      currentTurnCitations = [];
      if (!text || !activeSessionRecord) return;
      const saved = appendTutorTurn(activeSessionRecord, {
        role: 'professor',
        text,
        interrupted,
        citations: cits.length > 0 ? cits : undefined,
      });
      if (interrupted) {
        activeSessionRecord.interruptionCount += 1;
        saveTutorSession(activeSessionRecord);
      }
      sendJson(clientWs, { type: 'turn_saved', turn: saved });
    };

    const cleanup = (endSession = false, durationOverride?: number) => {
      if (closing) return;
      closing = true;
      if (authTimer) clearTimeout(authTimer);
      if (maxTimer) clearTimeout(maxTimer);

      try {
        flushUserTurn();
        flushProfTurn(false);
      } catch {
        // Ignore flush error on teardown
      }

      if (activeSessionRecord && endSession) {
        try {
          const secs =
            typeof durationOverride === 'number'
              ? durationOverride
              : Math.round((Date.now() - sessionStartedAtMs) / 1000);
          finalizeTutorSession(activeSessionRecord, secs);
        } catch {
          // Ignore finalize error on teardown
        }
      }

      try {
        liveSession?.close();
      } catch {
        // Ignore double close
      }
      liveSession = null;
    };

    authTimer = setTimeout(() => {
      if (!authenticatedUid) {
        sendJson(clientWs, { type: 'error', message: 'Waktu autentikasi sesi suara habis.' });
        clientWs.close(4001, 'AUTH_TIMEOUT');
      }
    }, AUTH_TIMEOUT_MS);

    const handleLiveMessage = async (message: LiveServerMessage) => {
      if (closing) return;
      const sc = message.serverContent;

      // 1. Live user input transcription (when speaking)
      if (sc?.inputTranscription?.text) {
        const chunk = sc.inputTranscription.text;
        // If professor had pending text when user started speaking, flush it
        if (currentProfText.trim() && !currentUserText.trim()) {
          flushProfTurn(Boolean(sc.interrupted));
        }
        currentUserText += chunk;
        sendJson(clientWs, {
          type: 'input_transcript',
          delta: chunk,
          fullText: currentUserText.trim(),
        });
      }

      // 2. Live professor output transcription
      if (sc?.outputTranscription?.text) {
        if (currentUserText.trim()) {
          flushUserTurn();
        }
        const chunk = sc.outputTranscription.text;
        currentProfText += chunk;
        sendJson(clientWs, {
          type: 'output_transcript',
          delta: chunk,
          fullText: currentProfText.trim(),
        });
      }

      // 3. Streamed 24kHz PCM audio chunks
      for (const part of sc?.modelTurn?.parts ?? []) {
        if (part.inlineData?.data) {
          if (currentUserText.trim()) {
            flushUserTurn();
          }
          sendJson(clientWs, {
            type: 'audio',
            data: part.inlineData.data,
            mimeType: part.inlineData.mimeType || 'audio/pcm;rate=24000',
          });
        }
      }

      // 4. Real-time barge-in / interruption
      if (sc?.interrupted) {
        flushProfTurn(true);
        sendJson(clientWs, { type: 'interrupted' });
      }

      // 5. Turn complete (ignore intermediate empty turnComplete while a RAG tool call is running)
      if (sc?.turnComplete) {
        if (pendingToolCalls === 0) {
          flushUserTurn();
          flushProfTurn(false);
          sendJson(clientWs, { type: 'turn_complete' });
        }
      }

      // 6. Real-time Stage 5 Hybrid RAG Function Calling
      const calls = message.toolCall?.functionCalls ?? [];
      if (calls.length > 0 && authenticatedUid && liveSession) {
        pendingToolCalls += 1;
        sendJson(clientWs, { type: 'state', state: 'thinking', note: 'Mencari referensi di dokumen…' });
        const responses = [];

        for (const call of calls) {
          if (call.name === 'searchStudyDocuments') {
            const rawCall = call as { args?: Record<string, unknown>; arguments?: Record<string, unknown> };
            const args = rawCall.args || rawCall.arguments || {};
            const q = typeof args.query === 'string' ? args.query.trim().slice(0, 400) : '';
            const pageHint =
              typeof args.pageHint === 'number' && Number.isFinite(args.pageHint)
                ? Math.round(args.pageHint)
                : null;

            try {
              const ragResult = await runLiveTutorRagSearch(
                authenticatedUid,
                currentDocIds,
                q || activeSessionRecord?.topic || 'materi utama',
                pageHint
              );

              if (ragResult.citations.length > 0) {
                currentTurnCitations = [
                  ...currentTurnCitations,
                  ...ragResult.citations.filter(
                    (c) => !currentTurnCitations.some((ex) => ex.docId === c.docId && ex.chunkId === c.chunkId)
                  ),
                ].slice(0, 6);
                if (activeSessionRecord) {
                  addSessionCitations(activeSessionRecord, ragResult.citations);
                }
                sendJson(clientWs, { type: 'citations', citations: ragResult.citations });
              }

              responses.push({
                id: call.id,
                name: call.name,
                response: {
                  found: ragResult.found,
                  result: ragResult.summaryText,
                  sources: ragResult.citations.map((c) => ({
                    title: c.documentTitle,
                    pages: c.pageStart === c.pageEnd ? `${c.pageStart}` : `${c.pageStart}-${c.pageEnd}`,
                  })),
                },
              });
            } catch {
              responses.push({
                id: call.id,
                name: call.name,
                response: {
                  found: false,
                  result: 'Terjadi kendala sementara saat mencari isi dokumen.',
                },
              });
            }
          } else {
            responses.push({
              id: call.id,
              name: call.name,
              response: { error: 'Tool tidak dikenal.' },
            });
          }
        }

        try {
          liveSession.sendToolResponse({ functionResponses: responses });
        } catch {
          // Ignore send failure if socket closed mid-tool
        } finally {
          pendingToolCalls = Math.max(0, pendingToolCalls - 1);
        }
      }
    };

    clientWs.on('message', async (rawData) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawData.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = String(msg.type || '');

      // ---- Initial auth + session setup ----
      if (!authenticatedUid) {
        if (type !== 'start') {
          sendJson(clientWs, { type: 'error', message: 'Sesi harus dimulai dengan autentikasi.' });
          clientWs.close(4001, 'AUTH_REQUIRED');
          return;
        }

        const parsed = startSchema.safeParse(msg);
        if (!parsed.success) {
          sendJson(clientWs, { type: 'error', message: 'Konfigurasi sesi suara tidak valid.' });
          clientWs.close(4002, 'INVALID_START');
          return;
        }

        const apiKey = process.env.GEMINI_API_KEY;
        if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
          sendJson(clientWs, {
            type: 'error',
            message: 'Layanan suara real-time belum terkonfigurasi di server.',
          });
          clientWs.close(4003, 'KEY_MISSING');
          return;
        }

        try {
          const decoded = await adminAuth.verifyIdToken(parsed.data.token);
          authenticatedUid = decoded.uid;
          if (authTimer) {
            clearTimeout(authTimer);
            authTimer = null;
          }
        } catch {
          sendJson(clientWs, {
            type: 'error',
            message: 'Autentikasi gagal atau sesi login telah berakhir.',
          });
          clientWs.close(4001, 'AUTH_FAILED');
          return;
        }

        currentMode = parsed.data.mode;
        currentLanguage = parsed.data.language;
        currentVoice = parsed.data.voiceName;
        currentDocIds = parsed.data.documentIds;
        currentFocusChapter = parsed.data.focusChapter ?? null;
        currentFocusPage = parsed.data.focusPage ?? null;

        // Resume existing session (owner-verified) or create a new one
        if (parsed.data.resumeSessionId) {
          const existing = loadTutorSession(authenticatedUid, parsed.data.resumeSessionId);
          if (existing) {
            activeSessionRecord = existing;
            currentMode = existing.mode;
            currentLanguage = existing.language;
            currentVoice = existing.voiceName;
            currentDocIds = existing.documentIds;
            currentFocusChapter = existing.focusChapter ?? null;
            currentFocusPage = existing.focusPage ?? null;
            sessionStartedAtMs = Date.now() - existing.durationSeconds * 1000;
            activeSessionRecord.status = 'active';
            saveTutorSession(activeSessionRecord);
          }
        }

        const docBrief = buildDocumentContextBrief(
          authenticatedUid,
          currentDocIds,
          currentFocusChapter,
          currentFocusPage
        );
        currentDocTitles = docBrief.documentTitles;

        if (!activeSessionRecord) {
          activeSessionRecord = createTutorSession(authenticatedUid, {
            topic: parsed.data.topic,
            mode: currentMode,
            language: currentLanguage,
            voiceName: currentVoice,
            documentIds: currentDocIds,
            documentTitles: currentDocTitles,
            focusChapter: currentFocusChapter,
            focusPage: currentFocusPage,
          });
          sessionStartedAtMs = Date.now();
        }

        const systemInstruction = buildLiveProfessorSystemInstruction({
          mode: currentMode,
          language: currentLanguage,
          topic: activeSessionRecord.topic,
          docBrief,
          focusChapter: currentFocusChapter,
          focusPage: currentFocusPage,
          recentTurns: activeSessionRecord.turns,
        });

        try {
          const tools =
            currentDocIds.length > 0 && currentDocTitles.length > 0
              ? [{ functionDeclarations: [searchStudyDocumentsTool] }]
              : undefined;

          liveSession = await liveAi.live.connect({
            model: LIVE_MODEL,
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: { prebuiltVoiceConfig: { voiceName: currentVoice } },
              },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              systemInstruction,
              ...(tools ? { tools } : {}),
            },
            callbacks: {
              onopen: () => {
                // Wait for setupComplete or send ready immediately after connect resolves
              },
              onmessage: (liveMsg: LiveServerMessage) => {
                void handleLiveMessage(liveMsg);
              },
              onerror: (err: unknown) => {
                if (!closing) {
                  sendJson(clientWs, { type: 'error', message: friendlyLiveError(err) });
                }
              },
              onclose: (ev) => {
                if (!closing) {
                  sendJson(clientWs, {
                    type: 'live_closed',
                    code: ev.code,
                    reason: ev.reason || 'Koneksi suara AI berakhir.',
                  });
                  cleanup(false);
                }
              },
            },
          });

          sendJson(clientWs, {
            type: 'ready',
            session: {
              id: activeSessionRecord.id,
              title: activeSessionRecord.title,
              topic: activeSessionRecord.topic,
              mode: currentMode,
              language: currentLanguage,
              voiceName: currentVoice,
              documentIds: currentDocIds,
              documentTitles: currentDocTitles,
              focusChapter: currentFocusChapter,
              focusPage: currentFocusPage,
              turns: activeSessionRecord.turns,
              citations: activeSessionRecord.citations,
              model: LIVE_MODEL,
            },
          });

          // Send warm greeting cue ONLY for a brand-new empty session so the professor opens naturally
          if (activeSessionRecord.turns.length === 0) {
            const greetingPrompt =
              currentLanguage === 'ar'
                ? currentDocTitles.length > 0
                  ? `ابدأ الجلسة بتحية دافئة وموجزة كأستاذ جامعي، واذكر أننا سندرس كتاب "${currentDocTitles[0]}"، ثم اطلب من الطالب البدء أو طرح سؤاله الأول.`
                  : 'ابدأ الجلسة بتحية عربية دافئة وموجزة كأستاذ جامعي، واسأل الطالب عمّا يريد تعلمه اليوم.'
                : currentLanguage === 'en'
                ? currentDocTitles.length > 0
                  ? `Open the session warmly in 2 short sentences as a private professor. Mention we are studying "${currentDocTitles[0]}" in ${currentMode} mode, and invite the student to begin or ask their first question.`
                  : `Open the session warmly in 2 short sentences as a private professor in ${currentMode} mode, and ask what topic the student wants to explore today.`
                : currentDocTitles.length > 0
                ? `Buka sesi dengan salam hangat yang singkat (2 kalimat) sebagai profesor pribadi. Sebutkan kita akan belajar "${currentDocTitles[0]}"${currentFocusPage ? ` mulai halaman ${currentFocusPage}` : ''}${currentFocusChapter ? ` bagian ${currentFocusChapter}` : ''} dengan mode ${currentMode}, lalu ajak mahasiswa mulai atau bertanya.`
                : `Buka sesi dengan salam hangat dan singkat (2 kalimat) sebagai profesor pribadi dalam mode ${currentMode}, lalu tanyakan topik apa yang ingin dipelajari hari ini.`;

            liveSession.sendRealtimeInput({ text: greetingPrompt });
          }

          maxTimer = setTimeout(() => {
            sendJson(clientWs, {
              type: 'session_limit',
              message:
                'Sesi suara mencapai batas 25 menit untuk menjaga efisiensi token. Sesi disimpan otomatis; Anda bisa membuka evaluasi atau memulai sesi lanjutan.',
            });
            cleanup(true);
            clientWs.close(1000, 'SESSION_LIMIT');
          }, MAX_SESSION_MS);
        } catch (err) {
          sendJson(clientWs, { type: 'error', message: friendlyLiveError(err) });
          cleanup(true);
          clientWs.close(1011, 'LIVE_CONNECT_FAILED');
        }
        return;
      }

      // ---- Authenticated live session messages ----
      if (!liveSession || closing) return;

      if (type === 'audio' && typeof msg.data === 'string' && msg.data.length > 0) {
        try {
          liveSession.sendRealtimeInput({
            audio: { data: msg.data, mimeType: 'audio/pcm;rate=16000' },
          });
        } catch {
          // Ignore send race during teardown
        }
        return;
      }

      if (type === 'text' && typeof msg.text === 'string' && msg.text.trim().length > 0) {
        const cleanText = msg.text.trim().slice(0, 2000);
        if (activeSessionRecord) {
          const saved = appendTutorTurn(activeSessionRecord, {
            role: 'user',
            text: cleanText,
          });
          sendJson(clientWs, { type: 'turn_saved', turn: saved });
        }
        try {
          liveSession.sendRealtimeInput({ text: cleanText });
        } catch {
          // Ignore send race
        }
        return;
      }

      if (type === 'update_context') {
        const nextMode = msg.mode;
        const nextLang = msg.language;
        const validMode =
          typeof nextMode === 'string' &&
          ['explain', 'discussion', 'question', 'exam', 'socratic', 'revision'].includes(nextMode);
        const validLang = typeof nextLang === 'string' && ['id', 'ar', 'en'].includes(nextLang);
        if (validMode) currentMode = nextMode as TutorTeachingMode;
        if (validLang) currentLanguage = nextLang as TutorLanguage;
        if (activeSessionRecord) {
          activeSessionRecord.mode = currentMode;
          activeSessionRecord.language = currentLanguage;
          saveTutorSession(activeSessionRecord);
        }
        const docBrief = buildDocumentContextBrief(
          authenticatedUid,
          currentDocIds,
          currentFocusChapter,
          currentFocusPage
        );
        const updatedInstruction = buildLiveProfessorSystemInstruction({
          mode: currentMode,
          language: currentLanguage,
          topic: activeSessionRecord?.topic,
          docBrief,
          focusChapter: currentFocusChapter,
          focusPage: currentFocusPage,
          recentTurns: activeSessionRecord?.turns,
        });
        try {
          liveSession.sendContextUpdate({ systemInstruction: updatedInstruction });
          sendJson(clientWs, {
            type: 'context_updated',
            mode: currentMode,
            language: currentLanguage,
          });
        } catch {
          // Fallback notice if SDK rejects live context update
          sendJson(clientWs, {
            type: 'error',
            message: 'Perubahan mode akan penuh diterapkan pada giliran berikutnya.',
          });
        }
        return;
      }

      if (type === 'interrupt') {
        flushProfTurn(true);
        return;
      }

      if (type === 'end') {
        const dur =
          typeof msg.durationSeconds === 'number' && Number.isFinite(msg.durationSeconds)
            ? msg.durationSeconds
            : undefined;
        cleanup(true, dur);
        sendJson(clientWs, {
          type: 'ended',
          sessionId: activeSessionRecord?.id ?? null,
          durationSeconds: activeSessionRecord?.durationSeconds ?? 0,
        });
        clientWs.close(1000, 'SESSION_ENDED');
      }
    });

    clientWs.on('close', () => {
      cleanup(true);
    });

    clientWs.on('error', () => {
      cleanup(true);
    });
  });

  return wss;
}
