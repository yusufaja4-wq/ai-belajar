import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines,
  BookOpen,
  Clock,
  ExternalLink,
  Hand,
  History,
  Languages,
  Loader2,
  Mic,
  MicOff,
  PhoneOff,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  WifiOff,
} from 'lucide-react';
import { ASSET_PATHS } from '../data/initialData';
import { SafeImage } from '../components/ui/SafeImage';
import { ConfirmModal } from '../components/ui/ConfirmModal';
import { TutorEvaluationCard } from '../components/tutor/TutorEvaluationCard';
import { LiveAudioEngine } from '../lib/liveAudioEngine';
import { auth } from '../lib/firebase';
import {
  deleteTutorSessionApi,
  evaluateTutorSessionApi,
  fetchTutorMeta,
  fetchTutorSessionDetail,
  fetchTutorSessions,
} from '../lib/apiClient';
import { formatDateTime, formatDuration } from '../utils/format';
import type {
  ChatSourceCitation,
  StudyDocument,
  SupportedLanguage,
  TutorSessionRecord,
  TutorSessionSummary,
  TutorTeachingMode,
  TutorTranscriptTurn,
  TutorVoiceName,
} from '../types';

type TutorUiState =
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'reconnecting'
  | 'error';

const MODE_OPTIONS: Array<{ value: TutorTeachingMode; label: string; desc: string }> = [
  { value: 'explain', label: 'Explain', desc: 'Penjelasan sistematis' },
  { value: 'discussion', label: 'Discussion', desc: 'Diskusi dua arah' },
  { value: 'question', label: 'Question', desc: 'Latihan tanya-jawab' },
  { value: 'exam', label: 'Exam', desc: 'Simulasi ujian lisan' },
  { value: 'socratic', label: 'Socratic', desc: 'Tuntunan bertahap' },
  { value: 'revision', label: 'Revision', desc: 'Pengulangan materi' },
];

const LANG_OPTIONS: Array<{ value: SupportedLanguage; label: string }> = [
  { value: 'id', label: 'Bahasa Indonesia' },
  { value: 'ar', label: 'العربية (Arabic Tutor)' },
  { value: 'en', label: 'English' },
];

const VOICE_OPTIONS: Array<{ value: TutorVoiceName; label: string; desc: string }> = [
  { value: 'Charon', label: 'Prof. Charon', desc: 'Hangat & akademik' },
  { value: 'Zephyr', label: 'Prof. Zephyr', desc: 'Jernih & ramah' },
  { value: 'Kore', label: 'Prof. Kore', desc: 'Tenang & sabar' },
  { value: 'Puck', label: 'Prof. Puck', desc: 'Energik & dinamis' },
];

const SPEED_OPTIONS = [0.8, 0.9, 1.0, 1.15, 1.3, 1.5];
const BAR_COUNT = 28;
const ARABIC_RE = /[\u0600-\u06FF]/;

function formatTimer(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function buildWsUrl(): string | null {
  const configured = (import.meta.env.VITE_WS_URL as string | undefined)?.trim();
  if (configured) {
    try {
      const parsed = new URL(configured);
      if (parsed.protocol === 'ws:' || parsed.protocol === 'wss:') {
        return configured.replace(/\/$/, '').endsWith('/ws/live-tutor')
          ? configured.replace(/\/$/, '')
          : `${configured.replace(/\/$/, '')}/ws/live-tutor`;
      }
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
        const base = `${wsProto}//${parsed.host}${parsed.pathname}`.replace(/\/$/, '');
        return base.endsWith('/ws/live-tutor') ? base : `${base}/ws/live-tutor`;
      }
    } catch {
      return null;
    }
    return null;
  }

  // Vercel Serverless Functions do not support persistent WebSocket servers.
  if (window.location.hostname.endsWith('.vercel.app')) {
    return null;
  }

  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws/live-tutor`;
}

interface LiveTutorPageProps {
  defaultLanguage: SupportedLanguage;
  documents: StudyDocument[];
  onViewSource: (docId: string, pageNumber: number) => void;
  onNotify: (type: 'info' | 'success' | 'error', text: string) => void;
}

export function LiveTutorPage({
  defaultLanguage,
  documents,
  onViewSource,
  onNotify,
}: LiveTutorPageProps) {
  const [activeTab, setActiveTab] = useState<'studio' | 'history'>('studio');

  // Session configuration
  const [mode, setMode] = useState<TutorTeachingMode>('explain');
  const [language, setLanguage] = useState<SupportedLanguage>(defaultLanguage);
  const [voiceName, setVoiceName] = useState<TutorVoiceName>('Charon');
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [topic, setTopic] = useState('');
  const [focusChapter, setFocusChapter] = useState('');
  const [focusPageInput, setFocusPageInput] = useState('');
  const [playbackSpeed, setPlaybackSpeed] = useState(1.0);
  const [liveConfigured, setLiveConfigured] = useState<boolean | null>(null);

  // Live session runtime state
  const [uiState, setUiState] = useState<TutorUiState>('idle');
  const [stateNote, setStateNote] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [micMuted, setMicMuted] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [interruptionCount, setInterruptionCount] = useState(0);
  const [turns, setTurns] = useState<TutorTranscriptTurn[]>([]);
  const [liveUserDraft, setLiveUserDraft] = useState('');
  const [liveProfDraft, setLiveProfDraft] = useState('');
  const [citations, setCitations] = useState<ChatSourceCitation[]>([]);
  const [typedInput, setTypedInput] = useState('');
  const [audioLevel, setAudioLevel] = useState(0);
  const [lastEndedSession, setLastEndedSession] = useState<TutorSessionRecord | null>(null);
  const [evaluating, setEvaluating] = useState(false);

  // History state
  const [historyList, setHistoryList] = useState<TutorSessionSummary[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const [viewedSession, setViewedSession] = useState<TutorSessionRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TutorSessionSummary | null>(null);

  // Refs for real-time callbacks (avoid stale closures)
  const wsRef = useRef<WebSocket | null>(null);
  const audioEngineRef = useRef<LiveAudioEngine | null>(null);
  const activeRef = useRef(false);
  const sessionIdRef = useRef<string | null>(null);
  const elapsedRef = useRef(0);
  const reconnectAttemptRef = useRef(0);
  const reconnectTimerRef = useRef<number | null>(null);
  const userEndedRef = useRef(false);
  const micMutedRef = useRef(false);
  const speakerMutedRef = useRef(false);
  const playbackSpeedRef = useRef(1.0);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  const micLevelRef = useRef(0);
  const outLevelRef = useRef(0);

  const readyDocs = useMemo(
    () => documents.filter((d) => !d.isSample && (!d.processingStatus || d.processingStatus === 'completed')),
    [documents]
  );

  // Check server Live API readiness once
  useEffect(() => {
    let mounted = true;
    fetchTutorMeta()
      .then((meta) => {
        if (mounted) setLiveConfigured(meta.liveConfigured);
      })
      .catch(() => {
        if (mounted) setLiveConfigured(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Load session history
  const loadHistory = useCallback(async (q = '') => {
    setHistoryLoading(true);
    try {
      const res = await fetchTutorSessions(q);
      setHistoryList(res.sessions);
    } catch {
      // Non-blocking error
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHistory(historySearch);
  }, [historySearch, loadHistory]);

  // Keep refs in sync with UI controls
  useEffect(() => {
    micMutedRef.current = micMuted;
    audioEngineRef.current?.setMicMuted(micMuted);
  }, [micMuted]);

  useEffect(() => {
    speakerMutedRef.current = speakerMuted;
    audioEngineRef.current?.setSpeakerMuted(speakerMuted);
  }, [speakerMuted]);

  useEffect(() => {
    playbackSpeedRef.current = playbackSpeed;
    audioEngineRef.current?.setPlaybackRate(playbackSpeed);
  }, [playbackSpeed]);

  // Session duration timer
  useEffect(() => {
    const isLive = uiState === 'listening' || uiState === 'thinking' || uiState === 'speaking' || uiState === 'reconnecting';
    if (!isLive) return;
    const id = window.setInterval(() => {
      setElapsedSeconds((prev) => {
        const next = prev + 1;
        elapsedRef.current = next;
        return next;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [uiState]);

  // Smooth auto-scroll on live transcript
  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [turns, liveUserDraft, liveProfDraft]);

  // Smooth visualizer level animation from real RMS refs
  useEffect(() => {
    const id = window.setInterval(() => {
      if (!activeRef.current) {
        setAudioLevel(0);
        return;
      }
      const level = Math.max(micLevelRef.current, outLevelRef.current);
      setAudioLevel((prev) => prev * 0.45 + level * 0.55);
    }, 65);
    return () => window.clearInterval(id);
  }, []);

  const teardownConnection = useCallback((destroyAudio = true) => {
    if (reconnectTimerRef.current) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    const ws = wsRef.current;
    wsRef.current = null;
    if (ws) {
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      try {
        ws.close();
      } catch {
        // Ignore
      }
    }
    if (destroyAudio) {
      audioEngineRef.current?.destroy();
      audioEngineRef.current = null;
      micLevelRef.current = 0;
      outLevelRef.current = 0;
    }
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      activeRef.current = false;
      userEndedRef.current = true;
      teardownConnection(true);
    };
  }, [teardownConnection]);

  const connectWebSocket = useCallback(
    async (resumeId?: string) => {
      const user = auth.currentUser;
      if (!user) {
        setErrorMsg('Silakan login kembali untuk memulai sesi suara.');
        setUiState('error');
        return;
      }

      const wsUrl = buildWsUrl();
      if (!wsUrl) {
        const msg =
          'Live AI Tutor memerlukan server WebSocket persisten. Atur variabel VITE_WS_URL di dashboard Vercel agar mengarah ke backend server.ts Anda.';
        activeRef.current = false;
        setErrorMsg(msg);
        setUiState('error');
        onNotify('error', msg);
        return;
      }

      const token = await user.getIdToken();
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      const parsedPage = Number.parseInt(focusPageInput.trim(), 10);
      const validPage = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : null;

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: 'start',
            token,
            ...(resumeId ? { resumeSessionId: resumeId } : {}),
            topic: topic.trim() || undefined,
            mode,
            language,
            voiceName,
            documentIds: selectedDocIds,
            focusChapter: focusChapter.trim() || null,
            focusPage: validPage,
          })
        );
      };

      ws.onmessage = (event) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(event.data)) as Record<string, unknown>;
        } catch {
          return;
        }

        const t = String(msg.type || '');

        if (t === 'ready') {
          const s = msg.session as {
            id: string;
            turns?: TutorTranscriptTurn[];
            citations?: ChatSourceCitation[];
          };
          sessionIdRef.current = s.id;
          setSessionId(s.id);
          if (Array.isArray(s.turns) && s.turns.length > 0 && !resumeId) {
            setTurns(s.turns);
          }
          if (Array.isArray(s.citations) && s.citations.length > 0) {
            setCitations(s.citations);
          }
          reconnectAttemptRef.current = 0;
          setErrorMsg(null);
          setStateNote('');
          setUiState('listening');
          if (resumeId) {
            onNotify('success', 'Koneksi suara berhasil disambung ulang.');
          }
          return;
        }

        if (t === 'audio' && typeof msg.data === 'string') {
          setUiState('speaking');
          setStateNote('');
          void audioEngineRef.current?.ensureOutputReady();
          audioEngineRef.current?.playPcm24kChunk(msg.data);
          return;
        }

        if (t === 'input_transcript' && typeof msg.fullText === 'string') {
          setLiveUserDraft(msg.fullText);
          if (!audioEngineRef.current?.getIsPlaying()) {
            setUiState('listening');
          }
          return;
        }

        if (t === 'output_transcript' && typeof msg.fullText === 'string') {
          setLiveProfDraft(msg.fullText);
          return;
        }

        if (t === 'turn_saved') {
          const saved = msg.turn as TutorTranscriptTurn | undefined;
          if (saved) {
            setTurns((prev) => {
              if (prev.some((x) => x.id === saved.id)) return prev;
              return [...prev, saved];
            });
            if (saved.role === 'user') setLiveUserDraft('');
            if (saved.role === 'professor') setLiveProfDraft('');
            if (saved.interrupted) setInterruptionCount((c) => c + 1);
          }
          return;
        }

        if (t === 'citations' && Array.isArray(msg.citations)) {
          const incoming = msg.citations as ChatSourceCitation[];
          setCitations((prev) => {
            const seen = new Set(prev.map((c) => `${c.docId}:${c.chunkId}`));
            const merged = [...prev];
            for (const c of incoming) {
              const key = `${c.docId}:${c.chunkId}`;
              if (!seen.has(key)) {
                merged.push(c);
                seen.add(key);
              }
            }
            return merged.slice(-24);
          });
          return;
        }

        if (t === 'state') {
          const nextState = String(msg.state || 'listening');
          if (nextState === 'thinking') {
            setUiState('thinking');
            setStateNote(typeof msg.note === 'string' ? msg.note : 'Berpikir…');
          }
          return;
        }

        if (t === 'interrupted') {
          audioEngineRef.current?.stopPlayback();
          setLiveProfDraft('');
          setInterruptionCount((c) => c + 1);
          setStateNote('Interupsi terdeteksi — silakan lanjut berbicara');
          setUiState('listening');
          return;
        }

        if (t === 'turn_complete') {
          setStateNote('');
          if (!audioEngineRef.current?.getIsPlaying()) {
            setUiState('listening');
          }
          return;
        }

        if (t === 'context_updated') {
          onNotify('info', 'Mode atau bahasa Profesor diperbarui langsung tanpa memutus sesi.');
          return;
        }

        if (t === 'session_limit' || t === 'ended') {
          userEndedRef.current = true;
          activeRef.current = false;
          const sid = (typeof msg.sessionId === 'string' && msg.sessionId) || sessionIdRef.current;
          teardownConnection(true);
          setUiState('idle');
          setStateNote('');
          if (typeof msg.message === 'string') {
            onNotify('info', msg.message);
          }
          if (sid) {
            void fetchTutorSessionDetail(sid)
              .then((res) => {
                setLastEndedSession(res.session);
                void loadHistory(historySearch);
              })
              .catch(() => {});
          }
          return;
        }

        if (t === 'error') {
          const m = typeof msg.message === 'string' ? msg.message : 'Gangguan pada sesi suara AI.';
          setErrorMsg(m);
          onNotify('error', m);
        }
      };

      ws.onerror = () => {
        // Handled cleanly in onclose
      };

      ws.onclose = () => {
        if (userEndedRef.current || !activeRef.current) return;
        const sid = sessionIdRef.current;
        if (sid && reconnectAttemptRef.current < 3) {
          reconnectAttemptRef.current += 1;
          const delay = 1200 * reconnectAttemptRef.current;
          setUiState('reconnecting');
          setStateNote(`Koneksi terputus. Menyambung ulang (${reconnectAttemptRef.current}/3)…`);
          reconnectTimerRef.current = window.setTimeout(() => {
            if (!userEndedRef.current && activeRef.current) {
              void connectWebSocket(sid);
            }
          }, delay);
        } else {
          activeRef.current = false;
          teardownConnection(true);
          setUiState('error');
          setErrorMsg('Koneksi suara terputus. Sesi telah disimpan otomatis di Riwayat & Evaluasi.');
          if (sid) {
            void fetchTutorSessionDetail(sid)
              .then((res) => {
                setLastEndedSession(res.session);
                void loadHistory(historySearch);
              })
              .catch(() => {});
          }
        }
      };
    },
    [
      focusChapter,
      focusPageInput,
      historySearch,
      language,
      loadHistory,
      mode,
      onNotify,
      selectedDocIds,
      teardownConnection,
      topic,
      voiceName,
    ]
  );

  const handleStartSession = async () => {
    if (!buildWsUrl()) {
      const msg =
        'Live AI Tutor memerlukan server WebSocket persisten. Atur variabel VITE_WS_URL di dashboard Vercel agar mengarah ke backend server.ts Anda.';
      setErrorMsg(msg);
      setUiState('error');
      onNotify('error', msg);
      return;
    }

    setErrorMsg(null);
    setStateNote('Meminta izin mikrofon…');
    setUiState('connecting');
    setLastEndedSession(null);
    setTurns([]);
    setCitations([]);
    setLiveUserDraft('');
    setLiveProfDraft('');
    setElapsedSeconds(0);
    elapsedRef.current = 0;
    setInterruptionCount(0);
    sessionIdRef.current = null;
    setSessionId(null);
    userEndedRef.current = false;
    reconnectAttemptRef.current = 0;

    try {
      const engine = new LiveAudioEngine({
        onMicPcmChunk: (base64, rms) => {
          micLevelRef.current = rms;
          if (!base64 || micMutedRef.current) return;
          const ws = wsRef.current;
          if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'audio', data: base64 }));
          }
        },
        onPlaybackStateChange: (isPlaying) => {
          if (!activeRef.current) return;
          if (isPlaying) {
            setUiState('speaking');
          } else {
            setUiState((prev) => (prev === 'speaking' ? 'listening' : prev));
          }
        },
        onOutputLevel: (level) => {
          outLevelRef.current = level;
        },
      });

      engine.setMicMuted(micMutedRef.current);
      engine.setSpeakerMuted(speakerMutedRef.current);
      engine.setPlaybackRate(playbackSpeedRef.current);
      await engine.startMic();
      audioEngineRef.current = engine;
      activeRef.current = true;
      setStateNote('Menghubungkan ke Profesor AI…');
      await connectWebSocket();
    } catch (err) {
      activeRef.current = false;
      teardownConnection(true);
      const rawMsg = err instanceof Error ? err.message : String(err);
      const friendly = /NotAllowedError|Permission|denied/i.test(rawMsg)
        ? 'Izin mikrofon ditolak browser. Aktifkan akses mikrofon pada bilah alamat lalu coba lagi.'
        : /NotFoundError|Requested device not found/i.test(rawMsg)
        ? 'Perangkat mikrofon tidak ditemukan pada komputer/ponsel Anda.'
        : rawMsg;
      setErrorMsg(friendly);
      setUiState('error');
      onNotify('error', friendly);
    }
  };

  const handleEndSession = () => {
    userEndedRef.current = true;
    activeRef.current = false;
    const sid = sessionIdRef.current;
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'end', durationSeconds: elapsedRef.current }));
      setTimeout(() => {
        teardownConnection(true);
        if (sid) {
          void fetchTutorSessionDetail(sid)
            .then((res) => {
              setLastEndedSession(res.session);
              void loadHistory(historySearch);
            })
            .catch(() => {});
        }
      }, 300);
    } else {
      teardownConnection(true);
      if (sid) {
        void fetchTutorSessionDetail(sid)
          .then((res) => {
            setLastEndedSession(res.session);
            void loadHistory(historySearch);
          })
          .catch(() => {});
      }
    }
    setUiState('idle');
    setStateNote('');
    onNotify('success', 'Sesi belajar selesai & tersimpan otomatis.');
  };

  const handleInterruptNow = () => {
    audioEngineRef.current?.stopPlayback();
    setLiveProfDraft('');
    setInterruptionCount((c) => c + 1);
    setUiState('listening');
    setStateNote('Anda menyela Profesor — silakan berbicara.');
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'interrupt' }));
    }
  };

  const handleSendTyped = (e?: React.FormEvent) => {
    e?.preventDefault();
    const clean = typedInput.trim();
    if (!clean) return;
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      onNotify('info', 'Mulai sesi suara terlebih dahulu untuk mengirim pesan ke Profesor AI.');
      return;
    }
    wsRef.current.send(JSON.stringify({ type: 'text', text: clean }));
    setTypedInput('');
    setUiState('thinking');
    setStateNote('Profesor sedang menyusun jawaban lisan…');
  };

  const handleModeChange = (nextMode: TutorTeachingMode) => {
    setMode(nextMode);
    if (activeRef.current && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'update_context', mode: nextMode, language }));
    }
  };

  const handleLanguageChange = (nextLang: SupportedLanguage) => {
    setLanguage(nextLang);
    if (activeRef.current && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'update_context', mode, language: nextLang }));
    }
  };

  const toggleDocSelection = (docId: string) => {
    setSelectedDocIds((prev) =>
      prev.includes(docId) ? prev.filter((id) => id !== docId) : [...prev, docId].slice(0, 5)
    );
  };

  const handleEvaluateSession = async (targetId: string) => {
    setEvaluating(true);
    try {
      const res = await evaluateTutorSessionApi(targetId);
      setLastEndedSession((prev) => (prev?.id === targetId ? res.session : prev));
      setViewedSession((prev) => (prev?.id === targetId ? res.session : prev));
      void loadHistory(historySearch);
      onNotify('success', 'Evaluasi pemahaman AI selesai dibuat.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal membuat evaluasi sesi.');
    } finally {
      setEvaluating(false);
    }
  };

  const handleOpenHistorySession = async (summary: TutorSessionSummary) => {
    try {
      const res = await fetchTutorSessionDetail(summary.id);
      setViewedSession(res.session);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal membuka detail sesi.');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const targetId = deleteTarget.id;
    setDeleteTarget(null);
    try {
      await deleteTutorSessionApi(targetId);
      setHistoryList((prev) => prev.filter((s) => s.id !== targetId));
      if (viewedSession?.id === targetId) setViewedSession(null);
      if (lastEndedSession?.id === targetId) setLastEndedSession(null);
      onNotify('success', 'Riwayat sesi berhasil dihapus.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menghapus sesi.');
    }
  };

  const isActive =
    uiState === 'connecting' ||
    uiState === 'listening' ||
    uiState === 'thinking' ||
    uiState === 'speaking' ||
    uiState === 'reconnecting';

  const statusMeta = {
    idle: { label: 'Siap Memulai Sesi', dot: 'bg-zinc-500', ring: 'border-white/[0.12]' },
    connecting: { label: 'Menghubungkan…', dot: 'bg-amber-400 animate-pulse', ring: 'border-amber-400/60' },
    listening: { label: 'Mendengarkan Anda', dot: 'bg-emerald-400 animate-pulse', ring: 'border-emerald-400/70' },
    thinking: { label: 'Profesor Berpikir', dot: 'bg-violet-400 animate-pulse', ring: 'border-violet-400/70' },
    speaking: { label: 'Profesor Berbicara', dot: 'bg-blue-400 animate-pulse', ring: 'border-blue-400/80' },
    reconnecting: { label: 'Menyambung Ulang…', dot: 'bg-amber-400 animate-ping', ring: 'border-amber-400/70' },
    error: { label: 'Perlu Sambung Ulang', dot: 'bg-red-500', ring: 'border-red-500/60' },
  }[uiState];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100">
            Live AI Tutor
          </h1>
          <p className="text-sm text-slate-600 dark:text-zinc-400 mt-1">
            Profesor pribadi AI dua arah real-time: mendengarkan, mengajar, menyela secara natural, dan merujuk kitab Anda.
          </p>
        </div>

        <div className="inline-flex p-1 rounded-xl bg-slate-200/70 dark:bg-[#12141C] border border-slate-200 dark:border-white/[0.06] self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setActiveTab('studio')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
              activeTab === 'studio'
                ? 'bg-white dark:bg-indigo-600 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <AudioLines className="w-3.5 h-3.5" />
            <span>Ruang Belajar</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('history');
              void loadHistory(historySearch);
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
              activeTab === 'history'
                ? 'bg-white dark:bg-indigo-600 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>Riwayat & Evaluasi</span>
            {historyList.length > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-black/10 dark:bg-white/15 text-[10px] tabular-nums">
                {historyList.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {liveConfigured === false && (
        <div className="p-4 rounded-xl border border-amber-500/30 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
          <WifiOff className="w-4 h-4 shrink-0" />
          <span>Layanan suara real-time belum aktif di server. Periksa konfigurasi Secrets aplikasi.</span>
        </div>
      )}

      {activeTab === 'studio' ? (
        <div className="space-y-6">
          {/* Main Stage Grid */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
            {/* Left: Voice Professor Stage */}
            <section className="xl:col-span-7 flex flex-col justify-between p-6 sm:p-8 rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#0C0E16] relative overflow-hidden">
              {/* Top status strip */}
              <div className="flex flex-wrap items-center justify-between gap-3 z-10">
                <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] text-xs font-medium text-slate-700 dark:text-zinc-200">
                  <span className={`w-2 h-2 rounded-full ${statusMeta.dot}`} />
                  <span>{statusMeta.label}</span>
                </div>

                <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-zinc-400">
                  {isActive && (
                    <span className="inline-flex items-center gap-1.5 font-mono tabular-nums text-slate-700 dark:text-zinc-200">
                      <Clock className="w-3.5 h-3.5 text-indigo-400" />
                      {formatTimer(elapsedSeconds)}
                    </span>
                  )}
                  {interruptionCount > 0 && (
                    <span className="tabular-nums text-[11px] px-2 py-0.5 rounded bg-violet-500/10 text-violet-600 dark:text-violet-300 border border-violet-500/20">
                      {interruptionCount}x sela
                    </span>
                  )}
                </div>
              </div>

              {/* Avatar & Glow */}
              <div className="flex flex-col items-center my-8 z-10">
                <div className="relative">
                  <div
                    className={`absolute -inset-6 rounded-full blur-2xl transition-all duration-300 bg-gradient-to-tr from-violet-600/35 via-indigo-500/25 to-blue-500/35 ${
                      uiState === 'speaking'
                        ? 'opacity-100 scale-110'
                        : uiState === 'listening'
                        ? 'opacity-70 scale-105'
                        : 'opacity-25 scale-95'
                    }`}
                    aria-hidden="true"
                  />
                  <div
                    className={`relative w-36 h-36 sm:w-44 sm:h-44 rounded-full overflow-hidden border-2 transition-all duration-300 ${statusMeta.ring}`}
                    style={{
                      transform:
                        uiState === 'speaking' || uiState === 'listening'
                          ? `scale(${1 + Math.min(0.06, audioLevel * 0.08)})`
                          : undefined,
                    }}
                  >
                    <SafeImage
                      src={ASSET_PATHS.tutorAvatar}
                      alt="Avatar Profesor AI"
                      fallbackTitle="Profesor AI"
                      className="w-full h-full object-cover object-top"
                    />
                  </div>
                </div>

                <h2 className="text-lg font-semibold text-slate-900 dark:text-zinc-100 mt-5">
                  {VOICE_OPTIONS.find((v) => v.value === voiceName)?.label || 'Profesor AI'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1 text-center max-w-md">
                  {stateNote ||
                    (isActive
                      ? 'Mode percakapan bebas aktif — langsung bicara tanpa menekan tombol kirim.'
                      : 'Pilih mode belajar, bahasa, dan dokumen bila perlu, lalu mulai sesi suara dua arah.')}
                </p>

                {/* Live Audio Waveform */}
                <div
                  className="w-full max-w-md h-16 flex items-center justify-center gap-1 mt-6"
                  aria-label="Visualisasi gelombang suara real-time"
                >
                  {Array.from({ length: BAR_COUNT }).map((_, idx) => {
                    const centerDist = Math.abs(idx - (BAR_COUNT - 1) / 2) / ((BAR_COUNT - 1) / 2);
                    const envelope = Math.max(0.18, 1 - centerDist * 0.78);
                    const wavePhase = Math.sin(idx * 0.75 + elapsedSeconds * 2 + audioLevel * 12) * 0.22;
                    const activeHeight = isActive
                      ? Math.max(16, Math.min(100, Math.round((0.16 + audioLevel * 0.95 + Math.abs(wavePhase) * Math.max(0.2, audioLevel)) * envelope * 100)))
                      : Math.max(12, Math.round(envelope * 26));
                    const barColor =
                      uiState === 'speaking'
                        ? 'bg-gradient-to-t from-violet-500 via-indigo-400 to-blue-400'
                        : uiState === 'listening'
                        ? 'bg-gradient-to-t from-emerald-500 to-teal-300'
                        : uiState === 'thinking'
                        ? 'bg-gradient-to-t from-violet-600 to-fuchsia-400'
                        : 'bg-slate-300 dark:bg-zinc-700/80';

                    return (
                      <div
                        key={idx}
                        className={`w-1.5 rounded-full transition-[height,background-color] duration-75 ${barColor}`}
                        style={{ height: `${activeHeight}%` }}
                      />
                    );
                  })}
                </div>
              </div>

              {errorMsg && (
                <div className="mb-4 p-3 rounded-xl border border-red-500/30 bg-red-500/10 text-xs text-red-700 dark:text-red-300 z-10">
                  {errorMsg}
                </div>
              )}

              {/* Primary Control Bar */}
              <div className="flex flex-wrap items-center justify-center gap-2.5 z-10">
                {!isActive ? (
                  <button
                    type="button"
                    disabled={liveConfigured === false}
                    onClick={() => void handleStartSession()}
                    className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 disabled:opacity-40 text-white text-sm font-medium shadow-lg shadow-indigo-950/30 transition-all whitespace-nowrap"
                  >
                    <Mic className="w-4 h-4" />
                    <span>Mulai Sesi Suara</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => setMicMuted((m) => !m)}
                      className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-medium border transition-colors whitespace-nowrap ${
                        micMuted
                          ? 'border-amber-500/50 bg-amber-500/15 text-amber-700 dark:text-amber-200'
                          : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      }`}
                    >
                      {micMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                      <span>{micMuted ? 'Mic Dibisukan' : 'Mic Aktif'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setSpeakerMuted((s) => !s)}
                      className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-medium border transition-colors whitespace-nowrap ${
                        speakerMuted
                          ? 'border-amber-500/50 bg-amber-500/15 text-amber-700 dark:text-amber-200'
                          : 'border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800'
                      }`}
                    >
                      {speakerMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                      <span>{speakerMuted ? 'Unmute' : 'Mute'}</span>
                    </button>

                    {uiState === 'speaking' && (
                      <button
                        type="button"
                        onClick={handleInterruptNow}
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-medium border border-violet-500/40 bg-violet-500/15 text-violet-700 dark:text-violet-200 hover:bg-violet-500/25 transition-colors whitespace-nowrap"
                      >
                        <Hand className="w-3.5 h-3.5" />
                        <span>Sela AI</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={handleEndSession}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-medium transition-colors whitespace-nowrap"
                    >
                      <PhoneOff className="w-4 h-4" />
                      <span>Akhiri Sesi</span>
                    </button>
                  </>
                )}
              </div>

              {/* Speed & Language quick strip */}
              <div className="mt-5 pt-4 border-t border-slate-200 dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-3 z-10">
                <div className="flex items-center gap-2">
                  <Languages className="w-3.5 h-3.5 text-slate-400" />
                  <select
                    aria-label="Bahasa Tutor"
                    value={language}
                    onChange={(e) => handleLanguageChange(e.target.value as SupportedLanguage)}
                    className="text-xs rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#12141C] text-slate-800 dark:text-zinc-100 px-2.5 py-1.5"
                  >
                    {LANG_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
                  <span>Kecepatan suara:</span>
                  <select
                    aria-label="Kecepatan suara AI"
                    value={playbackSpeed}
                    onChange={(e) => setPlaybackSpeed(Number(e.target.value))}
                    className="text-xs rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#12141C] text-slate-800 dark:text-zinc-100 px-2 py-1.5 tabular-nums"
                  >
                    {SPEED_OPTIONS.map((sp) => (
                      <option key={sp} value={sp}>
                        {sp.toFixed(sp === 1 ? 1 : sp === 1.15 ? 2 : 1)}x
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </section>

            {/* Right: Live Transcript + References */}
            <section className="xl:col-span-5 flex flex-col rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219] overflow-hidden min-h-[440px] max-h-[620px]">
              <div className="flex items-center justify-between gap-2 px-5 py-3.5 border-b border-slate-200 dark:border-white/[0.06] shrink-0">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                    Transkrip Langsung
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                    Otomatis tersimpan ke riwayat sesi
                  </p>
                </div>
                {sessionId && (
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 border border-indigo-500/20">
                    {sessionId}
                  </span>
                )}
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {turns.length === 0 && !liveUserDraft && !liveProfDraft ? (
                  <div className="h-full flex flex-col items-center justify-center text-center py-10 px-4">
                    <AudioLines className="w-8 h-8 text-indigo-500/50 mb-3" />
                    <p className="text-sm font-medium text-slate-700 dark:text-zinc-300">
                      Transkrip percakapan akan muncul di sini
                    </p>
                    <p className="text-xs text-slate-500 dark:text-zinc-500 max-w-xs mt-1 leading-relaxed">
                      Tekan <strong>Mulai Sesi Suara</strong> dan berbicara langsung. Anda juga dapat menyela Profesor kapan saja untuk bertanya balik.
                    </p>
                  </div>
                ) : (
                  <>
                    {turns.map((turn) => {
                      const isAr = ARABIC_RE.test(turn.text);
                      const isUser = turn.role === 'user';
                      return (
                        <div
                          key={turn.id}
                          className={`p-3 rounded-xl border text-xs leading-relaxed ${
                            isUser
                              ? 'ml-6 bg-indigo-600/10 border-indigo-500/25 text-slate-800 dark:text-zinc-100'
                              : 'mr-4 bg-slate-50 dark:bg-white/[0.03] border-slate-200 dark:border-white/[0.07] text-slate-800 dark:text-zinc-200'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span
                              className={`text-[11px] font-semibold ${
                                isUser ? 'text-indigo-600 dark:text-indigo-300' : 'text-violet-600 dark:text-violet-300'
                              }`}
                            >
                              {isUser ? 'Anda' : 'Profesor AI'}
                              {turn.interrupted ? ' · disela' : ''}
                            </span>
                            <span className="text-[10px] font-mono tabular-nums text-slate-400">
                              {new Date(turn.timestamp).toLocaleTimeString('id-ID', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                          <p
                            dir={isAr ? 'rtl' : 'ltr'}
                            className={`whitespace-pre-wrap ${isAr ? 'font-arabic text-base leading-loose' : ''}`}
                          >
                            {turn.text}
                          </p>

                          {turn.citations && turn.citations.length > 0 && (
                            <div className="mt-2 pt-2 border-t border-slate-200/70 dark:border-white/[0.06] flex flex-wrap gap-1.5">
                              {turn.citations.map((cit, i) => (
                                <button
                                  key={`${cit.docId}-${cit.chunkId}-${i}`}
                                  type="button"
                                  onClick={() => onViewSource(cit.docId, cit.pageStart)}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/25 text-[10px] font-medium text-blue-700 dark:text-blue-300"
                                >
                                  <BookOpen className="w-2.5 h-2.5" />
                                  <span>
                                    {cit.documentTitle.slice(0, 18)} · Hal {cit.pageStart}
                                  </span>
                                  <ExternalLink className="w-2.5 h-2.5" />
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {liveUserDraft && (
                      <div className="ml-6 p-3 rounded-xl border border-dashed border-emerald-500/40 bg-emerald-500/5 text-xs text-slate-700 dark:text-zinc-200">
                        <span className="text-[10px] font-semibold text-emerald-500 block mb-1">
                          Anda (sedang berbicara…)
                        </span>
                        <p dir={ARABIC_RE.test(liveUserDraft) ? 'rtl' : 'ltr'}>{liveUserDraft}</p>
                      </div>
                    )}

                    {liveProfDraft && (
                      <div className="mr-4 p-3 rounded-xl border border-dashed border-blue-500/40 bg-blue-500/5 text-xs text-slate-700 dark:text-zinc-200">
                        <span className="text-[10px] font-semibold text-blue-400 block mb-1">
                          Profesor AI (berbicara…)
                        </span>
                        <p
                          dir={ARABIC_RE.test(liveProfDraft) ? 'rtl' : 'ltr'}
                          className={ARABIC_RE.test(liveProfDraft) ? 'font-arabic text-base leading-loose' : ''}
                        >
                          {liveProfDraft}
                        </p>
                      </div>
                    )}
                    <div ref={transcriptEndRef} />
                  </>
                )}
              </div>

              {/* Active RAG citation strip */}
              {citations.length > 0 && (
                <div className="px-4 py-2.5 border-t border-slate-200 dark:border-white/[0.06] bg-slate-50/70 dark:bg-white/[0.02] flex items-center gap-2 overflow-x-auto shrink-0">
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 shrink-0">
                    Rujukan:
                  </span>
                  {citations.slice(-6).map((c, idx) => (
                    <button
                      key={`${c.docId}-${c.chunkId}-${idx}`}
                      type="button"
                      onClick={() => onViewSource(c.docId, c.pageStart)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white dark:bg-[#161925] border border-slate-200 dark:border-white/[0.08] hover:border-indigo-500/50 text-[10px] text-slate-700 dark:text-zinc-200 whitespace-nowrap shrink-0"
                    >
                      <BookOpen className="w-3 h-3 text-indigo-400" />
                      <span>
                        {c.documentTitle.slice(0, 20)} · Hal {c.pageStart}
                        {c.pageEnd > c.pageStart ? `–${c.pageEnd}` : ''}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {/* Optional typed message inside active voice session */}
              <form
                onSubmit={handleSendTyped}
                className="p-3 border-t border-slate-200 dark:border-white/[0.06] flex items-center gap-2 shrink-0"
              >
                <input
                  type="text"
                  value={typedInput}
                  onChange={(e) => setTypedInput(e.target.value)}
                  disabled={!isActive}
                  placeholder={
                    isActive
                      ? 'Ketik pertanyaan / tempel teks Arab (opsional)…'
                      : 'Mulai sesi suara untuk mengaktifkan input…'
                  }
                  className="flex-1 min-w-0 text-xs rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#0B0D14] text-slate-900 dark:text-zinc-100 px-3 py-2 disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={!isActive || !typedInput.trim()}
                  aria-label="Kirim pertanyaan ke Profesor"
                  className="p-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white transition-colors shrink-0"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </section>
          </div>

          {/* Post-Session Evaluation Panel */}
          {lastEndedSession && (
            <TutorEvaluationCard
              evaluation={lastEndedSession.evaluation}
              evaluating={evaluating}
              canEvaluate={lastEndedSession.turns.length > 0}
              onEvaluate={() => void handleEvaluateSession(lastEndedSession.id)}
            />
          )}

          {/* Setup Controls: 6 Modes, Voice, Document Picker */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Teaching Modes */}
            <div className="lg:col-span-6 p-5 rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                  Mode Mengajar Interaktif
                </h3>
                {isActive && (
                  <span className="text-[11px] text-emerald-500">Dapat diubah langsung</span>
                )}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {MODE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => handleModeChange(opt.value)}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      mode === opt.value
                        ? 'border-indigo-500 bg-indigo-500/12 text-slate-900 dark:text-white'
                        : 'border-slate-200 dark:border-white/[0.07] bg-slate-50/50 dark:bg-white/[0.02] text-slate-700 dark:text-zinc-300 hover:border-indigo-500/40'
                    }`}
                  >
                    <p className="text-xs font-semibold">{opt.label}</p>
                    <p className="text-[10px] text-slate-500 dark:text-zinc-400 mt-0.5 leading-snug">
                      {opt.desc}
                    </p>
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-zinc-400 mb-1">
                    Suara Profesor
                  </label>
                  <select
                    value={voiceName}
                    disabled={isActive}
                    onChange={(e) => setVoiceName(e.target.value as TutorVoiceName)}
                    className="w-full text-xs rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#0B0D14] text-slate-900 dark:text-zinc-100 px-3 py-2 disabled:opacity-50"
                  >
                    {VOICE_OPTIONS.map((v) => (
                      <option key={v.value} value={v.value}>
                        {v.label} — {v.desc}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-zinc-400 mb-1">
                    Topik Sesi (opsional)
                  </label>
                  <input
                    type="text"
                    value={topic}
                    disabled={isActive}
                    onChange={(e) => setTopic(e.target.value)}
                    placeholder="Misal: Ushul Fiqih / Nahwu Dasar"
                    className="w-full text-xs rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#0B0D14] text-slate-900 dark:text-zinc-100 px-3 py-2 disabled:opacity-50"
                  />
                </div>
              </div>
            </div>

            {/* Document-Aware RAG Selector */}
            <div className="lg:col-span-6 p-5 rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                  Dokumen / Kitab Acuan (RAG)
                </h3>
                <span className="text-[11px] text-slate-500 dark:text-zinc-400">
                  {selectedDocIds.length === 0 ? 'Diskusi umum' : `${selectedDocIds.length} dipilih`}
                </span>
              </div>

              {readyDocs.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-zinc-400 p-4 rounded-xl border border-dashed border-slate-300 dark:border-white/[0.1] leading-relaxed">
                  Belum ada dokumen yang selesai diproses. Unggah PDF, kitab, atau catatan pada menu Upload Materi agar Profesor dapat mengajar berdasarkan halaman asli buku Anda.
                </p>
              ) : (
                <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                  {readyDocs.map((doc) => {
                    const checked = selectedDocIds.includes(doc.id);
                    return (
                      <label
                        key={doc.id}
                        className={`flex items-center gap-2.5 px-3 py-2 rounded-lg border cursor-pointer text-xs transition-colors ${
                          checked
                            ? 'border-indigo-500/60 bg-indigo-500/10 text-slate-900 dark:text-white'
                            : 'border-slate-200 dark:border-white/[0.06] hover:bg-slate-50 dark:hover:bg-white/[0.03] text-slate-700 dark:text-zinc-300'
                        } ${isActive ? 'opacity-60 pointer-events-none' : ''}`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={isActive}
                          onChange={() => toggleDocSelection(doc.id)}
                          className="rounded border-zinc-600 text-indigo-600"
                        />
                        <span className="truncate flex-1 font-medium">{doc.title}</span>
                        <span className="text-[10px] text-slate-400 shrink-0 tabular-nums">
                          {doc.totalPages || doc.pagesOrItems || 0} hal
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-zinc-400 mb-1">
                    Fokus Bab / Subbab (opsional)
                  </label>
                  <input
                    type="text"
                    value={focusChapter}
                    disabled={isActive}
                    onChange={(e) => setFocusChapter(e.target.value)}
                    placeholder="Misal: Bab Qiyas"
                    className="w-full text-xs rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#0B0D14] text-slate-900 dark:text-zinc-100 px-3 py-2 disabled:opacity-50"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-zinc-400 mb-1">
                    Fokus Halaman (opsional)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={focusPageInput}
                    disabled={isActive}
                    onChange={(e) => setFocusPageInput(e.target.value)}
                    placeholder="Misal: 12"
                    className="w-full text-xs rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#0B0D14] text-slate-900 dark:text-zinc-100 px-3 py-2 disabled:opacity-50"
                  />
                </div>
              </div>
            </div>
          </section>

          {/* Arabic Live Tutor honest capability note */}
          {language === 'ar' && (
            <div className="p-4 rounded-xl border border-violet-500/25 bg-violet-500/5 text-xs text-slate-700 dark:text-zinc-300 leading-relaxed flex items-start gap-2.5">
              <Sparkles className="w-4 h-4 text-violet-400 shrink-0 mt-0.5" />
              <div>
                <strong className="text-slate-900 dark:text-zinc-100">Arabic Live Tutor aktif: </strong>
                Profesor akan berbicara bahasa Arab fasih, membantu mufrodat, nahwu, sharaf, i'rab, dan membaca teks kitab.
                <span className="text-slate-500 dark:text-zinc-400">
                  {' '}Catatan: koreksi tata bahasa, kosakata, dan harakat akhir akurat; untuk koreksi fonetik makharijul huruf tingkat sangat halus tetap memiliki keterbatasan dibanding guru tatap muka.
                </span>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* History & Evaluation Tab */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left list */}
          <div className="lg:col-span-5 space-y-3">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Cari sesi, topik, atau kitab…"
                  className="w-full text-xs rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219] text-slate-900 dark:text-zinc-100 pl-9 pr-3 py-2.5"
                />
              </div>
              <button
                type="button"
                onClick={() => void loadHistory(historySearch)}
                aria-label="Muat ulang riwayat"
                className="p-2.5 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219] text-slate-600 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-white/[0.04]"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${historyLoading ? 'animate-spin' : ''}`} />
              </button>
            </div>

            {historyLoading && historyList.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Memuat riwayat sesi…</span>
              </div>
            ) : historyList.length === 0 ? (
              <div className="p-8 rounded-2xl border border-dashed border-slate-300 dark:border-white/[0.1] text-center">
                <p className="text-sm font-medium text-slate-700 dark:text-zinc-300">
                  Belum ada riwayat sesi suara
                </p>
                <p className="text-xs text-slate-500 dark:text-zinc-500 mt-1">
                  Mulai sesi pertama di tab Ruang Belajar agar percakapan dan evaluasi tersimpan di sini.
                </p>
              </div>
            ) : (
              <div className="space-y-2 max-h-[640px] overflow-y-auto pr-1">
                {historyList.map((item) => {
                  const selected = viewedSession?.id === item.id;
                  return (
                    <div
                      key={item.id}
                      onClick={() => void handleOpenHistorySession(item)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') void handleOpenHistorySession(item);
                      }}
                      className={`p-4 rounded-xl border cursor-pointer transition-all ${
                        selected
                          ? 'border-indigo-500 bg-indigo-500/10'
                          : 'border-slate-200 dark:border-white/[0.07] bg-white dark:bg-[#101219] hover:border-indigo-500/40'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 dark:text-zinc-100 truncate">
                            {item.title}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                            {formatDateTime(item.startedAt)} · {formatDuration(item.durationSeconds)}
                          </p>
                        </div>
                        <button
                          type="button"
                          aria-label="Hapus sesi"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDeleteTarget(item);
                          }}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-400 hover:bg-red-500/10 shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 mt-2.5 text-[10px]">
                        <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-zinc-300 uppercase">
                          {item.mode}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-zinc-300 uppercase">
                          {item.language}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-zinc-300 tabular-nums">
                          {item.turnCount} giliran
                        </span>
                        {item.masteryScore !== null && (
                          <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold tabular-nums">
                            Skor {item.masteryScore}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right detail view */}
          <div className="lg:col-span-7 space-y-4">
            {!viewedSession ? (
              <div className="p-12 rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219] text-center">
                <History className="w-8 h-8 text-slate-400 mx-auto mb-3" />
                <p className="text-sm font-medium text-slate-700 dark:text-zinc-300">
                  Pilih salah satu sesi untuk melihat transkrip & evaluasi
                </p>
              </div>
            ) : (
              <>
                <div className="p-5 rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219]">
                  <h3 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
                    {viewedSession.title}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1">
                    {formatDateTime(viewedSession.startedAt)} · Durasi {formatDuration(viewedSession.durationSeconds)} · Mode {viewedSession.mode.toUpperCase()} · {viewedSession.interruptionCount} interupsi
                  </p>
                  {viewedSession.documentTitles.length > 0 && (
                    <p className="text-xs text-indigo-600 dark:text-indigo-300 mt-2">
                      Dokumen: {viewedSession.documentTitles.join(', ')}
                    </p>
                  )}
                </div>

                <TutorEvaluationCard
                  evaluation={viewedSession.evaluation}
                  evaluating={evaluating}
                  canEvaluate={viewedSession.turns.length > 0}
                  onEvaluate={() => void handleEvaluateSession(viewedSession.id)}
                />

                <div className="rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219] overflow-hidden">
                  <div className="px-5 py-3 border-b border-slate-200 dark:border-white/[0.06] text-xs font-semibold text-slate-700 dark:text-zinc-300">
                    Transkrip Lengkap ({viewedSession.turns.length} giliran)
                  </div>
                  <div className="p-4 space-y-2.5 max-h-[420px] overflow-y-auto">
                    {viewedSession.turns.length === 0 ? (
                      <p className="text-xs text-slate-500 text-center py-6">Tidak ada transkrip terekam pada sesi ini.</p>
                    ) : (
                      viewedSession.turns.map((turn) => {
                        const isAr = ARABIC_RE.test(turn.text);
                        return (
                          <div
                            key={turn.id}
                            className={`p-3 rounded-xl border text-xs leading-relaxed ${
                              turn.role === 'user'
                                ? 'bg-indigo-500/8 border-indigo-500/20'
                                : 'bg-slate-50 dark:bg-white/[0.03] border-slate-200 dark:border-white/[0.06]'
                            }`}
                          >
                            <div className="flex items-center justify-between mb-1">
                              <span className="font-semibold text-[11px] text-slate-700 dark:text-zinc-300">
                                {turn.role === 'user' ? 'Anda' : 'Profesor AI'}
                                {turn.interrupted ? ' · disela' : ''}
                              </span>
                              <span className="text-[10px] font-mono text-slate-400">
                                {new Date(turn.timestamp).toLocaleTimeString('id-ID')}
                              </span>
                            </div>
                            <p
                              dir={isAr ? 'rtl' : 'ltr'}
                              className={`whitespace-pre-wrap text-slate-700 dark:text-zinc-200 ${
                                isAr ? 'font-arabic text-base leading-loose' : ''
                              }`}
                            >
                              {turn.text}
                            </p>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Hapus Riwayat Sesi?"
        description={`Sesi "${deleteTarget?.title ?? ''}" beserta transkrip dan evaluasinya akan dihapus permanen.`}
        confirmLabel="Hapus"
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
