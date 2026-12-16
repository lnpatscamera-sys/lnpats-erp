import { COMPILATION_HEADINGS, type CompilationSections } from './compilation-format';
import { getBranding, pdfLetterhead, writerLines, imageBytes, LETTERHEAD_RATIO, type ReportWriter } from './letterhead';

export type CompilationDocument = { date: string; officers: number; sources: number; reference: string; writer: ReportWriter; sections: CompilationSections; remarks: string };
export function compilationLines(d: CompilationDocument) {
  return ['LIBERIA NATIONAL POLICE ACADEMY AND TRAINING SCHOOL (LNPATS)', 'DAILY ACTIVITIES REPORT', '', `Date: ${d.date}`, `Reporting Officers: ${d.officers}`, `Prepared By: ${d.writer.name}`, `Report No: ${d.reference}`, '', ...COMPILATION_HEADINGS.flatMap((h, i) => [h, d.sections[i] || 'Not provided.', '']), `Remarks: ${d.remarks || '___________________________________________'}`, '', 'Submitted By:', '', ...writerLines(d.writer), 'Liberia National Police Academy and Training School (LNPATS)', '', `Sources: ${d.sources} Daily Activity Reports.`];
}

export async function exportCompilationPdf(d: CompilationDocument) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ format: 'a4', orientation: 'portrait' });
  const lh = await pdfLetterhead();
  let y = lh.draw(doc);
  const headings = new Set<string>([...COMPILATION_HEADINGS, 'Submitted By:', 'DAILY ACTIVITIES REPORT']);
  for (const text of compilationLines(d)) {
    const bold = headings.has(text) || text.startsWith('LIBERIA NATIONAL');
    doc.setFont('times', bold ? 'bold' : 'normal'); doc.setFontSize(bold ? 12 : 11);
    const lines = doc.splitTextToSize(text || ' ', 178) as string[];
    const requiredSpace = text === 'Submitted By:' ? 55 : bold ? 18 : 5;
    if (y + requiredSpace > 278) { doc.addPage(); y = lh.draw(doc); }
    for (const line of lines) {
      if (y + 5 > 278) { doc.addPage(); y = lh.draw(doc); }
      doc.text(line, 16, y); y += 4.8;
    }
    y += bold ? 1.5 : 0.4;
  }
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i); doc.setFont('helvetica', 'normal'); doc.setFontSize(6);
    doc.text(lh.footer, 16, 287); doc.text(`${d.reference} | Page ${i} of ${pages}`, 194, 291, { align: 'right' });
  }
  doc.save(`${d.reference || 'Compiled daily activities report'}.pdf`);
}

export async function exportCompilationWord(d: CompilationDocument) {
  const { Document, Packer, Paragraph, TextRun, ImageRun, Header, Footer, AlignmentType, PageNumber } = await import('docx');
  const b = await getBranding(); const image = await imageBytes(b.url);
  const headings = new Set<string>([...COMPILATION_HEADINGS, 'Submitted By:', 'DAILY ACTIVITIES REPORT']);
  const doc = new Document({ sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1800, bottom: 1000, left: 900, right: 900 } } },
    headers: { default: new Header({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new ImageRun({ type: 'png', data: image, transformation: { width: 620, height: Math.round(620 * LETTERHEAD_RATIO) } })] })] }) },
    footers: { default: new Footer({ children: [new Paragraph({ children: [new TextRun({ text: b.footer, size: 12 })] }), new Paragraph({ children: [new TextRun({ children: [`${d.reference} | Page `, PageNumber.CURRENT, ' of ', PageNumber.TOTAL_PAGES], size: 14 })] })] }) },
    children: compilationLines(d).flatMap(text => text.split('\n').map(line => new Paragraph({ spacing: { after: 100 }, keepNext: headings.has(line), children: [new TextRun({ text: line, bold: headings.has(line) || line.startsWith('LIBERIA NATIONAL'), font: 'Times New Roman', size: 22 })] }))),
  }] });
  const blob = await Packer.toBlob(doc); const url = URL.createObjectURL(blob); const a = document.createElement('a');
  a.href = url; a.download = `${d.reference || 'Compiled daily activities report'}.docx`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 30000);
}