import {
  AlignmentType,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  TextRun,
} from 'docx';
import type { FullAiAnalysis } from '../types';

function safeSlug(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'laporan-analisis'
  );
}

function pageBadge(start: number, end: number): string {
  return start === end ? `[hal. ${start}]` : `[hal. ${start}–${end}]`;
}

export function formatAnalysisAsText(a: FullAiAnalysis): string {
  const lines: string[] = [];
  lines.push(`LAPORAN ANALISIS AI — AI STUDY MASTER`);
  lines.push(`Dokumen: ${a.documentTitle}`);
  lines.push(
    `Cakupan: ${a.pagesCovered}/${a.totalPages} halaman (${a.batchesCompleted}/${a.totalBatches} bagian)`
  );
  if (a.completedAt) lines.push(`Dianalisis pada: ${new Date(a.completedAt).toLocaleString('id-ID')}`);
  lines.push('');

  if (a.bookSummary) {
    lines.push('=== 1. RINGKASAN KESELURUHAN BUKU ===');
    lines.push(a.bookSummary.overview);
    lines.push(`\nTujuan Penulisan: ${a.bookSummary.purpose}`);
    if (a.bookSummary.mainThemes.length) {
      lines.push(`\nTema Utama:\n${a.bookSummary.mainThemes.map((t) => `- ${t}`).join('\n')}`);
    }
    if (a.bookSummary.coreTopics.length) {
      lines.push(`\nPokok Pembahasan:\n${a.bookSummary.coreTopics.map((t) => `- ${t}`).join('\n')}`);
    }
    lines.push(`\nHubungan Antar Bab:\n${a.bookSummary.chapterRelations}`);
    lines.push(`\nStruktur Pemikiran:\n${a.bookSummary.thoughtStructure}`);
    lines.push(`\nKesimpulan:\n${a.bookSummary.conclusion}`);
    lines.push('');
  }

  if (a.chapterSummaries.length > 0) {
    lines.push('=== 2. RINGKASAN PER BAB & SUBBAB ===');
    for (const ch of a.chapterSummaries) {
      lines.push(`\n## ${ch.title} ${pageBadge(ch.pageStart, ch.pageEnd)}`);
      lines.push(ch.mainDiscussion);
      if (ch.conceptExplanation) lines.push(`Penjelasan Konsep: ${ch.conceptExplanation}`);
      if (ch.keyPoints.length) {
        lines.push(`Poin Penting:\n${ch.keyPoints.map((p) => `- ${p}`).join('\n')}`);
      }
      if (ch.conclusion) lines.push(`Kesimpulan Bab: ${ch.conclusion}`);
      for (const sub of ch.subSections) {
        lines.push(`\n  ### ${sub.title} ${pageBadge(sub.pageStart, sub.pageEnd)}`);
        lines.push(`  ${sub.summary}`);
        lines.push(`  Gagasan Utama: ${sub.mainIdea}`);
        if (sub.authorArgument) lines.push(`  Argumen Penulis: ${sub.authorArgument}`);
      }
    }
    lines.push('');
  }

  if (a.keyPointExtractor) {
    lines.push('=== 3. POIN PENTING & EKSTRAKSI ===');
    a.keyPointExtractor.keyPoints.forEach((kp, idx) => {
      lines.push(`${idx + 1}. ${kp.point} ${pageBadge(kp.pageStart, kp.pageEnd)}`);
    });
    if (a.keyPointExtractor.definitions.length) {
      lines.push('\nDefinisi Penting:');
      a.keyPointExtractor.definitions.forEach((d) => {
        lines.push(`- ${d.term}: ${d.definition} ${pageBadge(d.pageStart, d.pageEnd)}`);
      });
    }
    if (a.keyPointExtractor.academicTerms.length) {
      lines.push('\nIstilah Akademik:');
      a.keyPointExtractor.academicTerms.forEach((t) => {
        lines.push(`- ${t.term}: ${t.definition} ${pageBadge(t.pageStart, t.pageEnd)}`);
      });
    }
    if (a.keyPointExtractor.authorArguments.length) {
      lines.push('\nArgumen Penulis:');
      a.keyPointExtractor.authorArguments.forEach((arg) => {
        lines.push(`- ${arg.claim} (${arg.reasoning}) ${pageBadge(arg.pageStart, arg.pageEnd)}`);
      });
    }
    if (a.keyPointExtractor.quotesAndEvidence.length) {
      lines.push('\nDalil / Kutipan:');
      a.keyPointExtractor.quotesAndEvidence.forEach((q) => {
        lines.push(`- [${q.type.toUpperCase()}] ${q.originalText}\n  Penjelasan: ${q.explanation} ${pageBadge(q.pageStart, q.pageEnd)}`);
      });
    }
    lines.push('');
  }

  if (a.deepExplanation) {
    lines.push('=== 4. PENJELASAN TIGA TINGKAT ===');
    lines.push(`\n[Mudah]\n${a.deepExplanation.easy}`);
    lines.push(`\n[Menengah]\n${a.deepExplanation.medium}`);
    lines.push(`\n[Mendalam]\n${a.deepExplanation.deep}`);
    if (a.deepExplanation.analogies.length) {
      lines.push(`\nAnalogi:\n${a.deepExplanation.analogies.map((x) => `- ${x}`).join('\n')}`);
    }
    lines.push('');
  }

  if (a.arabicAnalysis) {
    lines.push('=== 5. ANALISIS KITAB ARAB & ISLAM ===');
    a.arabicAnalysis.bilingualPassages.forEach((p) => {
      lines.push(`\n${p.arabicOriginal}`);
      lines.push(`Penjelasan: ${p.indonesianExplanation} ${pageBadge(p.pageStart, p.pageEnd)}`);
    });
    if (a.arabicAnalysis.scholarOpinions.length) {
      lines.push('\nPendapat Ulama:');
      a.arabicAnalysis.scholarOpinions.forEach((s) => {
        lines.push(`- ${s.scholar}: ${s.opinion} ${pageBadge(s.pageStart, s.pageEnd)}`);
      });
    }
    lines.push('');
  }

  if (a.studyReport) {
    lines.push('=== 6. AI STUDY REPORT ===');
    lines.push(a.studyReport.overview);
    lines.push(`\nKesimpulan:\n${a.studyReport.conclusion}`);
    if (a.studyReport.furtherStudy.length) {
      lines.push(
        `\nPerlu Dipelajari Lebih Lanjut:\n${a.studyReport.furtherStudy.map((f) => `- ${f}`).join('\n')}`
      );
    }
  }

  lines.push(`\nCatatan Akurasi: ${a.externalKnowledgeNote}`);
  return lines.join('\n');
}

export async function exportAnalysisToDocx(a: FullAiAnalysis): Promise<void> {
  const children: Paragraph[] = [];

  const addH1 = (text: string) =>
    children.push(
      new Paragraph({
        text,
        heading: HeadingLevel.HEADING_1,
        spacing: { before: 280, after: 120 },
      })
    );

  const addH2 = (text: string) =>
    children.push(
      new Paragraph({
        text,
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 200, after: 80 },
      })
    );

  const addBody = (text: string, opts: { boldPrefix?: string; rtl?: boolean; italic?: boolean } = {}) => {
    const runs: TextRun[] = [];
    if (opts.boldPrefix) {
      runs.push(new TextRun({ text: opts.boldPrefix, bold: true, size: 22 }));
    }
    runs.push(
      new TextRun({
        text,
        size: opts.rtl ? 26 : 22,
        italics: opts.italic,
        rightToLeft: opts.rtl,
      })
    );
    children.push(
      new Paragraph({
        children: runs,
        bidirectional: opts.rtl,
        alignment: opts.rtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
        spacing: { after: 100 },
      })
    );
  };

  children.push(
    new Paragraph({
      text: 'AI STUDY MASTER — Laporan Analisis Materi',
      heading: HeadingLevel.TITLE,
      spacing: { after: 80 },
    })
  );
  addBody(a.documentTitle, { boldPrefix: 'Dokumen: ' });
  addBody(
    `${a.pagesCovered}/${a.totalPages} halaman (${a.batchesCompleted}/${a.totalBatches} bagian diproses)`,
    { boldPrefix: 'Cakupan Analisis: ' }
  );
  if (a.completedAt) {
    addBody(new Date(a.completedAt).toLocaleString('id-ID'), { boldPrefix: 'Tanggal Analisis: ' });
  }

  if (a.bookSummary) {
    addH1('1. Ringkasan Keseluruhan Buku');
    addBody(a.bookSummary.overview);
    addBody(a.bookSummary.purpose, { boldPrefix: 'Tujuan Penulisan: ' });
    if (a.bookSummary.mainThemes.length) {
      addH2('Tema Utama');
      a.bookSummary.mainThemes.forEach((t) => addBody(`• ${t}`));
    }
    if (a.bookSummary.coreTopics.length) {
      addH2('Pokok Pembahasan');
      a.bookSummary.coreTopics.forEach((t) => addBody(`• ${t}`));
    }
    addH2('Hubungan Antar Bab');
    addBody(a.bookSummary.chapterRelations);
    addH2('Struktur Pemikiran');
    addBody(a.bookSummary.thoughtStructure);
    addH2('Kesimpulan');
    addBody(a.bookSummary.conclusion);
  }

  if (a.chapterSummaries.length > 0) {
    addH1('2. Ringkasan Per Bab & Subbab');
    for (const ch of a.chapterSummaries) {
      addH2(`${ch.title} ${pageBadge(ch.pageStart, ch.pageEnd)}`);
      addBody(ch.mainDiscussion);
      if (ch.conceptExplanation) addBody(ch.conceptExplanation, { boldPrefix: 'Penjelasan Konsep: ' });
      ch.keyPoints.forEach((p) => addBody(`• ${p}`));
      if (ch.conclusion) addBody(ch.conclusion, { boldPrefix: 'Kesimpulan Bab: ' });
      for (const sub of ch.subSections) {
        addBody(`${sub.title} ${pageBadge(sub.pageStart, sub.pageEnd)}`, { boldPrefix: 'Subbab: ' });
        addBody(sub.summary);
        addBody(sub.mainIdea, { boldPrefix: 'Gagasan Utama: ' });
      }
    }
  }

  if (a.keyPointExtractor) {
    addH1('3. Poin Penting & Ekstraksi');
    a.keyPointExtractor.keyPoints.forEach((kp, idx) =>
      addBody(`${idx + 1}. ${kp.point} ${pageBadge(kp.pageStart, kp.pageEnd)}`)
    );
    if (a.keyPointExtractor.definitions.length) {
      addH2('Definisi Penting');
      a.keyPointExtractor.definitions.forEach((d) =>
        addBody(`${d.definition} ${pageBadge(d.pageStart, d.pageEnd)}`, { boldPrefix: `${d.term}: ` })
      );
    }
    if (a.keyPointExtractor.academicTerms.length) {
      addH2('Istilah Akademik');
      a.keyPointExtractor.academicTerms.forEach((t) =>
        addBody(`${t.definition} ${pageBadge(t.pageStart, t.pageEnd)}`, { boldPrefix: `${t.term}: ` })
      );
    }
    if (a.keyPointExtractor.authorArguments.length) {
      addH2('Argumen Penulis');
      a.keyPointExtractor.authorArguments.forEach((arg) =>
        addBody(`${arg.reasoning} ${pageBadge(arg.pageStart, arg.pageEnd)}`, { boldPrefix: `${arg.claim} — ` })
      );
    }
    if (a.keyPointExtractor.quotesAndEvidence.length) {
      addH2('Dalil & Kutipan');
      a.keyPointExtractor.quotesAndEvidence.forEach((q) => {
        addBody(q.originalText, { rtl: q.isArabic, boldPrefix: q.isArabic ? undefined : `[${q.type.toUpperCase()}] ` });
        addBody(`${q.explanation} ${pageBadge(q.pageStart, q.pageEnd)}`, { italic: true });
      });
    }
  }

  if (a.deepExplanation) {
    addH1('4. Penjelasan Tiga Tingkat');
    addH2('Tingkat Mudah');
    addBody(a.deepExplanation.easy);
    addH2('Tingkat Menengah');
    addBody(a.deepExplanation.medium);
    addH2('Tingkat Mendalam');
    addBody(a.deepExplanation.deep);
    if (a.deepExplanation.analogies.length) {
      addH2('Analogi Pendukung');
      a.deepExplanation.analogies.forEach((an) => addBody(`• ${an}`));
    }
  }

  if (a.arabicAnalysis) {
    addH1('5. Analisis Kitab Arab & Islam');
    a.arabicAnalysis.bilingualPassages.forEach((p) => {
      addBody(p.arabicOriginal, { rtl: true });
      addBody(`${p.indonesianExplanation} ${pageBadge(p.pageStart, p.pageEnd)}`);
    });
    if (a.arabicAnalysis.scholarOpinions.length) {
      addH2('Pendapat Ulama dalam Sumber');
      a.arabicAnalysis.scholarOpinions.forEach((s) =>
        addBody(`${s.opinion} ${pageBadge(s.pageStart, s.pageEnd)}`, { boldPrefix: `${s.scholar}: ` })
      );
    }
  }

  if (a.studyReport) {
    addH1('6. AI Study Report');
    addBody(a.studyReport.overview);
    addH2('Struktur Pembahasan');
    addBody(a.studyReport.discussionStructure);
    addH2('Kesimpulan');
    addBody(a.studyReport.conclusion);
    if (a.studyReport.furtherStudy.length) {
      addH2('Rekomendasi Kajian Lanjutan');
      a.studyReport.furtherStudy.forEach((f) => addBody(`• ${f}`));
    }
  }

  addH1('Catatan Akurasi & Pemisahan Sumber');
  addBody(a.externalKnowledgeNote, { italic: true });

  const wordDoc = new Document({
    sections: [{ properties: {}, children }],
  });
  const blob = await Packer.toBlob(wordDoc);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${safeSlug(a.documentTitle)}-analisis.docx`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Generates a vector printable PDF report via a hidden iframe using pure DOM construction
 * (zero innerHTML injection, native Arabic RTL shaping with Amiri font, no window.open popup).
 */
export function printOrExportPdfReport(a: FullAiAnalysis): void {
  const existing = document.getElementById('ai-study-master-print-frame');
  if (existing) existing.remove();

  const iframe = document.createElement('iframe');
  iframe.id = 'ai-study-master-print-frame';
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument;
  if (!doc) return;

  doc.open();
  doc.write('<!doctype html><html lang="id"><head><meta charset="utf-8"><title></title></head><body></body></html>');
  doc.close();
  doc.title = `Laporan Analisis — ${a.documentTitle}`;

  const style = doc.createElement('style');
  style.textContent = `
    @page { margin: 16mm; }
    body { font-family: "Plus Jakarta Sans", system-ui, -apple-system, sans-serif; color: #111827; font-size: 11pt; line-height: 1.55; margin: 0; }
    h1 { font-size: 18pt; margin: 0 0 6px; color: #1e1b4b; }
    h2 { font-size: 13pt; margin: 20px 0 8px; padding-bottom: 4px; border-bottom: 1px solid #cbd5e1; color: #312e81; page-break-after: avoid; }
    h3 { font-size: 11.5pt; margin: 12px 0 4px; color: #1e293b; page-break-after: avoid; }
    p { margin: 0 0 8px; }
    ul, ol { margin: 4px 0 10px 20px; padding: 0; }
    li { margin-bottom: 4px; }
    .meta { color: #475569; font-size: 9.5pt; margin-bottom: 14px; }
    .badge { display: inline-block; font-size: 8.5pt; color: #4338ca; font-family: monospace; margin-left: 6px; }
    .arabic { font-family: "Amiri", "Traditional Arabic", serif; font-size: 14pt; line-height: 1.9; direction: rtl; text-align: right; background: #f8fafc; padding: 8px 12px; border-right: 3px solid #6366f1; margin: 6px 0; }
    .note { font-size: 9.5pt; color: #475569; background: #f1f5f9; padding: 10px 12px; border-radius: 6px; margin-top: 16px; }
  `;
  doc.head.appendChild(style);

  const root = doc.body;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
    const node = doc.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  root.appendChild(el('h1', undefined, a.documentTitle));
  root.appendChild(
    el(
      'p',
      'meta',
      `AI STUDY MASTER — Laporan Analisis Materi · Cakupan: ${a.pagesCovered}/${a.totalPages} halaman (${a.batchesCompleted}/${a.totalBatches} bagian)`
    )
  );

  if (a.bookSummary) {
    root.appendChild(el('h2', undefined, '1. Ringkasan Keseluruhan Buku'));
    root.appendChild(el('p', undefined, a.bookSummary.overview));
    const pPurpose = el('p');
    pPurpose.appendChild(el('strong', undefined, 'Tujuan Penulisan: '));
    pPurpose.appendChild(doc.createTextNode(a.bookSummary.purpose));
    root.appendChild(pPurpose);
    if (a.bookSummary.mainThemes.length) {
      root.appendChild(el('h3', undefined, 'Tema Utama'));
      const ul = el('ul');
      a.bookSummary.mainThemes.forEach((t) => ul.appendChild(el('li', undefined, t)));
      root.appendChild(ul);
    }
    root.appendChild(el('h3', undefined, 'Hubungan Antar Bab'));
    root.appendChild(el('p', undefined, a.bookSummary.chapterRelations));
    root.appendChild(el('h3', undefined, 'Kesimpulan'));
    root.appendChild(el('p', undefined, a.bookSummary.conclusion));
  }

  if (a.chapterSummaries.length > 0) {
    root.appendChild(el('h2', undefined, '2. Ringkasan Per Bab & Subbab'));
    a.chapterSummaries.forEach((ch) => {
      const h3 = el('h3', undefined, ch.title);
      h3.appendChild(el('span', 'badge', pageBadge(ch.pageStart, ch.pageEnd)));
      root.appendChild(h3);
      root.appendChild(el('p', undefined, ch.mainDiscussion));
      if (ch.keyPoints.length) {
        const ul = el('ul');
        ch.keyPoints.forEach((k) => ul.appendChild(el('li', undefined, k)));
        root.appendChild(ul);
      }
      if (ch.conclusion) {
        const p = el('p');
        p.appendChild(el('strong', undefined, 'Kesimpulan Bab: '));
        p.appendChild(doc.createTextNode(ch.conclusion));
        root.appendChild(p);
      }
    });
  }

  if (a.keyPointExtractor) {
    root.appendChild(el('h2', undefined, '3. Poin Penting & Istilah'));
    const ol = el('ol');
    a.keyPointExtractor.keyPoints.forEach((kp) => {
      const li = el('li', undefined, kp.point);
      li.appendChild(el('span', 'badge', pageBadge(kp.pageStart, kp.pageEnd)));
      ol.appendChild(li);
    });
    root.appendChild(ol);

    if (a.keyPointExtractor.definitions.length) {
      root.appendChild(el('h3', undefined, 'Definisi Penting'));
      const ul = el('ul');
      a.keyPointExtractor.definitions.forEach((d) => {
        const li = el('li');
        li.appendChild(el('strong', undefined, `${d.term}: `));
        li.appendChild(doc.createTextNode(d.definition));
        li.appendChild(el('span', 'badge', pageBadge(d.pageStart, d.pageEnd)));
        ul.appendChild(li);
      });
      root.appendChild(ul);
    }
  }

  if (a.deepExplanation) {
    root.appendChild(el('h2', undefined, '4. Penjelasan Tiga Tingkat'));
    root.appendChild(el('h3', undefined, 'Tingkat Mudah'));
    root.appendChild(el('p', undefined, a.deepExplanation.easy));
    root.appendChild(el('h3', undefined, 'Tingkat Menengah'));
    root.appendChild(el('p', undefined, a.deepExplanation.medium));
    root.appendChild(el('h3', undefined, 'Tingkat Mendalam'));
    root.appendChild(el('p', undefined, a.deepExplanation.deep));
  }

  if (a.arabicAnalysis && a.arabicAnalysis.bilingualPassages.length > 0) {
    root.appendChild(el('h2', undefined, '5. Analisis Kitab Arab & Islam'));
    a.arabicAnalysis.bilingualPassages.forEach((b) => {
      root.appendChild(el('p', 'arabic', b.arabicOriginal));
      const p = el('p', undefined, b.indonesianExplanation);
      p.appendChild(el('span', 'badge', pageBadge(b.pageStart, b.pageEnd)));
      root.appendChild(p);
    });
  }

  if (a.studyReport) {
    root.appendChild(el('h2', undefined, '6. AI Study Report'));
    root.appendChild(el('p', undefined, a.studyReport.overview));
    root.appendChild(el('h3', undefined, 'Kesimpulan'));
    root.appendChild(el('p', undefined, a.studyReport.conclusion));
    if (a.studyReport.furtherStudy.length) {
      root.appendChild(el('h3', undefined, 'Perlu Dipelajari Lebih Lanjut'));
      const ul = el('ul');
      a.studyReport.furtherStudy.forEach((f) => ul.appendChild(el('li', undefined, f)));
      root.appendChild(ul);
    }
  }

  root.appendChild(el('p', 'note', `Catatan Akurasi: ${a.externalKnowledgeNote}`));

  window.setTimeout(() => {
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
  }, 150);
}
