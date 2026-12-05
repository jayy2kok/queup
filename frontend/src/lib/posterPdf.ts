import { jsPDF as JsPDF } from 'jspdf';

export const A4_WIDTH_MM = 210;
export const A4_HEIGHT_MM = 297;
export const QR_PAGE_RATIO = 0.7;
export const QR_SIZE_MM = A4_WIDTH_MM * QR_PAGE_RATIO;
export const POSTER_HEADING = 'Scan to Join the Que';

interface QrRun {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface QrPosterPdfOptions {
  svg: SVGSVGElement;
  businessName: string;
  businessSlug: string;
  queueName?: string;
}

/** Formats the poster subheading as "<QueName>, <Business Name>" or "<Business Name>". */
export function formatPosterSubheading(businessName: string, queueName?: string): string {
  const business = businessName.trim();
  const queue = queueName?.trim() ?? '';
  if (queue && business) {
    return `${queue}, ${business}`;
  }
  return queue || business;
}

/** Builds a clean lowercase filename for the downloaded A4 PDF poster. */
export function buildPosterFilename(businessSlug: string, queueName?: string): string {
  const sanitize = (value: string) =>
    value
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');

  const parts = [sanitize(businessSlug) || 'queup'];
  const queuePart = queueName ? sanitize(queueName) : '';
  if (queuePart) {
    parts.push(queuePart);
  }
  parts.push('qr-poster');
  return `${parts.join('-')}.pdf`;
}

/** Extracts the grid size and dark module horizontal runs from a rendered QR SVG. */
export function extractQrRuns(svg: SVGSVGElement): { gridSize: number; runs: QrRun[] } {
  const viewBox = svg.getAttribute('viewBox') ?? '';
  const viewParts = viewBox
    .trim()
    .split(/\s+/)
    .map((part) => Number.parseFloat(part));
  const gridSize =
    viewParts.length === 4 && Number.isFinite(viewParts[2]) && viewParts[2] > 0 ? viewParts[2] : 0;

  const paths = Array.from(svg.querySelectorAll('path'));
  const fgPath = paths[paths.length - 1];
  const d = fgPath?.getAttribute('d') ?? '';
  const runs: QrRun[] = [];
  const pattern = /M(\d+)[,\s]+(\d+)\s*h(\d+)v(\d+)/g;

  let match = pattern.exec(d);
  while (match !== null) {
    runs.push({
      x: Number.parseInt(match[1], 10),
      y: Number.parseInt(match[2], 10),
      width: Number.parseInt(match[3], 10),
      height: Number.parseInt(match[4], 10),
    });
    match = pattern.exec(d);
  }

  if (gridSize <= 0 || runs.length === 0) {
    throw new Error('Could not extract QR code geometry for PDF export.');
  }

  return { gridSize, runs };
}

/** Generates an A4 portrait PDF with the heading, subheading, and 70%-width vector QR code. */
export function buildQrPosterPdf({ svg, businessName, queueName }: QrPosterPdfOptions): JsPDF {
  const { gridSize, runs } = extractQrRuns(svg);
  const subheading = formatPosterSubheading(businessName, queueName);

  const doc = new JsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  doc.setProperties({
    title: subheading ? `${POSTER_HEADING} — ${subheading}` : POSTER_HEADING,
    subject: 'QueUp A4 Reception QR Poster',
  });

  const centerX = A4_WIDTH_MM / 2;

  // Heading above QR code.
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(26);
  doc.setTextColor(17, 19, 21);
  doc.text(POSTER_HEADING, centerX, 40, { align: 'center' });

  // Subheading: "<QueName>, <Business Name>", wrapped cleanly inside printable margins.
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(15);
  doc.setTextColor(75, 85, 99);
  const subheadingY = 53;
  const subLines = subheading ? (doc.splitTextToSize(subheading, 170) as string[]) : [];
  if (subLines.length > 0) {
    doc.text(subLines, centerX, subheadingY, { align: 'center', lineHeightFactor: 1.35 });
  }

  const qrSize = QR_SIZE_MM;
  const qrX = (A4_WIDTH_MM - qrSize) / 2;
  const qrY = Math.max(76, subheadingY + Math.max(1, subLines.length) * 7.5 + 12);

  // Crisp white backing square so edge quiet zone remains clean if printed on tinted stock.
  doc.setFillColor(255, 255, 255);
  doc.rect(qrX, qrY, qrSize, qrSize, 'F');

  // Vector dark modules matching QrCode foreground ink (#111315).
  const cellMm = qrSize / gridSize;
  doc.setFillColor(17, 19, 21);
  runs.forEach((run) => {
    doc.rect(
      qrX + run.x * cellMm,
      qrY + run.y * cellMm,
      run.width * cellMm,
      run.height * cellMm,
      'F',
    );
  });

  return doc;
}

/** Builds and triggers download of the A4 QR poster PDF, returning the saved filename. */
export function downloadQrPosterPdf(options: QrPosterPdfOptions): string {
  const doc = buildQrPosterPdf(options);
  const filename = buildPosterFilename(
    options.businessSlug || options.businessName,
    options.queueName,
  );
  doc.save(filename);
  return filename;
}
