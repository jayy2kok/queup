import { jsPDF as JsPDF } from 'jspdf';
import { BRICOLAGE_Q_PATH } from '@/components/Logo';

export const A4_WIDTH_MM = 210;
export const A4_HEIGHT_MM = 297;
export const QR_PAGE_RATIO = 0.7;
export const QR_SIZE_MM = A4_WIDTH_MM * QR_PAGE_RATIO;
export const POSTER_HEADING = 'Scan to Join the Que';
export const POSTER_BRAND_LABEL = 'QueUp';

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

/** Renders an SVG path containing M/L/Q/Z commands as crisp vector curves in jsPDF. */
function fillSvgPathEvenOdd(
  doc: JsPDF,
  pathData: string,
  offsetX: number,
  offsetY: number,
  scale: number,
): void {
  const tokens = pathData.match(/[MLQZmlqz]|-?\d+(?:\.\d+)?/g) ?? [];
  let idx = 0;
  let cmd = '';
  let curX = 0;
  let curY = 0;

  const nextNum = () => {
    const value = Number.parseFloat(tokens[idx]);
    idx += 1;
    return value;
  };
  const tx = (x: number) => offsetX + x * scale;
  const ty = (y: number) => offsetY + y * scale;

  while (idx < tokens.length) {
    const token = tokens[idx];
    if (/^[MLQZmlqz]$/.test(token)) {
      cmd = token;
      idx += 1;
    }

    if (cmd === 'Z' || cmd === 'z') {
      doc.close();
      cmd = '';
    } else if (cmd === 'M') {
      curX = nextNum();
      curY = nextNum();
      doc.moveTo(tx(curX), ty(curY));
      cmd = 'L';
    } else if (cmd === 'L') {
      curX = nextNum();
      curY = nextNum();
      doc.lineTo(tx(curX), ty(curY));
    } else if (cmd === 'Q') {
      const qx = nextNum();
      const qy = nextNum();
      const endX = nextNum();
      const endY = nextNum();
      const c1x = curX + (2 / 3) * (qx - curX);
      const c1y = curY + (2 / 3) * (qy - curY);
      const c2x = endX + (2 / 3) * (qx - endX);
      const c2y = endY + (2 / 3) * (qy - endY);
      doc.curveTo(tx(c1x), ty(c1y), tx(c2x), ty(c2y), tx(endX), ty(endY));
      curX = endX;
      curY = endY;
    }
  }

  doc.fillEvenOdd();
}

/** Draws the Terracotta Signal rounded badge containing the white perforated ticket-stub Q mark. */
function drawMeridianBadge(doc: JsPDF, badgeX: number, topY: number, badgeSize: number): void {
  const scale = badgeSize / 10;

  // Terracotta Signal (#D94826) rounded badge.
  doc.setFillColor(217, 72, 38);
  doc.roundedRect(badgeX, topY, badgeSize, badgeSize, 2.2 * scale, 2.2 * scale, 'F');

  // Horizontal white ticket stub inside the badge with semicircular side notches.
  const stubX = badgeX + 1.25 * scale;
  const stubY = topY + 2.15 * scale;
  const stubW = badgeSize - 2.5 * scale;
  const stubH = badgeSize - 4.3 * scale;
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(stubX, stubY, stubW, stubH, 0.7 * scale, 0.7 * scale, 'F');

  const notchY = topY + badgeSize / 2;
  doc.setFillColor(217, 72, 38);
  doc.circle(stubX, notchY, 0.95 * scale, 'F');
  doc.circle(stubX + stubW, notchY, 0.95 * scale, 'F');

  // Exact Bricolage Grotesque weight-800 "Q" contour centered inside the ticket stub.
  const qScale = 0.044 * scale;
  const qOffsetX = badgeX + badgeSize / 2 - 50 * qScale;
  const qOffsetY = topY + badgeSize / 2 - 47 * qScale;
  doc.setFillColor(217, 72, 38);
  fillSvgPathEvenOdd(doc, BRICOLAGE_Q_PATH, qOffsetX, qOffsetY, qScale);
}

/** Draws the Meridian Ticket brand lockup (Terracotta perforated-Q badge + QueUp wordmark). */
function drawMeridianBrandLockup(doc: JsPDF, centerX: number, topY: number): void {
  const badgeSize = 10;
  const gap = 2.8;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  const wordmarkWidth = doc.getTextWidth(POSTER_BRAND_LABEL);
  const totalWidth = badgeSize + gap + wordmarkWidth;
  const badgeX = centerX - totalWidth / 2;

  drawMeridianBadge(doc, badgeX, topY, badgeSize);

  // Charcoal Ink (#14171A) QueUp wordmark aligned vertically with the badge.
  doc.setTextColor(20, 23, 26);
  doc.text(POSTER_BRAND_LABEL, badgeX + badgeSize + gap, topY + 7.2);
}

/** Generates an A4 portrait PDF with the Meridian Ticket brand mark, heading, and 70%-width QR. */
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

  // Meridian Ticket brand lockup at top of poster.
  drawMeridianBrandLockup(doc, centerX, 22);

  // Heading above QR code.
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(26);
  doc.setTextColor(20, 23, 26);
  doc.text(POSTER_HEADING, centerX, 44, { align: 'center' });

  // Subheading: "<QueName>, <Business Name>", wrapped cleanly inside printable margins.
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(15);
  doc.setTextColor(90, 96, 101);
  const subheadingY = 55;
  const subLines = subheading ? (doc.splitTextToSize(subheading, 170) as string[]) : [];
  if (subLines.length > 0) {
    doc.text(subLines, centerX, subheadingY, { align: 'center', lineHeightFactor: 1.35 });
  }

  const qrSize = QR_SIZE_MM;
  const qrX = (A4_WIDTH_MM - qrSize) / 2;
  const qrY = Math.max(76, subheadingY + Math.max(1, subLines.length) * 7.5 + 12);

  // Hairline architectural card frame (#DCD8CE) around the QR quiet zone.
  doc.setDrawColor(220, 216, 206);
  doc.setLineWidth(0.35);
  doc.roundedRect(qrX - 5, qrY - 5, qrSize + 10, qrSize + 10, 4, 4, 'S');

  // Crisp white backing square so edge quiet zone remains clean if printed on tinted stock.
  doc.setFillColor(255, 255, 255);
  doc.rect(qrX, qrY, qrSize, qrSize, 'F');

  // Vector dark modules matching QrCode foreground ink (#14171A).
  const cellMm = qrSize / gridSize;
  doc.setFillColor(20, 23, 26);
  runs.forEach((run) => {
    doc.rect(
      qrX + run.x * cellMm,
      qrY + run.y * cellMm,
      run.width * cellMm,
      run.height * cellMm,
      'F',
    );
  });

  // Centered Meridian Ticket badge inside the excavated QR core (white halo + badge).
  const centerBadgeSize = qrSize * 0.185;
  const haloSize = centerBadgeSize + 3.2;
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(
    centerX - haloSize / 2,
    qrY + qrSize / 2 - haloSize / 2,
    haloSize,
    haloSize,
    4.5,
    4.5,
    'F',
  );
  drawMeridianBadge(
    doc,
    centerX - centerBadgeSize / 2,
    qrY + qrSize / 2 - centerBadgeSize / 2,
    centerBadgeSize,
  );

  // Subtle footer instruction below the QR code.
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.setTextColor(90, 96, 101);
  doc.text(
    'Point your camera at the code above to join the live queue',
    centerX,
    qrY + qrSize + 15,
    {
      align: 'center',
    },
  );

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
