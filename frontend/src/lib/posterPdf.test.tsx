import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import QrCode from '@/components/QrCode';
import {
  A4_HEIGHT_MM,
  A4_WIDTH_MM,
  POSTER_BRAND_LABEL,
  POSTER_HEADING,
  QR_SIZE_MM,
  buildPosterFilename,
  buildQrPosterPdf,
  downloadQrPosterPdf,
  extractQrRuns,
  formatPosterSubheading,
} from './posterPdf';

/** Extracts readable PDF operator streams (decompressing FlateDecode streams with Web Streams). */
async function readPdfTextAndStreams(pdfBytes: Uint8Array): Promise<string> {
  const raw = new TextDecoder('latin1').decode(pdfBytes);
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match = streamRegex.exec(raw);
  while (match !== null) {
    const startOffset = match.index + match[0].indexOf(match[1]);
    const slice = pdfBytes.subarray(startOffset, startOffset + match[1].length);
    const copy = new Uint8Array(new ArrayBuffer(slice.length));
    copy.set(slice);
    chunks.push(copy);
    match = streamRegex.exec(raw);
  }

  const decompressed = await Promise.all(
    chunks.map(async (compressed) => {
      try {
        const ds = new DecompressionStream('deflate');
        const writer = ds.writable.getWriter();
        const writePromise = writer.write(compressed).then(() => writer.close());
        const buffer = await new Response(ds.readable).arrayBuffer();
        await writePromise;
        return new TextDecoder('latin1').decode(buffer);
      } catch {
        return new TextDecoder('latin1').decode(compressed);
      }
    }),
  );

  return [raw, ...decompressed].join('\n');
}

describe('posterPdf', () => {
  it('formats subheading as "<QueName>, <Business Name>" with clean fallbacks', () => {
    expect(formatPosterSubheading('City Dental Clinic', 'General Consultation')).toBe(
      'General Consultation, City Dental Clinic',
    );
    expect(formatPosterSubheading('City Dental Clinic')).toBe('City Dental Clinic');
    expect(formatPosterSubheading('City Dental Clinic', '   ')).toBe('City Dental Clinic');
  });

  it('builds sanitized PDF filenames', () => {
    expect(buildPosterFilename('city-dental-mxa1rbvg', 'General Desk')).toBe(
      'city-dental-mxa1rbvg-general-desk-qr-poster.pdf',
    );
    expect(buildPosterFilename('city-dental')).toBe('city-dental-qr-poster.pdf');
  });

  it('creates an A4 PDF with the heading, subheading, and 70%-width vector QR code', async () => {
    const { container } = render(<QrCode value="https://queup.test/s/city-dental" size={96} />);
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    const centerBadge = svg?.querySelector('image');
    expect(centerBadge).not.toBeNull();
    expect(centerBadge?.getAttribute('href')).toContain('data:image/svg+xml');

    const { gridSize, runs } = extractQrRuns(svg as SVGSVGElement);
    expect(gridSize).toBeGreaterThan(20);
    expect(runs.length).toBeGreaterThan(20);

    const doc = buildQrPosterPdf({
      svg: svg as SVGSVGElement,
      businessName: 'City Dental Clinic',
      businessSlug: 'city-dental',
      queueName: 'General Consultation',
    });

    expect(doc.internal.pageSize.getWidth()).toBeCloseTo(A4_WIDTH_MM, 1);
    expect(doc.internal.pageSize.getHeight()).toBeCloseTo(A4_HEIGHT_MM, 1);
    expect(QR_SIZE_MM).toBeCloseTo(147, 1);

    const pdfBytes = new Uint8Array(doc.output('arraybuffer'));
    const decoded = await readPdfTextAndStreams(pdfBytes);

    expect(decoded.startsWith('%PDF-')).toBe(true);
    expect(decoded).toMatch(/\/MediaBox \[0 0 595\.2[78]\d* 841\.8[89]\d*\]/);
    expect(decoded).toContain(POSTER_BRAND_LABEL);
    expect(decoded).toContain(POSTER_HEADING);
    expect(decoded).toContain('General Consultation, City Dental Clinic');
    // 147mm square converted to PDF points (147 * 72 / 25.4 ≈ 416.69pt) appears in backing rect.
    expect(decoded).toContain('416.69');
    // Terracotta Signal (#D94826 = 0.85 0.28 0.15) brand badge & even-odd Q glyph appear in PDF stream.
    expect(decoded).toContain('0.85 0.28 0.15 rg');
    expect(decoded).toContain('f*');
  });

  it('throws a clear error when SVG geometry is missing', () => {
    const emptySvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    expect(() =>
      downloadQrPosterPdf({
        svg: emptySvg,
        businessName: 'City Dental Clinic',
        businessSlug: 'city-dental',
        queueName: 'OPD 1',
      }),
    ).toThrow('Could not extract QR code geometry for PDF export.');
  });
});
