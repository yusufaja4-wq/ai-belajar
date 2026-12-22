import { AlignmentType, Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import type {
  MindMapCollection,
  MindMapNodeColor,
  QuestionBankSet,
  QuizCollection,
  SmartMindMapNode,
  SpacedFlashcard,
} from '../types';

export const COLOR_HEX: Record<MindMapNodeColor, { stroke: string; fill: string; text: string }> = {
  indigo: { stroke: '#6366f1', fill: '#181b32', text: '#e0e7ff' },
  violet: { stroke: '#8b5cf6', fill: '#221735', text: '#ede9fe' },
  blue: { stroke: '#3b82f6', fill: '#132036', text: '#dbeafe' },
  emerald: { stroke: '#10b981', fill: '#112922', text: '#d1fae5' },
  amber: { stroke: '#f59e0b', fill: '#2d2111', text: '#fef3c7' },
  rose: { stroke: '#f43f5e', fill: '#2e1620', text: '#ffe4e6' },
  cyan: { stroke: '#06b6d4', fill: '#102830', text: '#cffafe' },
};

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function sanitizeFilename(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9\u0600-\u06FF]+/gi, '-').replace(/^-|-$/g, '').slice(0, 60) || 'export';
}

export function buildMindMapSvgString(collection: MindMapCollection): string {
  const nodes = collection.nodes;
  const colW = 280;
  const nodeW = 220;
  const nodeH = 74;
  const rowGap = 96;

  const childrenMap = new Map<string, SmartMindMapNode[]>();
  const nodeById = new Map<string, SmartMindMapNode>();
  nodes.forEach((n) => {
    nodeById.set(n.id, n);
    if (n.parentId) {
      const list = childrenMap.get(n.parentId) ?? [];
      list.push(n);
      childrenMap.set(n.parentId, list);
    }
  });

  const roots = nodes.filter((n) => !n.parentId || !nodeById.has(n.parentId));
  const pos = new Map<string, { x: number; y: number; depth: number; node: SmartMindMapNode }>();
  let cursorY = 72;
  let maxDepth = 0;

  const place = (node: SmartMindMapNode, depth: number): number => {
    if (depth > maxDepth) maxDepth = depth;
    const kids = node.collapsed ? [] : childrenMap.get(node.id) ?? [];
    if (kids.length === 0) {
      const y = cursorY;
      cursorY += rowGap;
      pos.set(node.id, { x: 40 + depth * colW, y, depth, node });
      return y;
    }
    const ys = kids.map((k) => place(k, depth + 1));
    const midY = (ys[0] + ys[ys.length - 1]) / 2;
    pos.set(node.id, { x: 40 + depth * colW, y: midY, depth, node });
    return midY;
  };

  roots.forEach((r) => {
    place(r, 0);
    cursorY += 20;
  });

  const width = Math.max(900, (maxDepth + 1) * colW + 100);
  const height = Math.max(460, cursorY + 40);

  const edgePaths: string[] = [];
  pos.forEach(({ x, y, node }) => {
    if (!node.parentId) return;
    const parent = pos.get(node.parentId);
    if (!parent) return;
    const x1 = parent.x + nodeW;
    const y1 = parent.y + nodeH / 2;
    const x2 = x;
    const y2 = y + nodeH / 2;
    const cx = (x1 + x2) / 2;
    const stroke = COLOR_HEX[node.color]?.stroke ?? '#6366f1';
    edgePaths.push(
      `<path d="M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}" fill="none" stroke="${stroke}" stroke-opacity="0.65" stroke-width="2" />`
    );
  });

  const crossPaths: string[] = [];
  for (const cl of collection.crossLinks || []) {
    const a = pos.get(cl.fromId);
    const b = pos.get(cl.toId);
    if (!a || !b) continue;
    const x1 = a.x + nodeW / 2;
    const y1 = a.y + nodeH;
    const x2 = b.x + nodeW / 2;
    const y2 = b.y;
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    crossPaths.push(
      `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#a78bfa" stroke-dasharray="6 5" stroke-width="1.5" stroke-opacity="0.7" />` +
        `<text x="${mx}" y="${my - 4}" fill="#c4b5fd" font-size="10" text-anchor="middle" font-family="sans-serif">${escapeXml(cl.label)}</text>`
    );
  }

  const nodeRects: string[] = [];
  pos.forEach(({ x, y, node }) => {
    const c = COLOR_HEX[node.color] ?? COLOR_HEX.indigo;
    const title = node.title.length > 34 ? `${node.title.slice(0, 32)}…` : node.title;
    const desc = node.description.length > 42 ? `${node.description.slice(0, 40)}…` : node.description;
    const dir = node.isArabic ? 'rtl' : 'ltr';
    nodeRects.push(
      `<g>` +
        `<rect x="${x}" y="${y}" width="${nodeW}" height="${nodeH}" rx="12" fill="${c.fill}" stroke="${c.stroke}" stroke-width="1.6" />` +
        `<text x="${node.isArabic ? x + nodeW - 14 : x + 14}" y="${y + 28}" fill="${c.text}" font-size="13" font-weight="600" direction="${dir}" text-anchor="${node.isArabic ? 'end' : 'start'}" font-family="'Plus Jakarta Sans', 'Amiri', sans-serif">${escapeXml(title)}</text>` +
        `<text x="${x + 14}" y="${y + 49}" fill="#a1a1aa" font-size="10.5" font-family="'Plus Jakarta Sans', sans-serif">${escapeXml(desc)}</text>` +
        (node.pageRef
          ? `<text x="${x + nodeW - 12}" y="${y + nodeH - 8}" fill="#818cf8" font-size="9.5" text-anchor="end" font-family="monospace">hal. ${node.pageRef}</text>`
          : '') +
        `</g>`
    );
  });

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="100%" height="100%" fill="#0C0E14" />
  <text x="40" y="38" fill="#f4f4f5" font-size="18" font-weight="700" font-family="'Plus Jakarta Sans', sans-serif">${escapeXml(collection.title)}</text>
  ${edgePaths.join('\n  ')}
  ${crossPaths.join('\n  ')}
  ${nodeRects.join('\n  ')}
</svg>`;
}

export function exportMindMapSvg(collection: MindMapCollection) {
  const svg = buildMindMapSvgString(collection);
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  triggerDownload(blob, `${sanitizeFilename(collection.title)}-mindmap.svg`);
}

export async function exportMindMapPng(collection: MindMapCollection): Promise<void> {
  const svg = buildMindMapSvgString(collection);
  const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  await new Promise<void>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = 2;
      const canvas = document.createElement('canvas');
      canvas.width = img.width * scale;
      canvas.height = img.height * scale;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        URL.revokeObjectURL(url);
        reject(new Error('Canvas tidak tersedia.'));
        return;
      }
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      canvas.toBlob((blob) => {
        if (!blob) {
          reject(new Error('Gagal mengonversi ke PNG.'));
          return;
        }
        triggerDownload(blob, `${sanitizeFilename(collection.title)}-mindmap.png`);
        resolve();
      }, 'image/png');
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Gagal merender SVG ke PNG.'));
    };
    img.src = url;
  });
}

export async function exportQuizOrExamDocx(collection: QuizCollection): Promise<void> {
  const children: Paragraph[] = [
    new Paragraph({
      text: collection.title,
      heading: HeadingLevel.HEADING_1,
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `Jenis: ${collection.kind === 'exam' ? 'Ujian' : 'Kuis'} | Kesulitan: ${collection.difficulty.toUpperCase()} | Durasi: ${collection.durationMinutes} menit | Total: ${collection.questions.length} soal`,
          italics: true,
          color: '4B5563',
        }),
      ],
      spacing: { after: 300 },
    }),
  ];

  collection.questions.forEach((q, i) => {
    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: `${i + 1}. [${q.topic}${q.pageRef ? ` · hal. ${q.pageRef}` : ''}] `,
            bold: true,
          }),
          new TextRun({ text: q.question }),
        ],
        spacing: { before: 180, after: 80 },
      })
    );
    if (q.arabicText) {
      children.push(
        new Paragraph({
          alignment: AlignmentType.RIGHT,
          bidirectional: true,
          children: [new TextRun({ text: q.arabicText, size: 28, rightToLeft: true })],
          spacing: { after: 80 },
        })
      );
    }
    if (q.options && q.options.length > 0) {
      q.options.forEach((opt, idx) => {
        children.push(
          new Paragraph({
            text: `   ${String.fromCharCode(65 + idx)}. ${opt}`,
            spacing: { after: 40 },
          })
        );
      });
    } else if (q.matchingPairs && q.matchingPairs.length > 0) {
      q.matchingPairs.forEach((pair) => {
        children.push(
          new Paragraph({
            text: `   • ${pair.left}  ↔  ${pair.right}`,
            spacing: { after: 40 },
          })
        );
      });
    } else {
      children.push(
        new Paragraph({
          text: '   Jawaban: ____________________________________________',
          spacing: { after: 60 },
        })
      );
    }
  });

  // Answer Key Page
  children.push(
    new Paragraph({
      text: 'KUNCI JAWABAN & PEMBAHASAN',
      heading: HeadingLevel.HEADING_2,
      pageBreakBefore: true,
    })
  );

  collection.questions.forEach((q, i) => {
    const ansLabel =
      q.options && typeof q.correctIndex === 'number'
        ? `${String.fromCharCode(65 + q.correctIndex)}. ${q.options[q.correctIndex]}`
        : q.expectedAnswer;
    children.push(
      new Paragraph({
        children: [
          new TextRun({ text: `${i + 1}. Kunci: ${ansLabel}`, bold: true }),
          new TextRun({ text: ` — ${q.explanation}` }),
        ],
        spacing: { after: 100 },
      })
    );
  });

  const doc = new Document({ sections: [{ children }] });
  const blob = await Packer.toBlob(doc);
  triggerDownload(blob, `${sanitizeFilename(collection.title)}.docx`);
}

export function formatFlashcardsPlainText(cards: SpacedFlashcard[]): string {
  return cards
    .map(
      (c, i) =>
        `${i + 1}. [${c.deck} · ${c.cardType}]\nDepan: ${c.front}${c.arabicText ? `\nArab: ${c.arabicText}` : ''}\nBelakang: ${c.back}${c.explanation ? `\nPenjelasan: ${c.explanation}` : ''}`
    )
    .join('\n\n---\n\n');
}

export function formatQuestionSetPlainText(set: QuestionBankSet): string {
  return (
    `${set.title}\n` +
    set.questions
      .map(
        (q, i) =>
          `${i + 1}. [${q.category}${q.pageRef ? ` · hal. ${q.pageRef}` : ''}] ${q.question}${q.arabicExcerpt ? `\n${q.arabicExcerpt}` : ''}\nPetunjuk: ${q.hint}\nKerangka Jawaban: ${q.suggestedAnswerOutline}`
      )
      .join('\n\n')
  );
}
