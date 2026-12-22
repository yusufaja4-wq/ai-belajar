import { useState, type FormEvent } from 'react';
import {
  confirmPasswordReset,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import { GraduationCap, AlertCircle, CheckCircle2, ArrowLeft } from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';
import { requestPasswordResetValidation } from '../lib/apiClient';
import { ASSET_PATHS } from '../data/initialData';
import { SafeImage } from '../components/ui/SafeImage';

type AuthView = 'login' | 'register' | 'forgot' | 'reset';

function mapAuthError(code: string): string {
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Email atau password tidak sesuai.';
    case 'auth/email-already-in-use':
      return 'Email tersebut sudah terdaftar. Silakan masuk.';
    case 'auth/weak-password':
      return 'Password terlalu lemah (minimal 6 karakter).';
    case 'auth/invalid-email':
      return 'Format alamat email tidak valid.';
    case 'auth/popup-closed-by-user':
      return 'Jendela login Google ditutup sebelum selesai.';
    case 'auth/operation-not-allowed':
      return 'Login Email/Password belum diaktifkan di Firebase Console. Gunakan "Masuk dengan Google" atau aktifkan Email/Password pada menu Authentication di Firebase Console.';
    case 'auth/too-many-requests':
      return 'Terlalu banyak percobaan. Silakan tunggu beberapa menit lalu coba lagi.';
    case 'auth/invalid-action-code':
    case 'auth/expired-action-code':
      return 'Tautan reset password sudah tidak berlaku atau kedaluwarsa.';
    default:
      return 'Gagal memproses autentikasi. Silakan coba kembali.';
  }
}

export function AuthPage() {
  const params = new URLSearchParams(window.location.search);
  const initialMode =
    params.get('mode') === 'resetPassword' && params.get('oobCode') ? 'reset' : 'login';
  const oobCode = params.get('oobCode') || '';

  const [view, setView] = useState<AuthView>(initialMode);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const resetMessages = () => {
    setError(null);
    setSuccess(null);
  };

  const handleGoogleSignIn = async () => {
    resetMessages();
    setBusy(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code ?? '';
      setError(mapAuthError(code));
    } finally {
      setBusy(false);
    }
  };

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    resetMessages();
    setBusy(true);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code ?? '';
      setError(mapAuthError(code));
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (!fullName.trim()) {
      setError('Nama lengkap wajib diisi.');
      return;
    }
    if (password.length < 6) {
      setError('Password minimal 6 karakter.');
      return;
    }
    if (password !== confirmPw) {
      setError('Konfirmasi password tidak cocok.');
      return;
    }
    setBusy(true);
    try {
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      await updateProfile(cred.user, { displayName: fullName.trim() });
      await sendEmailVerification(cred.user).catch(() => {});
      setSuccess(
        'Akun berhasil dibuat. Tautan verifikasi email telah dikirim — silakan verifikasi email Anda untuk menyimpan data.'
      );
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code ?? '';
      setError(mapAuthError(code));
    } finally {
      setBusy(false);
    }
  };

  const handleForgot = async (e: FormEvent) => {
    e.preventDefault();
    resetMessages();
    setBusy(true);
    try {
      await requestPasswordResetValidation(email.trim());
      await sendPasswordResetEmail(auth, email.trim());
      setSuccess('Jika email terdaftar, tautan reset password telah dikirim ke kotak masuk Anda.');
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code ?? '';
      setError(code ? mapAuthError(code) : err instanceof Error ? err.message : 'Gagal mengirim reset password.');
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async (e: FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (password.length < 6) {
      setError('Password baru minimal 6 karakter.');
      return;
    }
    if (password !== confirmPw) {
      setError('Konfirmasi password tidak cocok.');
      return;
    }
    setBusy(true);
    try {
      await confirmPasswordReset(auth, oobCode, password);
      setSuccess('Password berhasil diperbarui. Silakan masuk dengan password baru Anda.');
      window.history.replaceState({}, document.title, window.location.pathname);
      setView('login');
      setPassword('');
      setConfirmPw('');
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code ?? '';
      setError(mapAuthError(code));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-[#09090C] text-[#F4F4F6]">
      {/* Left architectural academic visual */}
      <div className="hidden lg:flex lg:col-span-6 relative overflow-hidden border-r border-white/[0.06] flex-col justify-between p-10">
        <div className="absolute inset-0">
          <SafeImage
            src={ASSET_PATHS.heroWorkspace}
            alt="Ruang belajar AI STUDY MASTER"
            fallbackTitle="AI STUDY MASTER"
            className="w-full h-full object-cover object-center opacity-55"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#09090C] via-[#09090C]/70 to-[#09090C]/55" />
        </div>

        <div className="relative z-10 flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-violet-600 to-blue-600 flex items-center justify-center text-white">
            <GraduationCap className="w-5 h-5" />
          </div>
          <span className="text-base font-semibold tracking-tight text-white">
            AI STUDY MASTER
          </span>
        </div>

        <div className="relative z-10 max-w-md space-y-3">
          <p className="text-xs font-medium text-indigo-300">
            Your Personal AI Professor
          </p>
          <h1 className="text-3xl font-semibold tracking-tight text-white leading-tight">
            Ruang belajar pribadi yang aman dan tersinkronisasi.
          </h1>
          <p className="text-sm text-zinc-300 leading-relaxed">
            Seluruh kitab, ringkasan, flashcard, hasil evaluasi, dan catatan bahasa Arab tersimpan terisolasi khusus untuk akun Anda.
          </p>
        </div>
      </div>

      {/* Right auth form */}
      <div className="lg:col-span-6 flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md space-y-6">
          <div className="lg:hidden flex items-center gap-3 mb-2">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-violet-600 to-blue-600 flex items-center justify-center text-white">
              <GraduationCap className="w-4 h-4" />
            </div>
            <span className="text-sm font-semibold tracking-tight text-white">
              AI STUDY MASTER
            </span>
          </div>

          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-white">
              {view === 'login' && 'Masuk ke Akun'}
              {view === 'register' && 'Buat Akun Baru'}
              {view === 'forgot' && 'Lupa Password'}
              {view === 'reset' && 'Reset Password'}
            </h2>
            <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">
              {view === 'login' && 'Masuk untuk mengakses perpustakaan dan catatan belajar pribadi Anda.'}
              {view === 'register' && 'Daftarkan akun untuk menyimpan progres belajar secara aman.'}
              {view === 'forgot' && 'Masukkan email terdaftar untuk menerima tautan pengaturan ulang password.'}
              {view === 'reset' && 'Tetapkan password baru untuk akun AI STUDY MASTER Anda.'}
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3.5 rounded-lg border border-red-500/30 bg-red-950/30 text-red-200 text-xs leading-relaxed"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
              <span>{error}</span>
            </div>
          )}

          {success && (
            <div
              role="status"
              className="flex items-start gap-2.5 p-3.5 rounded-lg border border-emerald-500/30 bg-emerald-950/30 text-emerald-200 text-xs leading-relaxed"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
              <span>{success}</span>
            </div>
          )}

          {(view === 'login' || view === 'register') && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleGoogleSignIn()}
                className="w-full flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-xl border border-white/15 bg-white text-slate-900 hover:bg-zinc-100 text-sm font-medium transition-colors disabled:opacity-50"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  />
                </svg>
                <span>Masuk dengan Google</span>
              </button>

              <div className="flex items-center gap-3 text-[11px] text-zinc-500">
                <span className="flex-1 h-px bg-white/[0.08]" />
                <span>atau gunakan email</span>
                <span className="flex-1 h-px bg-white/[0.08]" />
              </div>
            </>
          )}

          {view === 'login' && (
            <form onSubmit={(e) => void handleLogin(e)} className="space-y-4">
              <div>
                <label htmlFor="auth-email" className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Email
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama@email.com"
                  className="w-full rounded-xl border border-zinc-800 bg-[#12141C] px-3.5 py-2.5 text-sm text-white"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="auth-password" className="text-xs font-medium text-zinc-400">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      resetMessages();
                      setView('forgot');
                    }}
                    className="text-xs text-indigo-400 hover:text-indigo-300"
                  >
                    Lupa password?
                  </button>
                </div>
                <input
                  id="auth-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-zinc-800 bg-[#12141C] px-3.5 py-2.5 text-sm text-white"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-sm font-medium text-white transition-colors disabled:opacity-50"
              >
                {busy ? 'Memproses…' : 'Masuk'}
              </button>
              <p className="text-xs text-center text-zinc-400">
                Belum memiliki akun?{' '}
                <button
                  type="button"
                  onClick={() => {
                    resetMessages();
                    setView('register');
                  }}
                  className="text-indigo-400 hover:text-indigo-300 font-medium"
                >
                  Daftar sekarang
                </button>
              </p>
            </form>
          )}

          {view === 'register' && (
            <form onSubmit={(e) => void handleRegister(e)} className="space-y-4">
              <div>
                <label htmlFor="reg-name" className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Nama Lengkap
                </label>
                <input
                  id="reg-name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Ahmad Fachri"
                  className="w-full rounded-xl border border-zinc-800 bg-[#12141C] px-3.5 py-2.5 text-sm text-white"
                />
              </div>
              <div>
                <label htmlFor="reg-email" className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Email
                </label>
                <input
                  id="reg-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama@email.com"
                  className="w-full rounded-xl border border-zinc-800 bg-[#12141C] px-3.5 py-2.5 text-sm text-white"
                />
              </div>
              <div>
                <label htmlFor="reg-password" className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Password (min. 6 karakter)
                </label>
                <input
                  id="reg-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-xl border border-zinc-800 bg-[#12141C] px-3.5 py-2.5 text-sm text-white"
                />
              </div>
              <div>
                <label htmlFor="reg-confirm" className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Konfirmasi Password
                </label>
                <input
                  id="reg-confirm"
                  type="password"
                  required
                  value={confirmPw}
                  onChange={(e) => setConfirmPw(e.target.value)}
                  className="w-full rounded-xl border border-zinc-800 bg-[#12141C] px-3.5 py-2.5 text-sm text-white"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-sm font-medium text-white transition-colors disabled:opacity-50"
              >
                {busy ? 'Mendaftarkan…' : 'Daftar Akun'}
              </button>
              <p className="text-xs text-center text-zinc-400">
                Sudah memiliki akun?{' '}
                <button
                  type="button"
                  onClick={() => {
                    resetMessages();
                    setView('login');
                  }}
                  className="text-indigo-400 hover:text-indigo-300 font-medium"
                >
                  Masuk
                </button>
              </p>
            </form>
          )}

          {view === 'forgot' && (
            <form onSubmit={(e) => void handleForgot(e)} className="space-y-4">
              <div>
                <label htmlFor="forgot-email" className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Alamat Email
                </label>
                <input
                  id="forgot-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama@email.com"
                  className="w-full rounded-xl border border-zinc-800 bg-[#12141C] px-3.5 py-2.5 text-sm text-white"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-sm font-medium text-white transition-colors disabled:opacity-50"
              >
                {busy ? 'Mengirim…' : 'Kirim Tautan Reset'}
              </button>
              <button
                type="button"
                onClick={() => {
                  resetMessages();
                  setView('login');
                }}
                className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Kembali ke login</span>
              </button>
            </form>
          )}

          {view === 'reset' && (
            <form onSubmit={(e) => void handleReset(e)} className="space-y-4">
              <div>
                <label htmlFor="new-pw" className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Password Baru
                </label>
                <input
                  id="new-pw"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-xl border border-zinc-800 bg-[#12141C] px-3.5 py-2.5 text-sm text-white"
                />
              </div>
              <div>
                <label htmlFor="new-pw-confirm" className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Konfirmasi Password Baru
                </label>
                <input
                  id="new-pw-confirm"
                  type="password"
                  required
                  value={confirmPw}
                  onChange={(e) => setConfirmPw(e.target.value)}
                  className="w-full rounded-xl border border-zinc-800 bg-[#12141C] px-3.5 py-2.5 text-sm text-white"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-sm font-medium text-white transition-colors disabled:opacity-50"
              >
                {busy ? 'Menyimpan…' : 'Simpan Password Baru'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
