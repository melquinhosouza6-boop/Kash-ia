import { jsPDF } from 'jspdf';
import {
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import ExcelJSImport from 'exceljs';
import PptxGenJSImport from 'pptxgenjs';
import JSZip from 'jszip';
import { extractText } from 'unpdf';
import type { MessageAttachment } from '../db/schema.ts';
import { sanitizeFilename } from './toolSecurity.ts';

const ExcelJS =
  (ExcelJSImport as unknown as { default?: typeof ExcelJSImport }).default ||
  ExcelJSImport;

const PptxGenJS =
  (PptxGenJSImport as unknown as { default?: typeof PptxGenJSImport }).default ||
  PptxGenJSImport;

export type SupportedDocumentFormat =
  | 'pdf'
  | 'docx'
  | 'xlsx'
  | 'pptx'
  | 'csv'
  | 'txt'
  | 'md'
  | 'html'
  | 'zip';

export interface DocumentSectionInput {
  heading?: string;
  body?: string;
  bullets?: string[];
  table?: {
    headers: string[];
    rows: Array<Array<string | number | boolean>>;
  };
}

export interface SpreadsheetSheetInput {
  name: string;
  columns: string[];
  rows: Array<Array<string | number | boolean | null>>;
}

export interface PresentationSlideInput {
  title: string;
  subtitle?: string;
  bullets?: string[];
  body?: string;
  notes?: string;
}

export interface GenerateDocumentPayload {
  format: SupportedDocumentFormat;
  filename: string;
  title?: string;
  subtitle?: string;
  content?: string;
  sections?: DocumentSectionInput[];
  sheets?: SpreadsheetSheetInput[];
  slides?: PresentationSlideInput[];
  files?: Array<{ path: string; content: string }>;
}

export interface GeneratedDocumentResult {
  filename: string;
  mimeType: string;
  language: string;
  isBinary: boolean;
  storedContent: string; // UTF-8 string if !isBinary, base64 if isBinary
  sizeBytes: number;
}

export const FORMAT_MIME_MAP: Record<SupportedDocumentFormat, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  csv: 'text/csv;charset=utf-8',
  txt: 'text/plain;charset=utf-8',
  md: 'text/markdown;charset=utf-8',
  html: 'text/html;charset=utf-8',
  zip: 'application/zip',
};

function ensureExtension(filename: string, format: SupportedDocumentFormat): string {
  const safe = sanitizeFilename(filename);
  const base = safe.replace(/\.[^.]+$/, '');
  return `${base || 'documento_kash'}.${format}`;
}

function escapeCsvCell(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sanitizePdfText(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/[\u2192\u21D2]/g, '->')
    .replace(/[\u2190\u21D0]/g, '<-')
    .replace(/\u2194/g, '<->')
    .replace(/[\u2713\u2714\u2705]/g, '[OK]')
    .replace(/[\u2717\u2718\u274C]/g, '[X]')
    .replace(/\u2248/g, '~=')
    .replace(/\u2264/g, '<=')
    .replace(/\u2265/g, '>=')
    .replace(/\u2260/g, '!=')
    .replace(/\u00A0/g, ' ')
    // Strip unsupported emojis / non-WinAnsi astral glyphs so Helvetica never prints mojibake
    .replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, '')
    .replace(/[^\x09\x0A\x20-\xFF\u20AC\u2022]/g, '');
}

interface InlineRun {
  text: string;
  bold: boolean;
  code: boolean;
}

function normalizeMarkdownLinksAndEmphasis(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1 ($2)')
    .replace(/\*\*\*([^*]+)\*\*\*/g, '**$1**')
    .replace(/__([^_]+)__/g, '**$1**')
    .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1$2');
}

function parseInlineRuns(text: string): InlineRun[] {
  const clean = sanitizePdfText(normalizeMarkdownLinksAndEmphasis(text));
  const runs: InlineRun[] = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIdx = 0;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(clean)) !== null) {
    if (m.index > lastIdx) {
      runs.push({ text: clean.slice(lastIdx, m.index), bold: false, code: false });
    }
    const token = m[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      runs.push({ text: token.slice(2, -2), bold: true, code: false });
    } else if (token.startsWith('`') && token.endsWith('`')) {
      runs.push({ text: token.slice(1, -1), bold: false, code: true });
    }
    lastIdx = regex.lastIndex;
  }
  if (lastIdx < clean.length) {
    runs.push({ text: clean.slice(lastIdx), bold: false, code: false });
  }
  return runs.length ? runs : [{ text: '', bold: false, code: false }];
}

function parseMarkdownTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => sanitizePdfText(cell.trim()));
}

function isMarkdownTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|') && !trimmed.includes('-')) return false;
  const cells = parseMarkdownTableRow(trimmed);
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

export async function generateRealDocument(
  payload: GenerateDocumentPayload
): Promise<GeneratedDocumentResult> {
  const format = payload.format;
  const filename = ensureExtension(payload.filename || payload.title || 'documento', format);
  const title = (payload.title || filename).trim();

  if (format === 'txt' || format === 'md') {
    const parts: string[] = [];
    if (title) parts.push(format === 'md' ? `# ${title}` : title);
    if (payload.subtitle) parts.push(payload.subtitle);
    if (payload.content) parts.push(payload.content);
    for (const sec of payload.sections || []) {
      if (sec.heading) parts.push(format === 'md' ? `\n## ${sec.heading}` : `\n${sec.heading}`);
      if (sec.body) parts.push(sec.body);
      if (sec.bullets?.length) {
        parts.push(sec.bullets.map((b) => `- ${b}`).join('\n'));
      }
      if (sec.table?.headers?.length) {
        if (format === 'md') {
          parts.push(`| ${sec.table.headers.join(' | ')} |`);
          parts.push(`| ${sec.table.headers.map(() => '---').join(' | ')} |`);
          for (const row of sec.table.rows || []) {
            parts.push(`| ${row.map((c) => String(c ?? '')).join(' | ')} |`);
          }
        } else {
          parts.push(sec.table.headers.join('\t'));
          for (const row of sec.table.rows || []) {
            parts.push(row.map((c) => String(c ?? '')).join('\t'));
          }
        }
      }
    }
    const text = parts.join('\n\n').trim() || ' ';
    return {
      filename,
      mimeType: FORMAT_MIME_MAP[format],
      language: format === 'md' ? 'markdown' : 'text',
      isBinary: false,
      storedContent: text,
      sizeBytes: Buffer.byteLength(text, 'utf8'),
    };
  }

  if (format === 'csv') {
    const lines: string[] = [];
    const firstSheet = payload.sheets?.[0];
    if (firstSheet) {
      if (firstSheet.columns?.length) {
        lines.push(firstSheet.columns.map(escapeCsvCell).join(','));
      }
      for (const row of firstSheet.rows || []) {
        lines.push(row.map(escapeCsvCell).join(','));
      }
    } else if (payload.sections?.some((s) => s.table)) {
      const table = payload.sections.find((s) => s.table)!.table!;
      lines.push(table.headers.map(escapeCsvCell).join(','));
      for (const row of table.rows || []) {
        lines.push(row.map(escapeCsvCell).join(','));
      }
    } else if (payload.content) {
      lines.push(payload.content.trim());
    }
    const csvText = lines.join('\n') || 'coluna_1\n';
    return {
      filename,
      mimeType: FORMAT_MIME_MAP.csv,
      language: 'csv',
      isBinary: false,
      storedContent: csvText,
      sizeBytes: Buffer.byteLength(csvText, 'utf8'),
    };
  }

  if (format === 'html') {
    let htmlText = payload.content?.trim() || '';
    if (!/<html[\s>]/i.test(htmlText)) {
      const sectionHtml = (payload.sections || [])
        .map((s) => {
          const h = s.heading ? `<h2>${escapeHtml(s.heading)}</h2>` : '';
          const p = s.body ? `<p>${escapeHtml(s.body).replace(/\n/g, '<br/>')}</p>` : '';
          const ul = s.bullets?.length
            ? `<ul>${s.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}</ul>`
            : '';
          return `<section>${h}${p}${ul}</section>`;
        })
        .join('\n');

      htmlText = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; max-width: 900px; margin: 40px auto; padding: 0 20px; line-height: 1.65; color: #0f172a; background: #f8fafc; }
    h1 { font-size: 28px; margin-bottom: 6px; }
    h2 { font-size: 20px; margin-top: 28px; color: #1e293b; }
    section { background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; padding: 20px; margin-top: 16px; }
  </style>
</head>
<body>
  <h1>${escapeHtml(title)}</h1>
  ${payload.subtitle ? `<p>${escapeHtml(payload.subtitle)}</p>` : ''}
  ${htmlText ? `<div>${htmlText}</div>` : ''}
  ${sectionHtml}
</body>
</html>`;
    }
    return {
      filename,
      mimeType: FORMAT_MIME_MAP.html,
      language: 'html',
      isBinary: false,
      storedContent: htmlText,
      sizeBytes: Buffer.byteLength(htmlText, 'utf8'),
    };
  }

  if (format === 'pdf') {
    const doc = new jsPDF({ unit: 'pt', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const marginX = 46;
    const topMargin = 50;
    const bottomMargin = 52;
    const maxW = pageWidth - marginX * 2;
    let y = topMargin;

    const safeTitle = sanitizePdfText(title);
    const safeSubtitle = sanitizePdfText(payload.subtitle || '');

    const addNewPage = () => {
      doc.addPage();
      y = topMargin + 14;
    };

    const ensureSpace = (needed: number) => {
      if (y + needed > pageHeight - bottomMargin) {
        addNewPage();
        return true;
      }
      return false;
    };

    // Draw rich inline-formatted paragraph (supports **bold** and `code`)
    const drawInlineParagraph = (
      rawText: string,
      opts: { x?: number; width?: number; fontSize?: number; lineHeight?: number; color?: [number, number, number]; baseBold?: boolean } = {}
    ) => {
      const xStart = opts.x ?? marginX;
      const boxW = opts.width ?? maxW;
      const fontSize = opts.fontSize ?? 10.5;
      const lineHeight = opts.lineHeight ?? Math.round(fontSize * 1.48);
      const color = opts.color ?? [30, 41, 59];

      const runs = parseInlineRuns(rawText);
      type WordPiece = { word: string; bold: boolean; code: boolean; spaceAfter: boolean };
      const words: WordPiece[] = [];
      for (const run of runs) {
        const parts = run.text.split(/(\s+)/);
        for (let i = 0; i < parts.length; i++) {
          const part = parts[i];
          if (!part) continue;
          if (/^\s+$/.test(part)) {
            if (words.length > 0) words[words.length - 1].spaceAfter = true;
          } else {
            words.push({
              word: part,
              bold: Boolean(opts.baseBold || run.bold),
              code: run.code,
              spaceAfter: false,
            });
          }
        }
      }

      if (words.length === 0) {
        y += Math.round(lineHeight * 0.55);
        return;
      }

      const measurePiece = (piece: WordPiece, includeSpace: boolean): number => {
        doc.setFont(piece.code ? 'courier' : 'helvetica', piece.bold ? 'bold' : 'normal');
        doc.setFontSize(piece.code ? fontSize - 0.5 : fontSize);
        return doc.getTextWidth(piece.word + (includeSpace && piece.spaceAfter ? ' ' : ''));
      };

      const lines: WordPiece[][] = [];
      let currentLine: WordPiece[] = [];
      let currentW = 0;

      for (const piece of words) {
        const w = measurePiece(piece, true);
        if (currentLine.length > 0 && currentW + w > boxW) {
          lines.push(currentLine);
          currentLine = [piece];
          currentW = measurePiece(piece, true);
        } else {
          currentLine.push(piece);
          currentW += w;
        }
      }
      if (currentLine.length > 0) lines.push(currentLine);

      for (const linePieces of lines) {
        ensureSpace(lineHeight);
        let cursorX = xStart;
        for (let i = 0; i < linePieces.length; i++) {
          const p = linePieces[i];
          const isLast = i === linePieces.length - 1;
          const textOut = p.word + (!isLast && p.spaceAfter ? ' ' : '');
          doc.setFont(p.code ? 'courier' : 'helvetica', p.bold ? 'bold' : 'normal');
          doc.setFontSize(p.code ? fontSize - 0.5 : fontSize);
          if (p.code) {
            const tw = doc.getTextWidth(p.word);
            doc.setFillColor(241, 245, 249);
            doc.roundedRect(cursorX - 2, y - fontSize + 1.5, tw + 4, fontSize + 2.5, 2, 2, 'F');
            doc.setTextColor(15, 23, 42);
          } else {
            doc.setTextColor(color[0], color[1], color[2]);
          }
          doc.text(textOut, cursorX, y);
          cursorX += doc.getTextWidth(textOut);
        }
        y += lineHeight;
      }
    };

    const drawPdfTable = (headersRaw: string[], rowsRaw: Array<Array<string | number | boolean>>) => {
      const colCount = Math.max(
        headersRaw.length,
        ...rowsRaw.map((r) => (Array.isArray(r) ? r.length : 0)),
        1
      );
      const headers = Array.from({ length: colCount }, (_, i) =>
        sanitizePdfText(String(headersRaw[i] ?? `Coluna ${i + 1}`))
      );
      const rows = rowsRaw.map((r) =>
        Array.from({ length: colCount }, (_, i) => sanitizePdfText(String(r?.[i] ?? '')))
      );

      // Compute proportional column widths from header + content samples
      const weights = Array.from({ length: colCount }, (_, cIdx) => {
        let maxLen = Math.max(headers[cIdx].length, 6);
        for (const row of rows.slice(0, 25)) {
          maxLen = Math.max(maxLen, Math.min(row[cIdx].length, 44));
        }
        return Math.min(Math.max(maxLen, 8), 42);
      });
      const weightSum = weights.reduce((a, b) => a + b, 0) || colCount;
      const minColW = Math.min(54, maxW / colCount);
      let colWidths = weights.map((w) => Math.max(minColW, (w / weightSum) * maxW));
      const widthSum = colWidths.reduce((a, b) => a + b, 0);
      colWidths = colWidths.map((w) => (w / widthSum) * maxW);

      const cellPadX = 7;
      const cellPadY = 6;
      const lineH = 12.5;

      const renderHeaderRow = () => {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.2);
        const wrappedHeader = headers.map((h, i) =>
          doc.splitTextToSize(h, Math.max(18, colWidths[i] - cellPadX * 2)) as string[]
        );
        const maxLines = Math.max(1, ...wrappedHeader.map((l) => l.length));
        const rowH = maxLines * lineH + cellPadY * 2;
        ensureSpace(rowH + 14);

        doc.setFillColor(15, 23, 42);
        doc.rect(marginX, y, maxW, rowH, 'F');
        doc.setDrawColor(15, 23, 42);
        doc.setLineWidth(0.5);
        doc.rect(marginX, y, maxW, rowH, 'S');

        let cx = marginX;
        doc.setTextColor(255, 255, 255);
        for (let i = 0; i < colCount; i++) {
          const lines = wrappedHeader[i];
          lines.forEach((ln, li) => {
            doc.text(ln, cx + cellPadX, y + cellPadY + 9 + li * lineH);
          });
          if (i > 0) {
            doc.setDrawColor(51, 65, 85);
            doc.line(cx, y, cx, y + rowH);
          }
          cx += colWidths[i];
        }
        y += rowH;
      };

      y += 4;
      renderHeaderRow();

      rows.forEach((row, rIdx) => {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        const wrappedCells = row.map((cell, i) => {
          const lines = doc.splitTextToSize(cell || '-', Math.max(18, colWidths[i] - cellPadX * 2)) as string[];
          return lines.length ? lines : [''];
        });
        const maxLines = Math.max(1, ...wrappedCells.map((l) => l.length));
        const rowH = maxLines * lineH + cellPadY * 2;

        if (y + rowH > pageHeight - bottomMargin) {
          addNewPage();
          renderHeaderRow();
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(9);
        }

        if (rIdx % 2 === 1) {
          doc.setFillColor(248, 250, 252);
          doc.rect(marginX, y, maxW, rowH, 'F');
        } else {
          doc.setFillColor(255, 255, 255);
          doc.rect(marginX, y, maxW, rowH, 'F');
        }

        doc.setDrawColor(203, 213, 225);
        doc.setLineWidth(0.5);
        doc.rect(marginX, y, maxW, rowH, 'S');

        let cx = marginX;
        doc.setTextColor(30, 41, 59);
        for (let i = 0; i < colCount; i++) {
          if (i > 0) {
            doc.line(cx, y, cx, y + rowH);
          }
          wrappedCells[i].forEach((ln, li) => {
            doc.text(ln, cx + cellPadX, y + cellPadY + 9 + li * lineH);
          });
          cx += colWidths[i];
        }
        y += rowH;
      });
      y += 8;
    };

    const drawHeading = (text: string, level: 1 | 2 | 3) => {
      const cleanH = sanitizePdfText(text).replace(/\*\*/g, '');
      if (!cleanH) return;
      const size = level === 1 ? 14.5 : level === 2 ? 12.5 : 11;
      const lh = level === 1 ? 19 : level === 2 ? 17 : 15;
      y += level === 1 ? 8 : 5;
      ensureSpace(lh + (level === 1 ? 44 : 34));
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(size);
      doc.setTextColor(15, 23, 42);
      const lines = doc.splitTextToSize(cleanH, maxW - (level === 2 ? 8 : 0)) as string[];
      if (level === 2) {
        doc.setFillColor(37, 99, 235);
        doc.rect(marginX, y - size + 3, 3, lines.length * lh - 2, 'F');
      }
      for (const ln of lines) {
        ensureSpace(lh);
        doc.text(ln, marginX + (level === 2 ? 9 : 0), y);
        y += lh;
      }
      if (level === 1) {
        doc.setDrawColor(203, 213, 225);
        doc.setLineWidth(0.7);
        doc.line(marginX, y - 4, marginX + maxW, y - 4);
        y += 4;
      } else {
        y += 2;
      }
    };

    const drawMarkdownText = (rawMarkdown: string) => {
      const lines = sanitizePdfText(rawMarkdown).split('\n');
      let i = 0;
      while (i < lines.length) {
        const line = lines[i];
        const trimmed = line.trim();

        if (!trimmed) {
          y += 5;
          i++;
          continue;
        }

        // Fenced code block
        if (trimmed.startsWith('```')) {
          const codeLines: string[] = [];
          i++;
          while (i < lines.length && !lines[i].trim().startsWith('```')) {
            codeLines.push(lines[i]);
            i++;
          }
          i++; // skip closing ```
          const wrappedCode: string[] = [];
          doc.setFont('courier', 'normal');
          doc.setFontSize(8.8);
          for (const cl of codeLines) {
            const parts = doc.splitTextToSize(cl || ' ', maxW - 20) as string[];
            wrappedCode.push(...parts);
          }
          const codeLineH = 12;
          let idx = 0;
          while (idx < wrappedCode.length) {
            const availLines = Math.max(
              2,
              Math.floor((pageHeight - bottomMargin - y - 16) / codeLineH)
            );
            if (availLines < 2) {
              addNewPage();
              continue;
            }
            const slice = wrappedCode.slice(idx, idx + availLines);
            const boxH = slice.length * codeLineH + 14;
            doc.setFillColor(241, 245, 249);
            doc.setDrawColor(203, 213, 225);
            doc.setLineWidth(0.6);
            doc.roundedRect(marginX, y, maxW, boxH, 4, 4, 'FD');
            doc.setFont('courier', 'normal');
            doc.setFontSize(8.8);
            doc.setTextColor(15, 23, 42);
            slice.forEach((cl, li) => {
              doc.text(cl, marginX + 10, y + 14 + li * codeLineH);
            });
            y += boxH + 6;
            idx += slice.length;
          }
          continue;
        }

        // Horizontal rule
        if (/^([-*_]){3,}$/.test(trimmed)) {
          ensureSpace(12);
          doc.setDrawColor(203, 213, 225);
          doc.setLineWidth(0.6);
          doc.line(marginX, y + 3, marginX + maxW, y + 3);
          y += 10;
          i++;
          continue;
        }

        // Headings
        const hMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
        if (hMatch) {
          const lvl = Math.min(3, hMatch[1].length) as 1 | 2 | 3;
          drawHeading(hMatch[2], lvl);
          i++;
          continue;
        }

        // Markdown pipe table
        if (
          trimmed.includes('|') &&
          i + 1 < lines.length &&
          isMarkdownTableSeparator(lines[i + 1])
        ) {
          const headers = parseMarkdownTableRow(trimmed);
          i += 2;
          const rows: string[][] = [];
          while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim() !== '') {
            rows.push(parseMarkdownTableRow(lines[i]));
            i++;
          }
          drawPdfTable(headers, rows);
          continue;
        }

        // Blockquote / callout
        if (trimmed.startsWith('>')) {
          const quoteParts: string[] = [];
          while (i < lines.length && lines[i].trim().startsWith('>')) {
            quoteParts.push(lines[i].trim().replace(/^>\s?/, ''));
            i++;
          }
          const quoteText = quoteParts.join(' ');
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(10);
          const qLines = doc.splitTextToSize(quoteText.replace(/\*\*/g, ''), maxW - 24) as string[];
          const boxH = qLines.length * 14.5 + 14;
          ensureSpace(boxH + 4);
          doc.setFillColor(239, 246, 255);
          doc.roundedRect(marginX, y, maxW, boxH, 4, 4, 'F');
          doc.setFillColor(37, 99, 235);
          doc.rect(marginX, y, 3.5, boxH, 'F');
          y += 14;
          drawInlineParagraph(quoteText, {
            x: marginX + 12,
            width: maxW - 20,
            fontSize: 10,
            lineHeight: 14.5,
            color: [30, 58, 138],
          });
          y += 8;
          continue;
        }

        // Bullet or numbered list item
        const bulletMatch = trimmed.match(/^[-*\u2022]\s+(.+)$/);
        const numMatch = trimmed.match(/^(\d+[.)])\s+(.+)$/);
        if (bulletMatch || numMatch) {
          const marker = numMatch ? numMatch[1] : '\u2022';
          const itemText = bulletMatch ? bulletMatch[1] : numMatch![2];
          ensureSpace(16);
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(10.5);
          doc.setTextColor(37, 99, 235);
          doc.text(marker, marginX + 6, y);
          drawInlineParagraph(itemText, {
            x: marginX + (numMatch ? 24 : 18),
            width: maxW - (numMatch ? 24 : 18),
            fontSize: 10.5,
            lineHeight: 15,
            color: [30, 41, 59],
          });
          y += 2;
          i++;
          continue;
        }

        // Normal paragraph (collect adjacent plain lines until blank or block token)
        const paraLines: string[] = [trimmed];
        i++;
        while (i < lines.length) {
          const nxt = lines[i].trim();
          if (
            !nxt ||
            nxt.startsWith('```') ||
            nxt.startsWith('#') ||
            nxt.startsWith('>') ||
            /^[-*\u2022]\s+/.test(nxt) ||
            /^\d+[.)]\s+/.test(nxt) ||
            /^([-*_]){3,}$/.test(nxt) ||
            (nxt.includes('|') && i + 1 < lines.length && isMarkdownTableSeparator(lines[i + 1]))
          ) {
            break;
          }
          paraLines.push(nxt);
          i++;
        }
        drawInlineParagraph(paraLines.join(' '), {
          x: marginX,
          width: maxW,
          fontSize: 10.5,
          lineHeight: 15.5,
          color: [30, 41, 59],
        });
        y += 4;
      }
    };

    // Executive Cover/Header Block on Page 1
    doc.setFillColor(37, 99, 235);
    doc.rect(0, 0, pageWidth, 6, 'F');

    const dateLabel = new Date().toLocaleDateString('pt-BR');
    doc.setFillColor(239, 246, 255);
    doc.setDrawColor(191, 219, 254);
    doc.roundedRect(marginX, 24, 114, 18, 4, 4, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(29, 78, 216);
    doc.text('KASH IA  ·  DOCUMENTO', marginX + 8, 35.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    const dateW = doc.getTextWidth(`Gerado em ${dateLabel}`);
    doc.text(`Gerado em ${dateLabel}`, pageWidth - marginX - dateW, 35.5);

    y = 66;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(19);
    doc.setTextColor(15, 23, 42);
    const titleLines = doc.splitTextToSize(safeTitle, maxW) as string[];
    for (const line of titleLines) {
      ensureSpace(24);
      doc.text(line, marginX, y);
      y += 23;
    }

    if (safeSubtitle) {
      y += 2;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(11);
      doc.setTextColor(71, 85, 105);
      const subLines = doc.splitTextToSize(safeSubtitle, maxW) as string[];
      for (const line of subLines) {
        ensureSpace(16);
        doc.text(line, marginX, y);
        y += 16;
      }
    }

    y += 4;
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(1);
    doc.line(marginX, y, marginX + maxW, y);
    y += 18;

    if (payload.content) {
      drawMarkdownText(payload.content);
      y += 6;
    }

    for (const sec of payload.sections || []) {
      if (sec.heading) {
        drawHeading(sec.heading, 2);
      }
      if (sec.body) {
        drawMarkdownText(sec.body);
      }
      if (sec.bullets?.length) {
        for (const b of sec.bullets) {
          ensureSpace(16);
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(10.5);
          doc.setTextColor(37, 99, 235);
          doc.text('\u2022', marginX + 6, y);
          drawInlineParagraph(String(b ?? ''), {
            x: marginX + 18,
            width: maxW - 18,
            fontSize: 10.5,
            lineHeight: 15,
            color: [30, 41, 59],
          });
          y += 2;
        }
        y += 4;
      }
      if (sec.table?.headers?.length) {
        drawPdfTable(sec.table.headers, sec.table.rows || []);
      }
      y += 6;
    }

    // Running Header (pages 2+) and Page Footer (all pages)
    const totalPages = doc.getNumberOfPages();
    const shortHeaderTitle =
      safeTitle.length > 62 ? `${safeTitle.slice(0, 59)}...` : safeTitle;
    for (let p = 1; p <= totalPages; p++) {
      doc.setPage(p);
      if (p > 1) {
        doc.setFillColor(37, 99, 235);
        doc.rect(0, 0, pageWidth, 4, 'F');
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.2);
        doc.setTextColor(100, 116, 139);
        doc.text(shortHeaderTitle, marginX, 26);
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.5);
        doc.line(marginX, 32, marginX + maxW, 32);
      }

      const footerY = pageHeight - 26;
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.5);
      doc.line(marginX, footerY - 12, marginX + maxW, footerY - 12);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.2);
      doc.setTextColor(100, 116, 139);
      doc.text('KASH IA  ·  Documento gerado com formatação executiva', marginX, footerY);

      const pageStr = `Página ${p} de ${totalPages}`;
      const pageStrW = doc.getTextWidth(pageStr);
      doc.text(pageStr, pageWidth - marginX - pageStrW, footerY);
    }

    const arrayBuf = doc.output('arraybuffer');
    const buf = Buffer.from(arrayBuf);
    return {
      filename,
      mimeType: FORMAT_MIME_MAP.pdf,
      language: 'pdf',
      isBinary: true,
      storedContent: buf.toString('base64'),
      sizeBytes: buf.byteLength,
    };
  }

  if (format === 'docx') {
    const buildInlineDocxRuns = (rawLine: string, opts?: { color?: string; size?: number; baseBold?: boolean }): TextRun[] => {
      const normalized = rawLine
        .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1 ($2)')
        .replace(/\*\*\*([^*]+)\*\*\*/g, '**$1**');
      const runs: TextRun[] = [];
      const tokenRe = /(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`]+`)/g;
      let lastIdx = 0;
      let m: RegExpExecArray | null;
      while ((m = tokenRe.exec(normalized)) !== null) {
        if (m.index > lastIdx) {
          runs.push(
            new TextRun({
              text: normalized.slice(lastIdx, m.index),
              size: opts?.size ?? 22,
              color: opts?.color ?? '1E293B',
              bold: opts?.baseBold,
            })
          );
        }
        const tok = m[0];
        if (tok.startsWith('**') && tok.endsWith('**')) {
          runs.push(
            new TextRun({
              text: tok.slice(2, -2),
              size: opts?.size ?? 22,
              color: opts?.color ?? '0F172A',
              bold: true,
            })
          );
        } else if (tok.startsWith('*') && tok.endsWith('*')) {
          runs.push(
            new TextRun({
              text: tok.slice(1, -1),
              size: opts?.size ?? 22,
              color: opts?.color ?? '1E293B',
              italics: true,
              bold: opts?.baseBold,
            })
          );
        } else if (tok.startsWith('`') && tok.endsWith('`')) {
          runs.push(
            new TextRun({
              text: tok.slice(1, -1),
              size: (opts?.size ?? 22) - 2,
              font: 'Consolas',
              color: '0F172A',
            })
          );
        }
        lastIdx = tokenRe.lastIndex;
      }
      if (lastIdx < normalized.length) {
        runs.push(
          new TextRun({
            text: normalized.slice(lastIdx),
            size: opts?.size ?? 22,
            color: opts?.color ?? '1E293B',
            bold: opts?.baseBold,
          })
        );
      }
      return runs.length ? runs : [new TextRun({ text: ' ', size: opts?.size ?? 22 })];
    };

    const buildStyledDocxTable = (headersRaw: string[], rowsRaw: Array<Array<string | number | boolean>>) => {
      const colCount = Math.max(
        headersRaw.length,
        ...rowsRaw.map((r) => (Array.isArray(r) ? r.length : 0)),
        1
      );
      const cellBorders = {
        top: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
        bottom: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
        left: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
        right: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
      };
      const headerRow = new TableRow({
        tableHeader: true,
        children: Array.from({ length: colCount }, (_, ci) =>
          new TableCell({
            shading: { type: ShadingType.SOLID, fill: '0F172A', color: '0F172A' },
            borders: cellBorders,
            margins: { top: 100, bottom: 100, left: 130, right: 130 },
            children: [
              new Paragraph({
                children: [
                  new TextRun({
                    text: String(headersRaw[ci] ?? `Coluna ${ci + 1}`),
                    bold: true,
                    size: 20,
                    color: 'FFFFFF',
                  }),
                ],
              }),
            ],
          })
        ),
      });
      const bodyRows = rowsRaw.map(
        (row, rIdx) =>
          new TableRow({
            children: Array.from({ length: colCount }, (_, ci) =>
              new TableCell({
                shading:
                  rIdx % 2 === 1
                    ? { type: ShadingType.SOLID, fill: 'F8FAFC', color: 'F8FAFC' }
                    : undefined,
                borders: cellBorders,
                margins: { top: 85, bottom: 85, left: 130, right: 130 },
                children: [
                  new Paragraph({
                    children: buildInlineDocxRuns(String(row?.[ci] ?? ''), {
                      size: 20,
                      color: '1E293B',
                    }),
                  }),
                ],
              })
            ),
          })
      );
      return new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [headerRow, ...bodyRows],
      });
    };

    const children: Array<Paragraph | Table> = [
      new Paragraph({
        spacing: { after: 80 },
        children: [
          new TextRun({
            text: `KASH IA  ·  DOCUMENTO EXECUTIVO  ·  ${new Date().toLocaleDateString('pt-BR')}`,
            bold: true,
            size: 16,
            color: '2563EB',
          }),
        ],
      }),
      new Paragraph({
        heading: HeadingLevel.TITLE,
        spacing: { after: 120 },
        children: [new TextRun({ text: title, bold: true, size: 38, color: '0F172A' })],
      }),
    ];

    if (payload.subtitle) {
      children.push(
        new Paragraph({
          spacing: { after: 200 },
          border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'CBD5E1' } },
          children: [new TextRun({ text: payload.subtitle, italics: true, size: 23, color: '475569' })],
        })
      );
    }

    const pushDocxMarkdown = (rawText: string) => {
      const mdLines = rawText.replace(/\r\n/g, '\n').split('\n');
      let idx = 0;
      while (idx < mdLines.length) {
        const line = mdLines[idx].trim();
        if (!line) {
          idx++;
          continue;
        }
        const hMatch = line.match(/^(#{1,3})\s+(.+)$/);
        if (hMatch) {
          const lvl =
            hMatch[1].length === 1
              ? HeadingLevel.HEADING_1
              : hMatch[1].length === 2
              ? HeadingLevel.HEADING_2
              : HeadingLevel.HEADING_3;
          children.push(
            new Paragraph({
              text: hMatch[2].replace(/\*\*/g, ''),
              heading: lvl,
              spacing: { before: 220, after: 80 },
            })
          );
          idx++;
          continue;
        }
        if (line.includes('|') && idx + 1 < mdLines.length && isMarkdownTableSeparator(mdLines[idx + 1])) {
          const headers = parseMarkdownTableRow(line);
          idx += 2;
          const tRows: string[][] = [];
          while (idx < mdLines.length && mdLines[idx].trim().includes('|')) {
            tRows.push(parseMarkdownTableRow(mdLines[idx]));
            idx++;
          }
          children.push(buildStyledDocxTable(headers, tRows));
          continue;
        }
        if (line.startsWith('>')) {
          const qText = line.replace(/^>\s?/, '');
          children.push(
            new Paragraph({
              shading: { type: ShadingType.SOLID, fill: 'EFF6FF', color: 'EFF6FF' },
              border: { left: { style: BorderStyle.SINGLE, size: 18, color: '2563EB' } },
              indent: { left: 220, right: 180 },
              spacing: { before: 100, after: 120 },
              children: buildInlineDocxRuns(qText, { size: 21, color: '1E3A8A' }),
            })
          );
          idx++;
          continue;
        }
        const bulletM = line.match(/^[-*\u2022]\s+(.+)$/);
        if (bulletM) {
          children.push(
            new Paragraph({
              bullet: { level: 0 },
              spacing: { after: 60 },
              children: buildInlineDocxRuns(bulletM[1]),
            })
          );
          idx++;
          continue;
        }
        const numM = line.match(/^(\d+[.)])\s+(.+)$/);
        if (numM) {
          children.push(
            new Paragraph({
              indent: { left: 320 },
              spacing: { after: 60 },
              children: [
                new TextRun({ text: `${numM[1]} `, bold: true, size: 22, color: '2563EB' }),
                ...buildInlineDocxRuns(numM[2]),
              ],
            })
          );
          idx++;
          continue;
        }
        children.push(
          new Paragraph({
            spacing: { after: 120 },
            children: buildInlineDocxRuns(line),
          })
        );
        idx++;
      }
    };

    if (payload.content) {
      pushDocxMarkdown(payload.content);
    }

    for (const sec of payload.sections || []) {
      if (sec.heading) {
        children.push(
          new Paragraph({
            text: sec.heading.replace(/\*\*/g, ''),
            heading: HeadingLevel.HEADING_1,
            spacing: { before: 240, after: 100 },
          })
        );
      }
      if (sec.body) {
        pushDocxMarkdown(sec.body);
      }
      for (const b of sec.bullets || []) {
        children.push(
          new Paragraph({
            bullet: { level: 0 },
            spacing: { after: 60 },
            children: buildInlineDocxRuns(String(b ?? '')),
          })
        );
      }
      if (sec.table?.headers?.length) {
        children.push(buildStyledDocxTable(sec.table.headers, sec.table.rows || []));
      }
    }

    const wordDoc = new Document({
      sections: [{ properties: {}, children }],
    });
    const buf = await Packer.toBuffer(wordDoc);
    return {
      filename,
      mimeType: FORMAT_MIME_MAP.docx,
      language: 'docx',
      isBinary: true,
      storedContent: buf.toString('base64'),
      sizeBytes: buf.byteLength,
    };
  }

  if (format === 'xlsx') {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'KASH IA';
    workbook.created = new Date();

    const sheetsInput: SpreadsheetSheetInput[] =
      payload.sheets?.length
        ? payload.sheets
        : payload.sections?.some((s) => s.table)
        ? payload.sections
            .filter((s) => s.table)
            .map((s, idx) => ({
              name: (s.heading || `Planilha ${idx + 1}`).slice(0, 30),
              columns: s.table!.headers,
              rows: s.table!.rows,
            }))
        : [
            {
              name: 'Dados',
              columns: ['Título', 'Conteúdo'],
              rows: (payload.content || title)
                .split(/\r?\n/)
                .filter(Boolean)
                .map((line, i) => [`Linha ${i + 1}`, line]),
            },
          ];

    for (const sInput of sheetsInput) {
      const safeSheetName =
        (sInput.name || 'Dados').replace(/[\\/*?:[\]]/g, '').slice(0, 31) || 'Dados';
      const sheet = workbook.addWorksheet(safeSheetName, {
        views: [{ state: 'frozen', ySplit: sInput.columns?.length ? 1 : 0 }],
      });
      const colWidths = (sInput.columns || []).map((c) => String(c || '').length);

      if (sInput.columns?.length) {
        const headerRow = sheet.addRow(sInput.columns);
        headerRow.height = 24;
        headerRow.eachCell((cell) => {
          cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FF0F172A' },
          };
          cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
          cell.border = {
            bottom: { style: 'thin', color: { argb: 'FF334155' } },
          };
        });
      }
      (sInput.rows || []).forEach((row, rIdx) => {
        const coerced = row.map((v, cIdx) => {
          const strVal = v === null || v === undefined ? '' : String(v);
          colWidths[cIdx] = Math.max(colWidths[cIdx] || 10, Math.min(46, strVal.length));
          if (typeof v === 'number' || typeof v === 'boolean') return v;
          if (/^-?\d+(?:\.\d+)?$/.test(strVal.trim()) && !/^0\d/.test(strVal.trim())) {
            const num = Number(strVal.trim());
            if (Number.isFinite(num)) return num;
          }
          return v;
        });
        const added = sheet.addRow(coerced);
        added.eachCell((cell) => {
          cell.font = { size: 10.5, color: { argb: 'FF1E293B' } };
          if (rIdx % 2 === 1) {
            cell.fill = {
              type: 'pattern',
              pattern: 'solid',
              fgColor: { argb: 'FFF8FAFC' },
            };
          }
          cell.alignment = { vertical: 'middle', wrapText: true };
          cell.border = {
            top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
            bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
            left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
            right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          };
        });
      });

      sheet.columns.forEach((col, i) => {
        col.width = Math.min(48, Math.max(14, (colWidths[i] || 18) + 4));
      });
    }

    const arrayBuf = await workbook.xlsx.writeBuffer();
    const buf = Buffer.from(arrayBuf as ArrayBuffer);
    return {
      filename,
      mimeType: FORMAT_MIME_MAP.xlsx,
      language: 'xlsx',
      isBinary: true,
      storedContent: buf.toString('base64'),
      sizeBytes: buf.byteLength,
    };
  }

  if (format === 'pptx') {
    const pptx = new PptxGenJS();
    pptx.layout = 'LAYOUT_16x9';
    pptx.author = 'KASH IA';
    pptx.title = title;

    const cleanSlideText = (raw: string) =>
      raw
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/`([^`]+)`/g, '$1')
        .trim();

    const slidesData: PresentationSlideInput[] =
      payload.slides?.length
        ? payload.slides
        : [
            {
              title,
              subtitle: payload.subtitle || 'Apresentação Executiva · KASH IA',
            },
            ...(payload.sections || []).map((s) => ({
              title: s.heading || title,
              body: s.body,
              bullets: s.bullets,
            })),
          ];

    if (slidesData.length === 1 && payload.content) {
      slidesData.push({
        title: 'Visão Geral',
        body: payload.content,
      });
    }

    const totalSlides = slidesData.length;
    slidesData.forEach((slideSpec, idx) => {
      const slide = pptx.addSlide();
      slide.background = { color: '0D1117' };

      // Top accent bar on every slide
      slide.addShape('rect', {
        x: 0,
        y: 0,
        w: 10,
        h: 0.08,
        fill: { color: '2563EB' },
        line: { color: '2563EB', width: 0 },
      });

      if (idx === 0) {
        slide.addShape('roundRect', {
          x: 0.7,
          y: 1.2,
          w: 2.6,
          h: 0.38,
          rectRadius: 0.08,
          fill: { color: '172554' },
          line: { color: '3B82F6', width: 1 },
        });
        slide.addText('KASH IA  ·  DECK EXECUTIVO', {
          x: 0.7,
          y: 1.2,
          w: 2.6,
          h: 0.38,
          fontSize: 9.5,
          bold: true,
          align: 'center',
          valign: 'middle',
          color: '93C5FD',
        });

        slide.addText(cleanSlideText(slideSpec.title || title), {
          x: 0.7,
          y: 1.85,
          w: 8.6,
          h: 1.5,
          fontSize: 34,
          bold: true,
          color: 'F8FAFC',
          valign: 'top',
        });
        if (slideSpec.subtitle || payload.subtitle) {
          slide.addText(cleanSlideText(slideSpec.subtitle || payload.subtitle || ''), {
            x: 0.7,
            y: 3.45,
            w: 8.6,
            h: 0.9,
            fontSize: 16,
            color: '94A3B8',
            valign: 'top',
          });
        }
        slide.addText(new Date().toLocaleDateString('pt-BR'), {
          x: 0.7,
          y: 5.05,
          w: 4,
          h: 0.3,
          fontSize: 10,
          color: '64748B',
        });
      } else {
        slide.addText(cleanSlideText(slideSpec.title || `Slide ${idx + 1}`), {
          x: 0.65,
          y: 0.38,
          w: 8.7,
          h: 0.65,
          fontSize: 23,
          bold: true,
          color: 'F8FAFC',
        });

        slide.addShape('roundRect', {
          x: 0.65,
          y: 1.15,
          w: 8.7,
          h: 3.9,
          rectRadius: 0.12,
          fill: { color: '161B22' },
          line: { color: '2B3444', width: 1 },
        });

        let topY = 1.35;
        if (slideSpec.body) {
          slide.addText(cleanSlideText(slideSpec.body), {
            x: 0.9,
            y: topY,
            w: 8.2,
            h: slideSpec.bullets?.length ? 1.35 : 3.4,
            fontSize: 14.5,
            color: 'CBD5E1',
            valign: 'top',
          });
          topY += 1.48;
        }
        if (slideSpec.bullets?.length) {
          slide.addText(
            slideSpec.bullets.map((b) => ({
              text: cleanSlideText(String(b ?? '')),
              options: { bullet: true, breakLine: true },
            })),
            {
              x: 0.95,
              y: topY,
              w: 8.15,
              h: Math.max(1.8, 4.85 - topY),
              fontSize: 14.5,
              color: 'E2E8F0',
              valign: 'top',
            }
          );
        }

        slide.addText(`${idx + 1} / ${totalSlides}`, {
          x: 8.4,
          y: 5.2,
          w: 0.95,
          h: 0.25,
          fontSize: 9.5,
          align: 'right',
          color: '64748B',
        });
      }

      if (slideSpec.notes) {
        slide.addNotes(slideSpec.notes);
      }
    });

    const out = await pptx.write({ outputType: 'nodebuffer' });
    const buf = Buffer.isBuffer(out) ? out : Buffer.from(out as ArrayBuffer);
    return {
      filename,
      mimeType: FORMAT_MIME_MAP.pptx,
      language: 'pptx',
      isBinary: true,
      storedContent: buf.toString('base64'),
      sizeBytes: buf.byteLength,
    };
  }

  // format === 'zip'
  const zip = new JSZip();
  if (payload.files?.length) {
    for (const entry of payload.files) {
      zip.file(sanitizeFilename(entry.path), entry.content ?? '');
    }
  } else {
    zip.file(sanitizeFilename(`${title}.md`), payload.content || `# ${title}\n`);
  }
  const buf = await zip.generateAsync({ type: 'nodebuffer' });
  return {
    filename,
    mimeType: FORMAT_MIME_MAP.zip,
    language: 'zip',
    isBinary: true,
    storedContent: buf.toString('base64'),
    sizeBytes: buf.byteLength,
  };
}

export async function extractServerAttachmentText(
  att: MessageAttachment
): Promise<string | null> {
  if (att.textPreview && att.textPreview.trim()) {
    return att.textPreview.slice(0, 32000);
  }
  if (!att.dataBase64) return null;

  const lowerName = (att.name || '').toLowerCase();
  const mime = (att.mimeType || '').toLowerCase();

  try {
    if (
      mime.startsWith('text/') ||
      mime === 'application/json' ||
      mime === 'application/javascript' ||
      mime === 'application/typescript' ||
      mime === 'application/xml'
    ) {
      return Buffer.from(att.dataBase64, 'base64').toString('utf-8').slice(0, 32000);
    }

    if (lowerName.endsWith('.pdf') || mime === 'application/pdf') {
      const buf = Buffer.from(att.dataBase64, 'base64');
      const result = await extractText(new Uint8Array(buf), { mergePages: true });
      const text = Array.isArray(result.text)
        ? result.text.join('\n')
        : String(result.text || '');
      return text.trim().slice(0, 32000) || '(PDF sem texto selecionável extraível)';
    }

    if (
      lowerName.endsWith('.docx') ||
      mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ) {
      const zip = await JSZip.loadAsync(Buffer.from(att.dataBase64, 'base64'));
      const docXml = await zip.file('word/document.xml')?.async('string');
      if (docXml) {
        return docXml
          .replace(/<w:p[^>]*>/g, '\n')
          .replace(/<[^>]+>/g, '')
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .trim()
          .slice(0, 32000);
      }
    }

    if (
      lowerName.endsWith('.xlsx') ||
      mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    ) {
      const workbook = new ExcelJS.Workbook();
      const rawBuf = Buffer.from(att.dataBase64, 'base64');
      await workbook.xlsx.load(rawBuf as unknown as ArrayBuffer);
      const chunks: string[] = [];
      workbook.eachSheet((sheet) => {
        chunks.push(`### Aba: ${sheet.name}`);
        let rowCount = 0;
        sheet.eachRow((row) => {
          if (rowCount >= 180) return;
          const values = (row.values as unknown[]).slice(1).map((v) =>
            v === null || v === undefined
              ? ''
              : typeof v === 'object' && v && 'result' in (v as Record<string, unknown>)
              ? String((v as { result?: unknown }).result ?? '')
              : String(v)
          );
          chunks.push(values.join(' | '));
          rowCount += 1;
        });
      });
      return chunks.join('\n').slice(0, 32000);
    }

    if (lowerName.endsWith('.zip') || mime.includes('zip')) {
      const zip = await JSZip.loadAsync(Buffer.from(att.dataBase64, 'base64'));
      const entries = Object.values(zip.files);
      const lines: string[] = [`Conteúdo do arquivo ZIP (${entries.length} entradas):`];
      let totalExtracted = 0;
      let count = 0;
      for (const entry of entries) {
        if (entry.dir) continue;
        count += 1;
        if (count > 35) {
          lines.push(`... e mais ${entries.length - count + 1} arquivos.`);
          break;
        }
        lines.push(`- ${entry.name}`);
        const isTextExt = /\.(txt|md|json|html|css|js|jsx|ts|tsx|py|sql|csv|xml|yml|yaml|java|kt|gradle)$/i.test(
          entry.name
        );
        if (isTextExt && totalExtracted < 24000) {
          const text = await entry.async('string');
          const slice = text.slice(0, 3500);
          totalExtracted += slice.length;
          lines.push(`\`\`\`\n${slice}\n\`\`\``);
        }
      }
      return lines.join('\n').slice(0, 32000);
    }
  } catch (err) {
    console.warn('Falha ao extrair texto de anexo:', att.name, err);
  }
  return null;
}

export function buildAndroidCapacitorScaffold(params: {
  appName: string;
  packageId: string;
  files: Array<{ path: string; content: string }>;
}): Array<{ path: string; content: string }> {
  const safePkg =
    params.packageId.replace(/[^a-z0-9.]/gi, '').toLowerCase() || 'com.kashia.app';
  const appName = params.appName.trim() || 'MeuAppKash';

  const hasPackageJson = params.files.some((f) => f.path === 'package.json');
  const extras: Array<{ path: string; content: string }> = [
    {
      path: 'capacitor.config.json',
      content: JSON.stringify(
        {
          appId: safePkg,
          appName,
          webDir: 'dist',
          bundledWebRuntime: false,
          android: {
            allowMixedContent: false,
          },
        },
        null,
        2
      ),
    },
    {
      path: 'android/app/src/main/AndroidManifest.xml',
      content: `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
  <uses-permission android:name="android.permission.INTERNET" />
  <application
    android:allowBackup="true"
    android:label="${appName}"
    android:supportsRtl="true"
    android:theme="@style/Theme.AppCompat.DayNight.NoActionBar">
    <activity
      android:name=".MainActivity"
      android:exported="true"
      android:configChanges="orientation|keyboardHidden|keyboard|screenSize|locale|smallestScreenSize|screenLayout|uiMode">
      <intent-filter>
        <action android:name="android.intent.action.MAIN" />
        <category android:name="android.intent.category.LAUNCHER" />
      </intent-filter>
    </activity>
  </application>
</manifest>
`,
    },
    {
      path: 'android/app/build.gradle',
      content: `plugins {
    id 'com.android.application'
}

android {
    namespace "${safePkg}"
    compileSdk 37

    defaultConfig {
        applicationId "${safePkg}"
        minSdk 26
        targetSdk 37
        versionCode 2
        versionName "2.1.0"
    }

    compileOptions {
        sourceCompatibility JavaVersion.VERSION_21
        targetCompatibility JavaVersion.VERSION_21
    }

    buildTypes {
        release {
            minifyEnabled false
        }
    }
}
`,
    },
    {
      path: 'BUILD_ANDROID_APK.md',
      content: `# Como gerar o APK de ${appName}

1. Instale as dependências:
   \`npm install\`
2. Gere o build web:
   \`npm run build\`
3. Sincronize com Capacitor Android:
   \`npx cap add android && npx cap sync android\`
4. Compile o APK no Android Studio ou via Gradle (Java 21):
   \`cd android && ./gradlew assembleDebug\`
   O APK ficará em \`android/app/build/outputs/apk/debug/app-debug.apk\`.
`,
    },
  ];

  if (!hasPackageJson) {
    extras.push({
      path: 'package.json',
      content: JSON.stringify(
        {
          name: appName.toLowerCase().replace(/[^a-z0-9-]+/g, '-'),
          version: '2.1.0',
          private: true,
          scripts: {
            build: 'vite build',
            'android:sync': 'npx cap sync android',
          },
          dependencies: {
            '@capacitor/core': '^9.0.0',
            '@capacitor/android': '^9.0.0',
          },
        },
        null,
        2
      ),
    });
  }

  return [...params.files, ...extras];
}
