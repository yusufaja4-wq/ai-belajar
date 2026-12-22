import { useEffect, useState } from 'react';
import {
  BarChart3,
  Calendar,
  Flame,
  LayoutDashboard,
  RefreshCcw,
  Route,
  Save,
  Settings2,
  Sparkles,
  Target,
  X,
} from 'lucide-react';
import { fetchPersonalOverview, updatePersonalProfileApi } from '../lib/apiClient';
import { SmartCalendarPanel, StudyPlannerPanel } from '../components/personal/PersonalPlannerCalendar';
import { GoalsPanel, LearningPathPanel } from '../components/personal/PersonalPathGoals';
import { AnalyticsPanel, HabitsPanel } from '../components/personal/PersonalHabitsAnalytics';
import { DailyReviewPanel } from '../components/personal/PersonalDailyWeakness';
import type {
  LearningStyle,
  PersonalOverviewResponse,
  PreferredStudyTime,
  RouteId,
  SkillLevel,
  StudyDocument,
} from '../types';

type TabId =
  | 'overview'
  | 'planner'
  | 'calendar'
  | 'path'
  | 'goals'
  | 'habits'
  | 'analytics'
  | 'daily';

const TABS: Array<{ id: TabId; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'My Dashboard', icon: LayoutDashboard },
  { id: 'planner', label: 'Study Planner', icon: Sparkles },
  { id: 'calendar', label: 'Calendar', icon: Calendar },
  { id: 'path', label: 'Learning Path', icon: Route },
  { id: 'goals', label: 'My Goals', icon: Target },
  { id: 'habits', label: 'Study Habits', icon: Flame },
  { id: 'analytics', label: 'Progress Analytics', icon: BarChart3 },
  { id: 'daily', label: 'Daily Review', icon: RefreshCcw },
];

interface PersonalLearningPageProps {
  documents: StudyDocument[];
  onNavigate: (route: RouteId) => void;
  onNotify: (type: 'success' | 'info' | 'error', text: string) => void;
}

export function PersonalLearningPage({
  documents,
  onNavigate,
  onNotify,
}: PersonalLearningPageProps) {
  const [tab, setTab] = useState<TabId>('overview');
  const [data, setData] = useState<PersonalOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [editProfile, setEditProfile] = useState(false);

  // Profile form state
  const [pSubjects, setPSubjects] = useState('');
  const [pGoals, setPGoals] = useState('');
  const [pLevel, setPLevel] = useState<SkillLevel>('intermediate');
  const [pDailyMin, setPDailyMin] = useState(45);
  const [pWeeklySess, setPWeeklySess] = useState(5);
  const [pPrefTime, setPPrefTime] = useState<PreferredStudyTime>('evening');
  const [pStyle, setPStyle] = useState<LearningStyle>('mixed');
  const [pWeakNotes, setPWeakNotes] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetchPersonalOverview();
      setData(res);
      setPSubjects(res.profile.subjects.join(', '));
      setPGoals(res.profile.targetGoals);
      setPLevel(res.profile.skillLevel);
      setPDailyMin(res.profile.dailyStudyMinutes);
      setPWeeklySess(res.profile.weeklyTargetSessions);
      setPPrefTime(res.profile.preferredTime);
      setPStyle(res.profile.learningStyle);
      setPWeakNotes(res.profile.weakFocusNotes);
    } catch {
      onNotify('error', 'Gagal memuat Personal Learning System.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSaveProfile = async () => {
    try {
      const res = await updatePersonalProfileApi({
        subjects: pSubjects.split(',').map((s) => s.trim()).filter(Boolean),
        targetGoals: pGoals.trim(),
        skillLevel: pLevel,
        dailyStudyMinutes: pDailyMin,
        weeklyTargetSessions: pWeeklySess,
        preferredTime: pPrefTime,
        learningStyle: pStyle,
        weakFocusNotes: pWeakNotes.trim(),
      });
      setData((prev) => (prev ? { ...prev, profile: res.profile } : prev));
      setEditProfile(false);
      onNotify('success', 'Profil belajar pribadi disimpan.');
    } catch {
      onNotify('error', 'Gagal menyimpan profil belajar.');
    }
  };

  if (loading || !data) {
    return (
      <div className="py-16 text-center text-xs text-zinc-500">
        Menyiapkan Personal Learning System Anda…
      </div>
    );
  }

  const today = new Date().toISOString().slice(0, 10);
  const todayEvents = data.events.filter((e) => e.date === today);
  const activeGoals = data.goals.filter((g) => g.status === 'active');

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100">
            Personal Learning System
          </h1>
          <p className="text-sm text-slate-600 dark:text-zinc-400 mt-1">
            Manajer pembelajaran pribadi Anda — jadwal, target, jalur belajar, kebiasaan, dan deteksi kelemahan berbasis data nyata.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setEditProfile((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-zinc-700 bg-[#12141C] text-zinc-200 hover:bg-zinc-800 shrink-0"
        >
          <Settings2 className="w-3.5 h-3.5" />
          <span>Profil Belajar</span>
        </button>
      </div>

      {/* Editable Personal Learning Profile */}
      {editProfile && (
        <section className="rounded-2xl border border-indigo-500/30 bg-[#10121C] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-zinc-100">Personal Learning Profile</h2>
            <button type="button" onClick={() => setEditProfile(false)} className="text-zinc-400 hover:text-white">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              type="text"
              value={pSubjects}
              onChange={(e) => setPSubjects(e.target.value)}
              placeholder="Mata pelajaran (pisahkan koma)"
              className="md:col-span-2 rounded-lg border border-zinc-700 bg-[#161923] px-3 py-2 text-xs text-zinc-100"
            />
            <select
              value={pLevel}
              onChange={(e) => setPLevel(e.target.value as SkillLevel)}
              className="rounded-lg border border-zinc-700 bg-[#161923] px-3 py-2 text-xs text-zinc-100"
            >
              <option value="beginner">Pemula (Beginner)</option>
              <option value="intermediate">Menengah (Intermediate)</option>
              <option value="advanced">Lanjut (Advanced)</option>
            </select>
            <input
              type="number"
              min={10}
              max={600}
              value={pDailyMin}
              onChange={(e) => setPDailyMin(Number(e.target.value) || 45)}
              placeholder="Target menit/hari"
              className="rounded-lg border border-zinc-700 bg-[#161923] px-3 py-2 text-xs text-zinc-100"
            />
            <select
              value={pPrefTime}
              onChange={(e) => setPPrefTime(e.target.value as PreferredStudyTime)}
              className="rounded-lg border border-zinc-700 bg-[#161923] px-3 py-2 text-xs text-zinc-100"
            >
              <option value="morning">Pagi</option>
              <option value="afternoon">Siang</option>
              <option value="evening">Sore / Petang</option>
              <option value="night">Malam</option>
            </select>
            <select
              value={pStyle}
              onChange={(e) => setPStyle(e.target.value as LearningStyle)}
              className="rounded-lg border border-zinc-700 bg-[#161923] px-3 py-2 text-xs text-zinc-100"
            >
              <option value="mixed">Campuran</option>
              <option value="visual">Visual (Mind Map)</option>
              <option value="reading">Membaca &amp; Ringkasan</option>
              <option value="auditory">Audio / Live Tutor</option>
              <option value="practice">Latihan Soal &amp; Flashcard</option>
            </select>
            <input
              type="number"
              min={1}
              max={30}
              value={pWeeklySess}
              onChange={(e) => setPWeeklySess(Number(e.target.value) || 5)}
              placeholder="Target sesi/minggu"
              className="rounded-lg border border-zinc-700 bg-[#161923] px-3 py-2 text-xs text-zinc-100"
            />
            <input
              type="text"
              value={pGoals}
              onChange={(e) => setPGoals(e.target.value)}
              placeholder="Target belajar utama Anda..."
              className="md:col-span-2 rounded-lg border border-zinc-700 bg-[#161923] px-3 py-2 text-xs text-zinc-100"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => void handleSaveProfile()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 text-white"
            >
              <Save className="w-3.5 h-3.5" /> Simpan Profil
            </button>
          </div>
        </section>
      )}

      {/* 8-Menu Navigation Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-white/[0.06]">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-t-lg whitespace-nowrap border-b-2 transition-colors ${
                active
                  ? 'border-indigo-500 text-indigo-300 bg-indigo-500/10'
                  : 'border-transparent text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Views */}
      {tab === 'overview' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl border border-white/[0.08] bg-[#101219] p-4">
              <p className="text-[11px] text-zinc-400">Study Streak</p>
              <p className="text-2xl font-bold font-mono text-amber-300 mt-1">{data.habits.currentStreakDays} hr</p>
              <p className="text-[10px] text-zinc-500">Konsistensi {data.habits.consistencyPercent}%</p>
            </div>
            <div className="rounded-xl border border-white/[0.08] bg-[#101219] p-4">
              <p className="text-[11px] text-zinc-400">Review SM-2 Hari Ini</p>
              <p className="text-2xl font-bold font-mono text-indigo-300 mt-1">{data.analytics.dueFlashcards}</p>
              <button
                type="button"
                onClick={() => onNavigate('review')}
                className="text-[10px] text-indigo-400 hover:underline"
              >
                Mulai review sekarang →
              </button>
            </div>
            <div className="rounded-xl border border-white/[0.08] bg-[#101219] p-4">
              <p className="text-[11px] text-zinc-400">Target Aktif</p>
              <p className="text-2xl font-bold font-mono text-emerald-300 mt-1">{data.analytics.goalsProgressPercent}%</p>
              <p className="text-[10px] text-zinc-500">{activeGoals.length} aktif · {data.analytics.goalsCompleted} selesai</p>
            </div>
            <div className="rounded-xl border border-white/[0.08] bg-[#101219] p-4">
              <p className="text-[11px] text-zinc-400">Rata-rata Evaluasi</p>
              <p className="text-2xl font-bold font-mono text-zinc-100 mt-1">
                {data.analytics.totalAttempts > 0 ? `${data.analytics.averageScorePercent}%` : '—'}
              </p>
              <p className="text-[10px] text-zinc-500">{data.analytics.totalStudyHours} jam total</p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <section className="rounded-2xl border border-white/[0.08] bg-[#101219] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-zinc-100">Agenda Hari Ini</h2>
                <button type="button" onClick={() => setTab('calendar')} className="text-xs text-indigo-400 hover:underline">
                  Lihat Kalender
                </button>
              </div>
              {todayEvents.length === 0 ? (
                <p className="text-xs text-zinc-500">Belum ada jadwal hari ini. Buat lewat Study Planner atau Calendar.</p>
              ) : (
                <div className="space-y-2">
                  {todayEvents.slice(0, 4).map((ev) => (
                    <div key={ev.id} className="flex items-center justify-between text-xs p-2.5 rounded-lg bg-[#151822]">
                      <span className={ev.completed ? 'line-through text-zinc-500' : 'text-zinc-200'}>{ev.title}</span>
                      <span className="font-mono text-indigo-300">{ev.startTime}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-white/[0.08] bg-[#101219] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-zinc-100">Profil &amp; Fokus Saat Ini</h2>
                <button type="button" onClick={() => setTab('daily')} className="text-xs text-indigo-400 hover:underline">
                  Daily Review
                </button>
              </div>
              <p className="text-xs text-zinc-300">
                <strong>Level:</strong> {data.profile.skillLevel} · <strong>Target:</strong> {data.profile.dailyStudyMinutes} mnt/hari ({data.profile.preferredTime})
              </p>
              <p className="text-xs text-zinc-400">
                <strong>Mata Pelajaran:</strong> {data.profile.subjects.join(', ') || 'Belum diatur'}
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <button type="button" onClick={() => setTab('planner')} className="px-3 py-1.5 text-xs rounded-lg bg-indigo-600 text-white">
                  AI Study Planner
                </button>
                <button type="button" onClick={() => setTab('path')} className="px-3 py-1.5 text-xs rounded-lg border border-zinc-700 text-zinc-200">
                  Learning Path
                </button>
                <button type="button" onClick={() => setTab('daily')} className="px-3 py-1.5 text-xs rounded-lg border border-amber-500/40 text-amber-300">
                  Weakness Detector
                </button>
              </div>
            </section>
          </div>
        </div>
      )}

      {tab === 'planner' && (
        <StudyPlannerPanel
          plan={data.plan}
          onPlanUpdated={(plan) => setData((prev) => (prev ? { ...prev, plan } : prev))}
          onEventsUpdated={(events) => setData((prev) => (prev ? { ...prev, events } : prev))}
          onNotify={onNotify}
        />
      )}

      {tab === 'calendar' && (
        <SmartCalendarPanel
          events={data.events}
          onEventsChange={(events) => setData((prev) => (prev ? { ...prev, events } : prev))}
          onNotify={onNotify}
        />
      )}

      {tab === 'path' && (
        <LearningPathPanel
          paths={data.learningPaths}
          documents={documents}
          onPathsChange={(learningPaths) => setData((prev) => (prev ? { ...prev, learningPaths } : prev))}
          onNotify={onNotify}
        />
      )}

      {tab === 'goals' && (
        <GoalsPanel
          goals={data.goals}
          onGoalsChange={(goals) => setData((prev) => (prev ? { ...prev, goals } : prev))}
          onNotify={onNotify}
        />
      )}

      {tab === 'habits' && (
        <HabitsPanel
          habits={data.habits}
          recentLogs={data.recentLogs}
          onUpdated={(habits, log) =>
            setData((prev) =>
              prev ? { ...prev, habits, recentLogs: [log, ...prev.recentLogs].slice(0, 15) } : prev
            )
          }
          onNotify={onNotify}
        />
      )}

      {tab === 'analytics' && <AnalyticsPanel analytics={data.analytics} />}

      {tab === 'daily' && (
        <DailyReviewPanel
          dailyBrief={data.dailyBrief}
          weaknessReport={data.weaknessReport}
          dueFlashcards={data.analytics.dueFlashcards}
          onBriefUpdated={(dailyBrief) => setData((prev) => (prev ? { ...prev, dailyBrief } : prev))}
          onWeaknessUpdated={(weaknessReport) =>
            setData((prev) => (prev ? { ...prev, weaknessReport } : prev))
          }
          onNavigate={onNavigate}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}
