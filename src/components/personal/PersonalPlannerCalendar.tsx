import { useState } from 'react';
import {
  Bell,
  CalendarPlus,
  CheckCircle2,
  Circle,
  Clock,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  applyStudyPlanTodayApi,
  createCalendarEventApi,
  deleteCalendarEventApi,
  generateStudyPlanApi,
  updateCalendarEventApi,
} from '../../lib/apiClient';
import type {
  CalendarEventType,
  EventPriority,
  StudyCalendarEvent,
  StudyPlanResult,
} from '../../types';

const PRIO_BADGE: Record<EventPriority, string> = {
  high: 'bg-red-500/15 text-red-300',
  medium: 'bg-amber-500/15 text-amber-300',
  low: 'bg-emerald-500/15 text-emerald-300',
};

const TYPE_LABEL: Record<CalendarEventType, string> = {
  study: 'Belajar',
  review: 'Review SM-2',
  quiz: 'Kuis',
  exam: 'Ujian',
  deadline: 'Deadline',
  reading: 'Baca Kitab',
};

interface PlannerProps {
  plan: StudyPlanResult | null;
  onPlanUpdated: (p: StudyPlanResult) => void;
  onEventsUpdated: (evs: StudyCalendarEvent[]) => void;
  onNotify: (type: 'success' | 'info' | 'error', text: string) => void;
}

export function StudyPlannerPanel({
  plan,
  onPlanUpdated,
  onEventsUpdated,
  onNotify,
}: PlannerProps) {
  const [focusNotes, setFocusNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [view, setView] = useState<'daily' | 'weekly' | 'monthly'>('daily');

  const handleGenerate = async () => {
    setLoading(true);
    try {
      const res = await generateStudyPlanApi(focusNotes.trim() || undefined);
      onPlanUpdated(res.plan);
      onNotify('success', 'Rencana belajar AI berhasil diperbarui dari data nyata Anda.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal membuat rencana belajar AI.');
    } finally {
      setLoading(false);
    }
  };

  const handleApplyToday = async () => {
    setApplying(true);
    try {
      const res = await applyStudyPlanTodayApi();
      onEventsUpdated(res.items);
      onNotify('success', `${res.addedCount} jadwal hari ini ditambahkan ke Kalender.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menambahkan ke kalender.');
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-indigo-500/30 bg-[#10121C] p-5 space-y-3">
        <h2 className="text-sm font-semibold text-zinc-100">AI Study Planner</h2>
        <p className="text-xs text-zinc-400">
          Menyusun jadwal harian, mingguan, dan bulanan otomatis berdasarkan profil, target deadline, kelemahan terdeteksi, dan kartu SM-2 yang jatuh tempo.
        </p>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={focusNotes}
            onChange={(e) => setFocusNotes(e.target.value)}
            placeholder="Catatan fokus tambahan (opsional, misal: persiapan ujian Nahwu minggu depan)..."
            className="flex-1 rounded-lg border border-zinc-700 bg-[#161923] px-3 py-2 text-xs text-zinc-100"
          />
          <button
            type="button"
            disabled={loading}
            onClick={() => void handleGenerate()}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-gradient-to-r from-violet-600 to-indigo-600 text-white disabled:opacity-50 shrink-0"
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            <span>{loading ? 'Menyusun Jadwal…' : 'Generate Study Plan'}</span>
          </button>
        </div>
      </div>

      {plan ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex p-1 rounded-lg bg-[#12141C] border border-zinc-800 text-xs">
              {(['daily', 'weekly', 'monthly'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setView(v)}
                  className={`px-3 py-1 rounded-md ${view === v ? 'bg-indigo-600 text-white' : 'text-zinc-400'}`}
                >
                  {v === 'daily' ? 'Harian' : v === 'weekly' ? 'Mingguan' : 'Bulanan'}
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={applying}
              onClick={() => void handleApplyToday()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
            >
              <CalendarPlus className="w-3.5 h-3.5" />
              <span>{applying ? 'Menambahkan…' : 'Masukkan Jadwal Hari Ini ke Kalender'}</span>
            </button>
          </div>

          <p className="text-xs text-zinc-300 bg-[#101219] border border-white/[0.06] rounded-xl p-4 leading-relaxed">
            {plan.summary}
          </p>

          {view === 'daily' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {plan.dailyPlan.map((b, i) => (
                <div key={i} className="rounded-xl border border-white/[0.08] bg-[#101219] p-4 space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-mono text-indigo-300">{b.timeSlot} · {b.durationMinutes} mnt</span>
                    <span className={`px-2 py-0.5 rounded-full ${PRIO_BADGE[b.priority]}`}>{b.priority}</span>
                  </div>
                  <p className="text-sm font-semibold text-zinc-100">{b.topic}</p>
                  <p className="text-[11px] text-zinc-400">{b.subject} · {TYPE_LABEL[b.activityType]}</p>
                  <p className="text-xs text-zinc-400">{b.notes}</p>
                </div>
              ))}
            </div>
          )}

          {view === 'weekly' && (
            <div className="space-y-2">
              {plan.weeklyPlan.map((b, i) => (
                <div key={i} className="rounded-xl border border-white/[0.08] bg-[#101219] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-zinc-100">
                      {b.dayLabel} — {b.topic}
                    </p>
                    <p className="text-[11px] text-zinc-400">{b.subject} · {TYPE_LABEL[b.activityType]} · {b.notes}</p>
                  </div>
                  <span className="text-[11px] font-mono text-indigo-300 shrink-0">{b.durationMinutes} mnt</span>
                </div>
              ))}
            </div>
          )}

          {view === 'monthly' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {plan.monthlyPlan.map((m, i) => (
                <div key={i} className="rounded-xl border border-white/[0.08] bg-[#101219] p-4 space-y-1.5">
                  <p className="text-xs font-semibold text-indigo-300">{m.week}</p>
                  <p className="text-sm font-medium text-zinc-100">{m.focus}</p>
                  <p className="text-xs text-zinc-400"><strong className="text-zinc-200">Target:</strong> {m.milestone}</p>
                  <p className="text-xs text-zinc-400"><strong className="text-zinc-200">Review:</strong> {m.reviewTask}</p>
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="rounded-xl border border-white/[0.08] bg-[#101219] p-4 space-y-1.5">
              <h3 className="text-xs font-semibold text-zinc-200">Penyesuaian Jadwal Otomatis</h3>
              <ul className="list-disc list-inside text-xs text-zinc-400 space-y-1">
                {plan.adaptiveAdjustments.map((a, i) => <li key={i}>{a}</li>)}
              </ul>
            </div>
            <div className="rounded-xl border border-white/[0.08] bg-[#101219] p-4 space-y-1.5">
              <h3 className="text-xs font-semibold text-zinc-200">Jadwal Pengulangan Materi</h3>
              <ul className="list-disc list-inside text-xs text-zinc-400 space-y-1">
                {plan.reviewSchedule.map((r, i) => <li key={i}>{r}</li>)}
              </ul>
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-zinc-700 p-8 text-center text-xs text-zinc-400">
          Belum ada rencana belajar AI. Klik &ldquo;Generate Study Plan&rdquo; untuk menyusun jadwal pribadi Anda.
        </div>
      )}
    </div>
  );
}

interface CalendarProps {
  events: StudyCalendarEvent[];
  onEventsChange: (evs: StudyCalendarEvent[]) => void;
  onNotify: (type: 'success' | 'info' | 'error', text: string) => void;
}

export function SmartCalendarPanel({ events, onEventsChange, onNotify }: CalendarProps) {
  const today = new Date().toISOString().slice(0, 10);
  const [range, setRange] = useState<'daily' | 'weekly' | 'monthly'>('weekly');
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('Umum');
  const [type, setType] = useState<CalendarEventType>('study');
  const [date, setDate] = useState(today);
  const [startTime, setStartTime] = useState('19:00');
  const [duration, setDuration] = useState(45);
  const [priority, setPriority] = useState<EventPriority>('medium');
  const [reminder, setReminder] = useState(15);

  const visibleEvents = events.filter((ev) => {
    const diffDays = Math.floor(
      (new Date(`${ev.date}T00:00:00`).getTime() - new Date(`${today}T00:00:00`).getTime()) / 86_400_000
    );
    if (range === 'daily') return ev.date === today;
    if (range === 'weekly') return diffDays >= -1 && diffDays <= 7;
    return diffDays >= -7 && diffDays <= 31;
  });

  const handleAdd = async () => {
    if (!title.trim()) {
      onNotify('info', 'Judul kegiatan wajib diisi.');
      return;
    }
    try {
      const res = await createCalendarEventApi({
        title: title.trim(),
        subject: subject.trim() || 'Umum',
        type,
        date,
        startTime,
        durationMinutes: duration,
        priority,
        reminderMinutes: reminder,
      });
      onEventsChange(
        [...events, res.item].sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`))
      );
      setTitle('');
      onNotify('success', 'Kegiatan ditambahkan ke kalender.');
    } catch {
      onNotify('error', 'Gagal menambah kegiatan.');
    }
  };

  const handleToggle = async (ev: StudyCalendarEvent) => {
    try {
      const res = await updateCalendarEventApi(ev.id, { completed: !ev.completed });
      onEventsChange(events.map((e) => (e.id === ev.id ? res.item : e)));
    } catch {
      onNotify('error', 'Gagal memperbarui status kegiatan.');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteCalendarEventApi(id);
      onEventsChange(events.filter((e) => e.id !== id));
      onNotify('success', 'Kegiatan dihapus.');
    } catch {
      onNotify('error', 'Gagal menghapus kegiatan.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-white/[0.08] bg-[#101219] p-4 space-y-3">
        <h2 className="text-xs font-semibold text-zinc-100">Tambah Jadwal / Deadline</h2>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Judul kegiatan / deadline..."
            className="sm:col-span-2 rounded-lg border border-zinc-700 bg-[#161923] px-3 py-2 text-xs text-zinc-100"
          />
          <input
            type="text"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Mapel"
            className="rounded-lg border border-zinc-700 bg-[#161923] px-3 py-2 text-xs text-zinc-100"
          />
          <select
            value={type}
            onChange={(e) => setType(e.target.value as CalendarEventType)}
            className="rounded-lg border border-zinc-700 bg-[#161923] px-3 py-2 text-xs text-zinc-100"
          >
            {(Object.keys(TYPE_LABEL) as CalendarEventType[]).map((t) => (
              <option key={t} value={t}>{TYPE_LABEL[t]}</option>
            ))}
          </select>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="rounded-lg border border-zinc-700 bg-[#161923] px-3 py-2 text-xs text-zinc-100"
          />
          <input
            type="time"
            value={startTime}
            onChange={(e) => setStartTime(e.target.value)}
            className="rounded-lg border border-zinc-700 bg-[#161923] px-3 py-2 text-xs text-zinc-100"
          />
          <input
            type="number"
            min={5}
            max={480}
            value={duration}
            onChange={(e) => setDuration(Number(e.target.value) || 45)}
            className="rounded-lg border border-zinc-700 bg-[#161923] px-3 py-2 text-xs text-zinc-100"
            title="Durasi (menit)"
          />
          <div className="flex gap-2">
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as EventPriority)}
              className="flex-1 rounded-lg border border-zinc-700 bg-[#161923] px-2 py-2 text-xs text-zinc-100"
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
            <button
              type="button"
              onClick={() => void handleAdd()}
              className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium rounded-lg bg-indigo-600 text-white shrink-0"
            >
              <Plus className="w-3.5 h-3.5" /> Tambah
            </button>
          </div>
        </div>
        <div className="flex items-center gap-2 text-[11px] text-zinc-400">
          <Bell className="w-3.5 h-3.5 text-indigo-400" />
          <span>Pengingat:</span>
          <input
            type="number"
            min={0}
            max={1440}
            value={reminder}
            onChange={(e) => setReminder(Number(e.target.value) || 0)}
            className="w-16 rounded border border-zinc-700 bg-[#161923] px-2 py-0.5 text-xs text-zinc-100"
          />
          <span>menit sebelum mulai</span>
        </div>
      </div>

      <div className="flex items-center justify-between">
        <div className="inline-flex p-1 rounded-lg bg-[#12141C] border border-zinc-800 text-xs">
          {(['daily', 'weekly', 'monthly'] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRange(r)}
              className={`px-3 py-1 rounded-md ${range === r ? 'bg-indigo-600 text-white' : 'text-zinc-400'}`}
            >
              {r === 'daily' ? 'Harian' : r === 'weekly' ? 'Mingguan' : 'Bulanan'}
            </button>
          ))}
        </div>
        <span className="text-xs text-zinc-500 font-mono">{visibleEvents.length} kegiatan</span>
      </div>

      {visibleEvents.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-700 p-8 text-center text-xs text-zinc-400">
          Belum ada kegiatan pada rentang waktu ini.
        </div>
      ) : (
        <div className="space-y-2">
          {visibleEvents.map((ev) => (
            <div
              key={ev.id}
              className={`rounded-xl border p-3.5 flex items-center justify-between gap-3 ${
                ev.completed
                  ? 'border-emerald-500/20 bg-emerald-500/5 opacity-75'
                  : 'border-white/[0.08] bg-[#101219]'
              }`}
            >
              <button
                type="button"
                onClick={() => void handleToggle(ev)}
                className="flex items-start gap-3 text-left flex-1 min-w-0"
              >
                {ev.completed ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
                ) : (
                  <Circle className="w-4 h-4 text-zinc-500 mt-0.5 shrink-0" />
                )}
                <div className="min-w-0">
                  <p className={`text-xs font-semibold ${ev.completed ? 'line-through text-zinc-400' : 'text-zinc-100'}`}>
                    {ev.title}
                  </p>
                  <p className="text-[11px] text-zinc-400 flex flex-wrap items-center gap-2 mt-0.5">
                    <span className="font-mono">{ev.date} · {ev.startTime}</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" /> {ev.durationMinutes} mnt
                    </span>
                    <span>{TYPE_LABEL[ev.type]} · {ev.subject}</span>
                    {ev.reminderMinutes > 0 && (
                      <span className="text-indigo-300">Bell -{ev.reminderMinutes}m</span>
                    )}
                  </p>
                </div>
              </button>
              <div className="flex items-center gap-2 shrink-0">
                <span className={`px-2 py-0.5 rounded-full text-[10px] ${PRIO_BADGE[ev.priority]}`}>
                  {ev.priority}
                </span>
                <button
                  type="button"
                  onClick={() => void handleDelete(ev.id)}
                  className="p-1 text-zinc-500 hover:text-red-400"
                  aria-label="Hapus kegiatan"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
