import type { WorkspaceFile } from '../types/kash.ts';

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

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function downloadBinaryBase64(
  filename: string,
  base64: string,
  mimeType = 'application/octet-stream'
) {
  const bytes = base64ToUint8Array(base64);
  const arrayCopy = new Uint8Array(bytes.byteLength);
  arrayCopy.set(bytes);
  const blob = new Blob([arrayCopy], { type: mimeType });
  triggerDownload(blob, filename);
}

export function downloadOriginalFile(
  filename: string,
  content: string,
  mimeType = 'text/plain',
  isBinary = false
) {
  if (isBinary) {
    downloadBinaryBase64(filename, content, mimeType);
    return;
  }
  const blob = new Blob([content], { type: `${mimeType};charset=utf-8` });
  triggerDownload(blob, filename);
}

export function downloadAsTxt(filename: string, content: string) {
  const baseName = filename.replace(/\.[^.]+$/, '');
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  triggerDownload(blob, `${baseName}.txt`);
}

function sanitizeClientPdfText(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/[\u2192\u21D2]/g, '->')
    .replace(/[\u2190\u21D0]/g, '<-')
    .replace(/[\u2713\u2714\u2705]/g, '[OK]')
    .replace(/[\u2717\u2718\u274C]/g, '[X]')
    .replace(/\u00A0/g, ' ')
    .replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, '')
    .replace(/[^\x09\x0A\x20-\xFF\u20AC\u2022]/g, '');
}

export async function downloadAsPdf(filename: string, content: string) {
  const { jsPDF } = await import('jspdf');
  const baseName = filename.replace(/\.[^.]+$/, '');
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 46;
  const bottomMargin = 50;
  const maxLineWidth = pageWidth - margin * 2;

  const cleanTitle = sanitizeClientPdfText(baseName.replace(/[_-]+/g, ' ')) || 'Documento KASH IA';
  let y = 62;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - bottomMargin) {
      doc.addPage();
      y = margin + 12;
    }
  };

  doc.setFillColor(37, 99, 235);
  doc.rect(0, 0, pageWidth, 5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(37, 99, 235);
  doc.text('KASH IA  ·  EXPORTAÇÃO PDF', margin, 28);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 116, 139);
  const dt = new Date().toLocaleDateString('pt-BR');
  doc.text(dt, pageWidth - margin - doc.getTextWidth(dt), 28);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.setTextColor(15, 23, 42);
  const titleLines = doc.splitTextToSize(cleanTitle, maxLineWidth) as string[];
  for (const tl of titleLines) {
    ensureSpace(22);
    doc.text(tl, margin, y);
    y += 22;
  }
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.9);
  doc.line(margin, y + 2, margin + maxLineWidth, y + 2);
  y += 18;

  const rawLines = sanitizeClientPdfText(content || '').split('\n');
  let i = 0;
  while (i < rawLines.length) {
    const trimmed = rawLines[i].trim();
    if (!trimmed) {
      y += 6;
      i++;
      continue;
    }

    if (trimmed.startsWith('```')) {
      const codeLines: string[] = [];
      i++;
      while (i < rawLines.length && !rawLines[i].trim().startsWith('```')) {
        codeLines.push(rawLines[i]);
        i++;
      }
      i++;
      doc.setFont('courier', 'normal');
      doc.setFontSize(8.8);
      const wrapped: string[] = [];
      for (const cl of codeLines) {
        wrapped.push(...(doc.splitTextToSize(cl || ' ', maxLineWidth - 18) as string[]));
      }
      const lineH = 12;
      const boxH = Math.max(24, wrapped.length * lineH + 14);
      if (y + boxH > pageHeight - bottomMargin) {
        doc.addPage();
        y = margin + 12;
      }
      doc.setFillColor(241, 245, 249);
      doc.setDrawColor(203, 213, 225);
      doc.roundedRect(margin, y, maxLineWidth, boxH, 4, 4, 'FD');
      doc.setTextColor(15, 23, 42);
      wrapped.forEach((wl, li) => {
        if (y + 14 + li * lineH > pageHeight - bottomMargin) return;
        doc.text(wl, margin + 9, y + 14 + li * lineH);
      });
      y += boxH + 8;
      continue;
    }

    const hMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (hMatch) {
      const lvl = hMatch[1].length;
      const size = lvl === 1 ? 14 : lvl === 2 ? 12 : 10.8;
      y += 6;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(size);
      doc.setTextColor(15, 23, 42);
      const hLines = doc.splitTextToSize(hMatch[2].replace(/\*\*/g, ''), maxLineWidth) as string[];
      for (const hl of hLines) {
        ensureSpace(size + 5);
        doc.text(hl, margin, y);
        y += size + 5;
      }
      y += 3;
      i++;
      continue;
    }

    const bMatch = trimmed.match(/^[-*\u2022]\s+(.+)$/);
    const nMatch = trimmed.match(/^(\d+[.)])\s+(.+)$/);
    if (bMatch || nMatch) {
      const marker = nMatch ? nMatch[1] : '\u2022';
      const body = (bMatch ? bMatch[1] : nMatch![2]).replace(/\*\*(.+?)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(37, 99, 235);
      ensureSpace(15);
      doc.text(marker, margin + 5, y);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(30, 41, 59);
      const indent = nMatch ? 22 : 17;
      const bLines = doc.splitTextToSize(body, maxLineWidth - indent) as string[];
      for (const bl of bLines) {
        ensureSpace(15);
        doc.text(bl, margin + indent, y);
        y += 15;
      }
      y += 2;
      i++;
      continue;
    }

    const cleanLine = trimmed.replace(/\*\*(.+?)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10.5);
    doc.setTextColor(30, 41, 59);
    const lines = doc.splitTextToSize(cleanLine, maxLineWidth) as string[];
    for (const line of lines) {
      ensureSpace(15);
      doc.text(line, margin, y);
      y += 15;
    }
    y += 3;
    i++;
  }

  const total = doc.getNumberOfPages();
  for (let p = 1; p <= total; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, pageHeight - 36, pageWidth - margin, pageHeight - 36);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(100, 116, 139);
    doc.text('KASH IA · Exportação PDF', margin, pageHeight - 24);
    const pg = `Página ${p} de ${total}`;
    doc.text(pg, pageWidth - margin - doc.getTextWidth(pg), pageHeight - 24);
  }

  doc.save(`${baseName}.pdf`);
}

export async function downloadAsDocx(filename: string, content: string) {
  const { Document, Packer, Paragraph, TextRun } = await import('docx');
  const baseName = filename.replace(/\.[^.]+$/, '');
  const paragraphs = (content || '').split(/\r?\n/).map(
    (line) =>
      new Paragraph({
        children: [
          new TextRun({
            text: line,
            size: 22,
          }),
        ],
      })
  );

  const doc = new Document({
    sections: [
      {
        properties: {},
        children: [
          new Paragraph({
            children: [
              new TextRun({
                text: filename,
                bold: true,
                size: 28,
              }),
            ],
          }),
          new Paragraph({ children: [new TextRun({ text: '' })] }),
          ...paragraphs,
        ],
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  triggerDownload(blob, `${baseName}.docx`);
}

export async function downloadProjectAsZip(projectName: string, files: WorkspaceFile[]) {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  for (const file of files) {
    if (file.isBinary) {
      // Avoid double-nesting zip inside zip if user exports workspace
      if (file.filename.toLowerCase().endsWith('.zip')) continue;
      zip.file(file.filename, base64ToUint8Array(file.content));
    } else {
      zip.file(file.filename, file.content);
    }
  }
  const blob = await zip.generateAsync({ type: 'blob' });
  const safeZipName = (projectName || 'kash-projeto')
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/gi, '_');
  triggerDownload(blob, `${safeZipName}.zip`);
}
