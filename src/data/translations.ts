import type { RouteId, SupportedLanguage } from '../types';

export interface NavItemConfig {
  id: RouteId;
  group: 'utama' | 'studi' | 'instrumen' | 'koleksi';
  label: Record<SupportedLanguage, string>;
  shortDesc: string;
}

export const NAV_GROUPS: {
  id: NavItemConfig['group'];
  title: Record<SupportedLanguage, string>;
}[] = [
  { id: 'utama', title: { id: 'Utama', en: 'Main', ar: 'الرئيسية' } },
  { id: 'studi', title: { id: 'Analisis & Bahasa', en: 'Analysis & Language', ar: 'التحليل واللغة' } },
  { id: 'instrumen', title: { id: 'Alat Belajar', en: 'Learning Tools', ar: 'أدوات التعلم' } },
  { id: 'koleksi', title: { id: 'Manajemen', en: 'Workspace', ar: 'الإدارة' } },
];

export const NAV_ITEMS: NavItemConfig[] = [
  {
    id: 'dashboard',
    group: 'utama',
    label: { id: 'Dashboard', en: 'Dashboard', ar: 'لوحة التحكم' },
    shortDesc: 'Ringkasan aktivitas & akses cepat',
  },
  {
    id: 'personal',
    group: 'utama',
    label: { id: 'Personal Learning', en: 'Personal Learning', ar: 'نظامي التعليمي' },
    shortDesc: 'Planner, kalender, target, habit & weakness AI',
  },
  {
    id: 'tutor',
    group: 'utama',
    label: { id: 'Live AI Tutor', en: 'Live AI Tutor', ar: 'الأستاذ الصوتي' },
    shortDesc: 'Ruang percakapan suara dengan dosen AI',
  },
  {
    id: 'upload',
    group: 'utama',
    label: { id: 'Upload Materi', en: 'Upload Material', ar: 'رفع المواد' },
    shortDesc: 'Unggah PDF, DOCX, PPTX, TXT, JPG, PNG',
  },
  {
    id: 'reader',
    group: 'utama',
    label: { id: 'Document Reader', en: 'Document Reader', ar: 'قارئ المستندات' },
    shortDesc: 'Baca dokumen, daftar isi, OCR & pencarian',
  },
  {
    id: 'analysis',
    group: 'studi',
    label: { id: 'Analisis Materi', en: 'Material Analysis', ar: 'تحليل المواد' },
    shortDesc: 'Poin penting, istilah, dan kesimpulan',
  },
  {
    id: 'summary',
    group: 'studi',
    label: { id: 'Ringkasan Pelajaran', en: 'Lesson Summaries', ar: 'ملخصات الدروس' },
    shortDesc: 'Catatan & intisari terstruktur',
  },
  {
    id: 'chat',
    group: 'studi',
    label: { id: 'AI Study Chat', en: 'AI Study Chat', ar: 'محادثة الدراسة' },
    shortDesc: 'Ruang tanya jawab terkait dokumen',
  },
  {
    id: 'arabic',
    group: 'studi',
    label: { id: 'Arabic Academic Assistant', en: 'Arabic Academic', ar: 'المساعد العربي' },
    shortDesc: 'Terjemah, harakat, nahwu, sharaf, i\'rab',
  },
  {
    id: 'mindmap',
    group: 'instrumen',
    label: { id: 'Mind Map', en: 'Mind Map', ar: 'الخريطة الذهنية' },
    shortDesc: 'Pemetaan struktur konsep interaktif',
  },
  {
    id: 'flashcard',
    group: 'instrumen',
    label: { id: 'Flashcards', en: 'Flashcards', ar: 'البطاقات التعليمية' },
    shortDesc: 'Koleksi & generator kartu hafalan AI',
  },
  {
    id: 'review',
    group: 'instrumen',
    label: { id: 'Review (SRS)', en: 'Review (SRS)', ar: 'المراجعة المتباعدة' },
    shortDesc: 'Pengulangan terjadwal algoritma SM-2',
  },
  {
    id: 'quiz',
    group: 'instrumen',
    label: { id: 'Quiz & Exams', en: 'Quiz & Exams', ar: 'الاختبارات والامتحانات' },
    shortDesc: 'Kuis AI, simulasi ujian & penilaian rubrik',
  },
  {
    id: 'questions',
    group: 'instrumen',
    label: { id: 'Question Generator', en: 'Question Generator', ar: 'مولد الأسئلة' },
    shortDesc: 'Pertanyaan analisis, diskusi & hafalan',
  },
  {
    id: 'stats',
    group: 'instrumen',
    label: { id: 'Learning Statistics', en: 'Learning Statistics', ar: 'إحصائيات التعلم' },
    shortDesc: 'Progres hafalan, skor & materi lemah',
  },
  {
    id: 'library',
    group: 'koleksi',
    label: { id: 'Perpustakaan', en: 'Library', ar: 'المكتبة' },
    shortDesc: 'Koleksi buku, folder, dan pencarian',
  },
  {
    id: 'history',
    group: 'koleksi',
    label: { id: 'Riwayat Belajar', en: 'Study History', ar: 'سجل الدراسة' },
    shortDesc: 'Jejak aktivitas dan hasil evaluasi',
  },
  {
    id: 'settings',
    group: 'koleksi',
    label: { id: 'Pengaturan', en: 'Settings', ar: 'الإعدادات' },
    shortDesc: 'Profil, bahasa, tema, dan akun',
  },
];

export const GREETINGS: Record<SupportedLanguage, { morning: string; afternoon: string; evening: string; subtitle: string }> = {
  id: {
    morning: 'Selamat pagi',
    afternoon: 'Selamat siang',
    evening: 'Selamat malam',
    subtitle: 'Siap melanjutkan sesi telaah kitab dan materi akademik Anda hari ini.',
  },
  en: {
    morning: 'Good morning',
    afternoon: 'Good afternoon',
    evening: 'Good evening',
    subtitle: 'Ready to continue studying your classical texts and academic materials today.',
  },
  ar: {
    morning: 'صباح الخير',
    afternoon: 'مساء الخير',
    evening: 'مساء الخير',
    subtitle: 'مستعد لمواصلة دراسة الكتب والمواد الأكاديمية اليوم.',
  },
};
