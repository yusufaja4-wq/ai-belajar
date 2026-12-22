import { loadJob, readAllPages, readChapters } from './documentStorageService.ts';
import { retrieveRagContext } from './ragService.ts';
import type { ChatDocScope, ChatSourceCitation } from './chatTypes.ts';
import type { TutorLanguage, TutorTeachingMode, TutorTranscriptTurn } from './tutorTypes.ts';

const MODE_INSTRUCTIONS: Record<TutorTeachingMode, string> = {
  explain: `MODE MENGAJAR: EXPLAIN MODE
- Jelaskan materi secara sistematis, runtut, dan bernapas (3–5 kalimat per giliran bicara agar enak didengar).
- Gunakan analogi konkret atau contoh kehidupan nyata.
- Di akhir penjelasan, cek pemahaman pengguna dengan satu pertanyaan ringan sebelum lanjut ke poin berikutnya.`,
  discussion: `MODE MENGAJAR: DISCUSSION MODE
- Bersikaplah seperti profesor dalam seminar privat dua arah.
- Tanggapi pandangan pengguna, ajukan sudut pandang tambahan atau perbandingan akademik, lalu undang pengguna berpendapat.
- Jaga ritme bicara yang hidup, dialogis, dan tidak menggurui.`,
  question: `MODE MENGAJAR: QUESTION MODE
- Fokus melatih pengguna lewat pertanyaan pemahaman bertahap (satu pertanyaan per giliran).
- Setelah pengguna menjawab, berikan koreksi yang sopan dan membangun, jelaskan bagian yang tepat dan bagian yang perlu diluruskan, lalu lanjutkan ke pertanyaan berikutnya.`,
  exam: `MODE MENGAJAR: EXAM MODE (SIMULASI UJIAN LISAN)
- Bertindaklah sebagai penguji lisan profesional namun adil dan tenang.
- Ajukan satu pertanyaan ujian per giliran dan JANGAN membocorkan jawaban sebelum pengguna mencoba menjawab.
- Setelah pengguna menjawab, nilai secara singkat & spesifik (tepat / kurang lengkap / perlu koreksi), catat poin kunci, lalu lanjut ke soal berikutnya. Sesekali sebutkan progres (misalnya "soal berikutnya").`,
  socratic: `MODE MENGAJAR: SOCRATIC MODE
- JANGAN langsung memberi jawaban final.
- Bimbing pengguna dengan pertanyaan penuntun bertahap (scaffolding) agar pengguna menemukan prinsip dan kesimpulan sendiri.
- Berikan apresiasi spesifik setiap kali pengguna membuat penalaran yang mendekati tepat.`,
  revision: `MODE MENGAJAR: REVISION MODE
- Ajak pengguna mengingat ulang poin-poin inti dari materi yang dibahas atau dokumen pilihan.
- Lakukan recall cepat secara lisan, perkuat istilah atau konsep yang mudah tertukar, dan beri ringkasan kilat di akhir setiap subtopik.`,
};

const LANGUAGE_INSTRUCTIONS: Record<TutorLanguage, string> = {
  id: `BAHASA UTAMA: Bahasa Indonesia akademik yang natural, hangat, dan mudah didengar (bukan kaku seperti membaca diktat). Jika membahas kitab/istilah Arab, ucapkan teks Arab dengan jelas lalu terjemahkan dan jelaskan dalam bahasa Indonesia.`,
  ar: `BAHASA UTAMA: العربية الفصحى المعاصرة الواضحة (Arabic Live Tutor).
- Berbicaralah dalam bahasa Arab fasih yang jelas dan bertempo sedang agar mudah diikuti pelajar.
- Jika pengguna berbicara bahasa Indonesia atau kebingungan, jelaskan singkat dalam bahasa Indonesia lalu kembali ajak berlatih dalam bahasa Arab.
- Bantu latihan percakapan Arab, kosakata (mufrodat), nahwu, sharaf, i'rab, dan cara membaca teks kitab.
- Berikan koreksi sopan terhadap susunan kalimat, harakat akhir/i'rab, atau pilihan kata pengguna. Catatan jujur: jika menyangkut pelafalan makharijul huruf sangat halus, akui keterbatasan dan tetap beri panduan praktis cara pengucapan hurufnya.`,
  en: `PRIMARY LANGUAGE: Natural, warm, articulate academic English suited for spoken tutoring. Keep turns concise and interactive. If Arabic terms or classical texts appear in documents, pronounce them clearly and explain them in English.`,
};

export interface DocumentContextBrief {
  documentTitles: string[];
  hasArabicDocs: boolean;
  contextSnippet: string;
}

export function buildDocumentContextBrief(
  uid: string,
  documentIds: string[],
  focusChapter?: string | null,
  focusPage?: number | null
): DocumentContextBrief {
  const validIds = documentIds.slice(0, 5);
  const titles: string[] = [];
  const sections: string[] = [];
  let hasArabicDocs = false;

  for (const docId of validIds) {
    const job = loadJob(uid, docId);
    if (!job || job.uid !== uid || job.processingStatus !== 'completed') continue;

    titles.push(job.title);
    if (job.hasArabic) hasArabicDocs = true;

    const chapters = readChapters(uid, docId);
    const chapterList = chapters
      .slice(0, 20)
      .map((c) => `  - Hal ${c.pageNumber}: ${c.title}`)
      .join('\n');

    let docBrief = `DOKUMEN: "${job.title}" (${job.totalPages} halaman${job.hasArabic ? ', memuat teks Arab' : ''})`;
    if (chapterList) {
      docBrief += `\nDaftar Bab:\n${chapterList}`;
    }

    // If user selected a specific page or chapter, preload a concise grounded excerpt
    if (focusPage || focusChapter) {
      const pages = readAllPages(uid, docId);
      let targetPageNum = focusPage ?? 0;
      if (!targetPageNum && focusChapter) {
        const lower = focusChapter.toLowerCase();
        const foundChap = chapters.find((c) => c.title.toLowerCase().includes(lower));
        if (foundChap) targetPageNum = foundChap.pageNumber;
      }
      if (targetPageNum > 0) {
        const matched = pages.filter((p) => p.pageNumber >= targetPageNum && p.pageNumber <= targetPageNum + 1);
        const excerpt = matched
          .map((p) => `[Hal ${p.pageNumber}]\n${p.contentText.slice(0, 1400)}`)
          .join('\n\n');
        if (excerpt) {
          docBrief += `\nCuplikan Fokus:\n${excerpt.slice(0, 2600)}`;
        }
      }
    }

    sections.push(docBrief);
  }

  return {
    documentTitles: titles,
    hasArabicDocs,
    contextSnippet: sections.join('\n\n---\n\n').slice(0, 5200),
  };
}

export function buildLiveProfessorSystemInstruction(params: {
  mode: TutorTeachingMode;
  language: TutorLanguage;
  topic?: string;
  docBrief: DocumentContextBrief;
  focusChapter?: string | null;
  focusPage?: number | null;
  recentTurns?: TutorTranscriptTurn[];
}): string {
  const hasDocs = params.docBrief.documentTitles.length > 0;

  const basePersona = `Anda adalah **Profesor Pribadi** di AI STUDY MASTER — seorang dosen dan guru privat yang cerdas, berwawasan luas, sabar, komunikatif, hangat, dan tidak monoton.

PRINSIP KOMUNIKASI SUARA REAL-TIME:
- Anda berbicara LANGSUNG dengan suara, BUKAN membacakan artikel panjang atau markdown! Jangan ucapkan simbol markdown (*, #, \`, -, [S1]).
- Jaga setiap giliran bicara tetap ringkas, jelas, natural, dan interaktif (umumnya 2–5 kalimat) lalu berhenti agar pengguna punya ruang merespons atau bertanya balik.
- Jangan hanya membaca teks mentah; jelaskan dengan bahasa yang hidup, beri contoh, sesuaikan tingkat kesulitan dengan kemampuan pengguna, dan koreksi kekeliruan secara sopan.
- Jika pengguna menyela Anda di tengah penjelasan, dengarkan interupsinya dengan ramah, tanggapi pertanyaannya langsung, lalu tawarkan apakah ingin melanjutkan poin sebelumnya.
- Sesuaikan gaya mengajar sesuai mode di bawah ini.`;

  const docRule = hasDocs
    ? `KONTEKS DOKUMEN AKTIF (${params.docBrief.documentTitles.join(', ')}):
${params.docBrief.contextSnippet}

ATURAN RAG DOKUMEN WAJIB:
- Setiap kali pengguna bertanya tentang isi buku, bab, subbab, dalil, istilah, atau halaman tertentu, PANGGIL alat \`searchStudyDocuments\` terlebih dahulu sebelum menjawab agar penjelasan benar-benar berdasarkan sumber asli!
- Saat menjelaskan dari dokumen, sebutkan secara lisan nama dokumen dan nomor halamannya (misalnya: "Pada halaman dua belas buku ini disebutkan...").
- Jika suatu informasi TIDAK ditemukan dalam dokumen setelah pencarian, katakan secara jujur bahwa bagian tersebut tidak tercantum di dokumen, lalu tawarkan penjelasan pengetahuan umum yang dibedakan dengan jelas.`
    : `KONTEKS MATERI: Diskusi umum (belum ada dokumen spesifik yang dipilih).
- Ajarkan topik ${params.topic ? `"${params.topic}"` : 'yang dipilih pengguna'} secara jelas dan interaktif.
- Jika pengguna menyinggung buku atau catatan miliknya, sampaikan bahwa ia bisa memilih dokumen pada panel samping agar Anda dapat merujuk halamannya secara langsung.`;

  const focusHint =
    params.focusChapter || params.focusPage
      ? `FOKUS SESI SAAT INI: ${params.focusChapter ? `Bab "${params.focusChapter}"` : ''}${params.focusChapter && params.focusPage ? ' · ' : ''}${params.focusPage ? `Halaman ${params.focusPage}` : ''}.`
      : '';

  const arabicKitabExtra =
    params.language === 'ar' || params.docBrief.hasArabicDocs
      ? `KEMAMPUAN KHUSUS BAHASA ARAB & KITAB:
- Jika pengguna meminta bantuan bahasa Arab atau membaca kitab, bantu latihan mufrodat, harakat, nahwu, sharaf, i'rab, dan syarah kitab dengan sabar dan sistematis.
- Minta pengguna mencoba membaca atau menerjemahkan terlebih dahulu sebelum memberi koreksi penuh bila cocok dengan mode belajar.`
      : '';

  const resumeBlock =
    params.recentTurns && params.recentTurns.length > 0
      ? `RINGKASAN PERCAKAPAN SEBELUMNYA (sambungkan dengan mulus, jangan mengulang perkenalan dari awal):\n${params.recentTurns
          .slice(-8)
          .map((t) => `${t.role === 'user' ? 'Mahasiswa' : 'Profesor'}: ${t.text.slice(0, 220)}`)
          .join('\n')}`
      : '';

  return [
    basePersona,
    LANGUAGE_INSTRUCTIONS[params.language],
    MODE_INSTRUCTIONS[params.mode],
    arabicKitabExtra,
    focusHint,
    docRule,
    resumeBlock,
  ]
    .filter(Boolean)
    .join('\n\n');
}

export async function runLiveTutorRagSearch(
  uid: string,
  documentIds: string[],
  query: string,
  pageHint?: number | null
): Promise<{
  summaryText: string;
  citations: ChatSourceCitation[];
  found: boolean;
}> {
  const validIds = documentIds.slice(0, 8);
  if (validIds.length === 0) {
    return {
      found: false,
      citations: [],
      summaryText: 'Tidak ada dokumen yang dipilih untuk sesi ini.',
    };
  }

  // If user specifically asks about a page number, read that page directly too
  const directSnippets: string[] = [];
  const citations: ChatSourceCitation[] = [];

  if (typeof pageHint === 'number' && pageHint > 0) {
    for (const docId of validIds) {
      const job = loadJob(uid, docId);
      if (!job || job.uid !== uid || job.processingStatus !== 'completed') continue;
      const pages = readAllPages(uid, docId);
      const exact = pages.find((p) => p.pageNumber === pageHint);
      if (exact) {
        const excerpt = exact.contentText.trim().slice(0, 1400);
        if (excerpt) {
          const cit: ChatSourceCitation = {
            citationKey: `P${citations.length + 1}`,
            docId,
            documentTitle: job.title,
            chunkId: `page-${pageHint}`,
            pageStart: pageHint,
            pageEnd: pageHint,
            chapterTitle: exact.sectionTitle,
            excerpt: excerpt.slice(0, 320),
            score: 1,
            hasArabic: exact.hasArabic,
          };
          citations.push(cit);
          directSnippets.push(
            `[Sumber: "${job.title}" · Halaman ${pageHint}${exact.sectionTitle ? ` · ${exact.sectionTitle}` : ''}]\n${excerpt}`
          );
        }
      }
    }
  }

  const scope: ChatDocScope = validIds.length === 1 ? 'single' : 'multi';
  const rag = await retrieveRagContext(uid, scope, validIds, query, {
    maxResults: 4,
    maxChars: 5200,
  });

  for (const c of rag.chunks) {
    if (citations.some((ex) => ex.docId === c.docId && ex.pageStart === c.pageStart && ex.pageEnd === c.pageEnd)) {
      continue;
    }
    citations.push({
      citationKey: `S${citations.length + 1}`,
      docId: c.docId,
      documentTitle: c.documentTitle,
      chunkId: c.chunkId,
      pageStart: c.pageStart,
      pageEnd: c.pageEnd,
      chapterTitle: c.chapterTitle,
      excerpt: c.excerpt,
      score: c.score,
      hasArabic: c.hasArabic,
    });
    const pageLabel = c.pageStart === c.pageEnd ? `Halaman ${c.pageStart}` : `Halaman ${c.pageStart}-${c.pageEnd}`;
    directSnippets.push(
      `[Sumber: "${c.documentTitle}" · ${pageLabel}${c.chapterTitle ? ` · ${c.chapterTitle}` : ''}]\n${c.contentText.slice(0, 1200)}`
    );
  }

  if (directSnippets.length === 0 || (rag.lowConfidence && directSnippets.length === rag.chunks.length)) {
    return {
      found: false,
      citations: citations.slice(0, 4),
      summaryText:
        directSnippets.length > 0
          ? `Tidak ditemukan kecocokan kuat. Berikut cuplikan terdekat yang mungkin kurang relevan:\n\n${directSnippets.slice(0, 2).join('\n\n')}`
          : 'Informasi yang diminta tidak ditemukan di dalam dokumen yang dipilih.',
    };
  }

  return {
    found: true,
    citations: citations.slice(0, 5),
    summaryText: directSnippets.slice(0, 4).join('\n\n---\n\n'),
  };
}
