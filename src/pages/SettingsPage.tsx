import { useEffect, useState } from 'react';
import { Download, LogOut, Save, Sun, Moon, ShieldCheck, Mail } from 'lucide-react';
import { sendEmailVerification } from 'firebase/auth';
import { auth } from '../lib/firebase';
import type { AppState, SupportedLanguage, ThemeMode, UserSettings } from '../types';

interface SettingsPageProps {
  state: AppState;
  emailVerified: boolean;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
  onLogout: () => void;
  onNotify: (type: 'success' | 'info', text: string) => void;
}

export function SettingsPage({
  state,
  emailVerified,
  onUpdateSettings,
  onLogout,
  onNotify,
}: SettingsPageProps) {
  const { settings } = state;
  const [name, setName] = useState(settings.name);
  const [role, setRole] = useState(settings.role);
  const [bio, setBio] = useState(settings.bio);
  const [dailyGoal, setDailyGoal] = useState(settings.dailyGoalMinutes);

  useEffect(() => {
    setName(settings.name);
    setRole(settings.role);
    setBio(settings.bio);
    setDailyGoal(settings.dailyGoalMinutes);
  }, [settings.name, settings.role, settings.bio, settings.dailyGoalMinutes]);

  const handleSaveProfile = () => {
    onUpdateSettings({
      name: name.trim() || 'Penuntut Ilmu',
      role: role.trim() || 'Mahasiswa',
      bio: bio.trim(),
      dailyGoalMinutes: Math.max(10, Math.min(360, Number(dailyGoal) || 45)),
    });
    onNotify('success', 'Profil akademik berhasil disimpan.');
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ai-study-master-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify('success', 'Cadangan data JSON berhasil diunduh.');
  };

  return (
    <div className="space-y-8 max-w-4xl">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100">
          Pengaturan
        </h1>
        <p className="text-sm text-slate-600 dark:text-zinc-400 mt-1">
          Kelola profil akademik, bahasa antarmuka, tema tampilan, preferensi notifikasi, dan data lokal.
        </p>
      </div>

      {/* Profil */}
      <section className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219] p-6 space-y-5">
        <div className="border-b border-slate-200 dark:border-white/[0.06] pb-3">
          <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100">Profil</h2>
          <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
            Informasi yang tampil pada sapaan Dashboard dan sidebar navigasi.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="set-name" className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1.5">
              Nama Lengkap / Panggilan
            </label>
            <input
              id="set-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#161923] px-3 py-2 text-sm text-slate-900 dark:text-zinc-100"
            />
          </div>
          <div>
            <label htmlFor="set-role" className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1.5">
              Peran / Status Studi
            </label>
            <input
              id="set-role"
              type="text"
              value={role}
              onChange={(e) => setRole(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#161923] px-3 py-2 text-sm text-slate-900 dark:text-zinc-100"
            />
          </div>
          <div>
            <label htmlFor="set-email" className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1.5">
              Email Akun (Terkunci)
            </label>
            <input
              id="set-email"
              type="email"
              readOnly
              value={settings.email || auth.currentUser?.email || ''}
              className="w-full rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-[#0D0F15] px-3 py-2 text-sm text-slate-600 dark:text-zinc-400"
            />
          </div>
          <div>
            <label htmlFor="set-goal" className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1.5">
              Target Belajar Harian (menit)
            </label>
            <input
              id="set-goal"
              type="number"
              min={10}
              max={360}
              value={dailyGoal}
              onChange={(e) => setDailyGoal(Number(e.target.value))}
              className="w-full font-mono tabular-nums rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#161923] px-3 py-2 text-sm text-slate-900 dark:text-zinc-100"
            />
          </div>
        </div>

        <div>
          <label htmlFor="set-bio" className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1.5">
            Fokus / Bio Akademik
          </label>
          <textarea
            id="set-bio"
            rows={2}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#161923] p-3 text-sm text-slate-900 dark:text-zinc-100"
          />
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            onClick={handleSaveProfile}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Simpan Profil</span>
          </button>
        </div>
      </section>

      {/* Bahasa & Tema */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219] p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100">Bahasa</h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
              Mengubah label navigasi dan sapaan utama.
            </p>
          </div>
          <div className="space-y-2">
            {(
              [
                { value: 'id', label: 'Bahasa Indonesia' },
                { value: 'en', label: 'English' },
                { value: 'ar', label: 'العربية (Arabic)' },
              ] as { value: SupportedLanguage; label: string }[]
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  onUpdateSettings({ language: opt.value });
                  onNotify('success', `Bahasa diubah ke ${opt.label}.`);
                }}
                className={`w-full text-left px-4 py-2.5 rounded-lg border text-sm transition-colors ${
                  settings.language === opt.value
                    ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-200 font-medium'
                    : 'border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-white/[0.03]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219] p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100">Tema</h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
              Pilih tampilan gelap premium atau terang bersih.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {(
              [
                { value: 'dark', label: 'Dark Mode', icon: Moon },
                { value: 'light', label: 'Light Mode', icon: Sun },
              ] as { value: ThemeMode; label: string; icon: typeof Moon }[]
            ).map((opt) => {
              const Icon = opt.icon;
              const active = settings.theme === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onUpdateSettings({ theme: opt.value })}
                  className={`flex flex-col items-center justify-center gap-2 py-5 px-3 rounded-xl border text-xs font-medium transition-colors ${
                    active
                      ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-200'
                      : 'border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-400 hover:bg-slate-50 dark:hover:bg-white/[0.03]'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </section>
      </div>

      {/* Notifikasi */}
      <section className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219] p-6 space-y-4">
        <div className="border-b border-slate-200 dark:border-white/[0.06] pb-3">
          <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100">Notifikasi</h2>
          <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
            Preferensi pengingat disimpan untuk integrasi notifikasi penuh di tahap berikutnya.
          </p>
        </div>

        <div className="divide-y divide-slate-200 dark:divide-white/[0.06]">
          {[
            {
              key: 'studyReminder' as const,
              title: 'Pengingat Jadwal Belajar',
              desc: 'Notifikasi harian saat mencapai waktu belajar pilihan.',
            },
            {
              key: 'weeklySummary' as const,
              title: 'Ringkasan Progres Mingguan',
              desc: 'Rekap jumlah dokumen dibaca, flashcard, dan hasil ujian.',
            },
            {
              key: 'soundEffects' as const,
              title: 'Efek Suara Interaksi',
              desc: 'Nada singkat saat membalik flashcard atau menyelesaikan ujian.',
            },
          ].map((item) => {
            const enabled = settings.notifications[item.key];
            return (
              <div key={item.key} className="py-3.5 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                    {item.title}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                    {item.desc}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  onClick={() =>
                    onUpdateSettings({
                      notifications: {
                        ...settings.notifications,
                        [item.key]: !enabled,
                      },
                    })
                  }
                  className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${
                    enabled ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-zinc-700'
                  }`}
                >
                  <span
                    className={`block w-4.5 h-4.5 rounded-full bg-white transition-transform duration-150 ${
                      enabled ? 'translate-x-5.5' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Akun & Sesi */}
      <section className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#101219] p-6 space-y-4">
        <div className="border-b border-slate-200 dark:border-white/[0.06] pb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
              Akun &amp; Sesi Tersinkronisasi
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
              Seluruh dokumen, ringkasan, dan riwayat belajar terisolasi khusus untuk akun Anda di database cloud.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400">
            <ShieldCheck className="w-4 h-4" />
            <span>{emailVerified ? 'Email Terverifikasi' : 'Menunggu Verifikasi'}</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {!emailVerified && (
            <button
              type="button"
              onClick={async () => {
                if (auth.currentUser) {
                  await sendEmailVerification(auth.currentUser);
                  onNotify('success', 'Email verifikasi telah dikirim ulang.');
                }
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border border-indigo-300 dark:border-indigo-500/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-500/10"
            >
              <Mail className="w-3.5 h-3.5" />
              <span>Kirim Ulang Verifikasi</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Ekspor Cadangan JSON</span>
          </button>

          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border border-red-300 dark:border-red-500/30 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Keluar dari Akun</span>
          </button>
        </div>
      </section>
    </div>
  );
}
